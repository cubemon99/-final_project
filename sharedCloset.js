// sharedCloset.js — 共享衣櫃資料功能（負責人：岑倢）
import { clothingFields } from "./clothingFields.js";
import { db } from "./firebase.js";
import {
  doc, getDoc, setDoc, updateDoc, addDoc,
  collection, query, where, getDocs, arrayUnion, onSnapshot, runTransaction,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { MAX_GROUP_MEMBERS } from "./constants.js";

// 每個狀態由誰、從哪個狀態改過來
// pending →（出借人）accepted / rejected
// accepted →（借用人）returned
// returned →（出借人）completed
const STATUS_RULES = {
  accepted: { from: "pending", by: "lender" },
  rejected: { from: "pending", by: "lender" },
  returned: { from: "accepted", by: "borrower" },
  completed: { from: "returned", by: "lender" },
};
// 這些狀態代表衣服還在別人手上
const ACTIVE_STATUSES = ["accepted", "returned"];
// 這些狀態代表同一個人不能再對同一件送請求
const OPEN_STATUSES = ["pending", "accepted", "returned"];

const toList = (snap, idField) => snap.docs.map((d) => ({ ...d.data(), [idField]: d.id }));
const newestFirst = (list) => list.sort((a, b) => (b.requestTime || 0) - (a.requestTime || 0));

// ---------- 小工具 ----------

// 今天日期，格式 YYYY-MM-DD
export function todayString() {
  const d = new Date();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${month}-${day}`;
}

// 目前登入的人（沒有做帳號系統，先存在瀏覽器裡）
export function getCurrentUserId() {
  return localStorage.getItem("userId");
}

// 取得目前使用者的資料：{ userId, userName, groupCode }，沒登入回傳 null
export async function getCurrentUser() {
  const userId = getCurrentUserId();
  if (!userId) return null;
  const userSnap = await getDoc(doc(db, "users", userId));
  return userSnap.exists() ? { userId, ...userSnap.data() } : { userId, userName: userId };
}

// 建立或更新使用者資料，並記住「我是誰」
export async function registerUser(userId, userName) {
  userId = userId.trim();
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(userId)) throw new Error("使用者代碼請填 1–64 個英數字、底線或連字號");
  await setDoc(doc(db, "users", userId), { userId, userName: (userName || userId).trim().slice(0,40) }, { merge: true });
  localStorage.setItem("userId", userId);
}

async function getUserName(userId) {
  const userSnap = await getDoc(doc(db, "users", userId));
  return userSnap.exists() && userSnap.data().userName ? userSnap.data().userName : userId;
}

// ---------- 群組 ----------

// 加入群組：群組不存在就建立，存在就把自己加進 members
export async function joinGroup(groupCode, userId) {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(groupCode)) throw new Error("群組代碼請填 1–64 個英數字、底線或連字號");
  if (!userId) throw new Error("請先登入");
  const groupRef = doc(db, "groups", groupCode);
  const groupSnap = await getDoc(groupRef);

  if (!groupSnap.exists()) {
    await setDoc(groupRef, { groupCode, members: [userId] });
  } else {
    const members = groupSnap.data().members || [];
    if (!members.includes(userId)) {
      if (members.length >= MAX_GROUP_MEMBERS) {
        throw new Error(`群組已滿（上限 ${MAX_GROUP_MEMBERS} 人）`);
      }
      await updateDoc(groupRef, { members: arrayUnion(userId) });
    }
  }
  await setDoc(doc(db, "users", userId), { groupCode }, { merge: true });
  localStorage.setItem("groupCode", groupCode);
}

// 取得群組成員：回傳 [{ userId, userName }, ...]
export async function getGroupMembers(groupCode) {
  const groupSnap = await getDoc(doc(db, "groups", groupCode));
  if (!groupSnap.exists()) return [];
  const memberIds = groupSnap.data().members || [];
  return Promise.all(
    memberIds.map(async (memberId) => ({ userId: memberId, userName: await getUserName(memberId) })),
  );
}

// ---------- 朋友衣櫃 ----------

// 只取朋友標記「可外借」的衣服；每件多一個 isAvailable（目前沒被借走）
export async function getFriendCloset(friendId) {
  const [clothesSnap, requestsSnap] = await Promise.all([
    getDocs(query(
      collection(db, "clothes"),
      where("ownerId", "==", friendId),
      where("isLendable", "==", true),
    )),
    getDocs(query(collection(db, "borrowRequests"), where("lenderId", "==", friendId))),
  ]);
  const borrowedIds = new Set(
    requestsSnap.docs
      .map((d) => d.data())
      .filter((r) => ACTIVE_STATUSES.includes(r.status))
      .map((r) => r.clothingId),
  );
  return toList(clothesSnap, "clothingId").filter(item => item.archived !== true).map((clothing) => ({
    ...clothing,
    isAvailable: !borrowedIds.has(clothing.clothingId),
  }));
}

// ---------- 借衣請求 ----------

// 送出借衣請求，回傳 requestId
// details 可帶 { startDate, endDate, message }（借衣表單上的日期與留言）
export async function sendBorrowRequest(clothingId, lenderId, details = {}) {
  const borrowerId = getCurrentUserId();
  if (!borrowerId) throw new Error("請先登入");
  if (borrowerId === lenderId) throw new Error("不能借自己的衣服");
  const { startDate = "", endDate = "", message = "" } = details;
  if (startDate && endDate && endDate < startDate) throw new Error("結束日期不能早於開始日期");

  const clothingSnap = await getDoc(doc(db, "clothes", clothingId));
  if (!clothingSnap.exists()) throw new Error("找不到這件衣服");

  const clothing = clothingSnap.data();
  if (clothing.archived === true || clothing.ownerId !== lenderId || clothing.isLendable !== true) throw new Error("這件衣物目前未開放外借");
  if (startDate || endDate) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate) || startDate < todayString()) throw new Error("請選擇今天起的完整借用日期");
  }
  const [borrower, lender] = await Promise.all([getDoc(doc(db,"users",borrowerId)),getDoc(doc(db,"users",lenderId))]);
  if (!borrower.exists() || !lender.exists() || !borrower.data().groupCode || borrower.data().groupCode !== lender.data().groupCode) throw new Error("只能向同群組朋友借衣服");

  // 同一件衣服：被借走中不能借；自己已經送過且還沒結束也不能重複送
  const sameClothingSnap = await getDocs(
    query(collection(db, "borrowRequests"), where("clothingId", "==", clothingId)),
  );
  const sameClothingRequests = sameClothingSnap.docs.map((d) => d.data());
  if (sameClothingRequests.some((r) => ACTIVE_STATUSES.includes(r.status))) {
    throw new Error("這件目前借出中");
  }
  if (sameClothingRequests.some((r) => r.borrowerId === borrowerId && OPEN_STATUSES.includes(r.status))) {
    throw new Error("你已經送出過這件的請求");
  }

  const [borrowerName, lenderName] = await Promise.all([getUserName(borrowerId), getUserName(lenderId)]);
  const requestRef = await addDoc(collection(db, "borrowRequests"), {
    clothingId,
    clothingName: clothingSnap.data().name,
    borrowerId,
    borrowerName,
    lenderId,
    lenderName,
    status: "pending",
    startDate,
    endDate,
    message,
    requestDate: todayString(),
    requestTime: Date.now(),
    returnDate: "",
  });
  await updateDoc(requestRef, { requestId: requestRef.id });
  return requestRef.id;
}

// 取得自己收到、送出的請求（讀一次）：回傳 { received: [...], sent: [...] }
export async function getBorrowRequests(userId) {
  const requests = collection(db, "borrowRequests");
  const [receivedSnap, sentSnap] = await Promise.all([
    getDocs(query(requests, where("lenderId", "==", userId))),
    getDocs(query(requests, where("borrowerId", "==", userId))),
  ]);
  return {
    received: newestFirst(toList(receivedSnap, "requestId")),
    sent: newestFirst(toList(sentSnap, "requestId")),
  };
}

// 即時監聽請求：資料一變就呼叫 onChange({ received, sent })
// 回傳一個函式，呼叫它就停止監聽
export function listenToBorrowRequests(userId, onChange, onFailure = () => {}) {
  const requests = collection(db, "borrowRequests");
  const result = { received: [], sent: [] };
  const onError = (err) => { console.error("監聽借衣請求失敗", err); onFailure(err); };
  const stopReceived = onSnapshot(query(requests, where("lenderId", "==", userId)), (snap) => {
    result.received = newestFirst(toList(snap, "requestId"));
    onChange({ ...result });
  }, onError);
  const stopSent = onSnapshot(query(requests, where("borrowerId", "==", userId)), (snap) => {
    result.sent = newestFirst(toList(snap, "requestId"));
    onChange({ ...result });
  }, onError);
  return () => { stopReceived(); stopSent(); };
}

// 更新請求狀態：會檢查「是不是該由你按」和「現在的狀態能不能改成這個」
export async function respondToRequest(requestId, status) {
  if (!requestId) throw new Error("沒有 requestId");
  const rule = STATUS_RULES[status];
  if (!rule) throw new Error(`status 只能是 ${Object.keys(STATUS_RULES).join(" / ")}`);

  const requestRef = doc(db, "borrowRequests", requestId);
  const requestSnap = await getDoc(requestRef);
  if (!requestSnap.exists()) throw new Error("找不到這筆請求");
  const request = requestSnap.data();

  const userId = getCurrentUserId();
  const expectedUserId = rule.by === "lender" ? request.lenderId : request.borrowerId;
  if (userId !== expectedUserId) {
    throw new Error(rule.by === "lender" ? "只有出借人可以按這個" : "只有借用人可以按這個");
  }
  if (request.status !== rule.from) {
    throw new Error(`目前狀態是 ${request.status}，不能改成 ${status}`);
  }

  const update = { status };
  if (status === "returned") update.returnDate = todayString();
  await updateDoc(requestRef, update);
}

// 衣物建檔與畫面監聽：沿用今日推薦使用的 clothes collection。
export async function addClothing(data) {
  const ownerId=getCurrentUserId(); if (!ownerId) throw new Error("請先登入");
  const ref=await addDoc(collection(db,"clothes"),{...clothingFields(data),ownerId,wearCount:0,lastWornDate:"",createdAt:Date.now(),archived:false});
  return ref.id;
}
export async function editClothing(clothingId,data) {
  const fields=clothingFields(data), ownerId=getCurrentUserId();
  if (!ownerId) throw new Error("請先登入");
  await runTransaction(db,async transaction => {
    const ref=doc(db,"clothes",clothingId), snap=await transaction.get(ref);
    if (!snap.exists() || snap.data().ownerId !== ownerId) throw new Error("只能編輯自己的衣物");
    transaction.update(ref,{...fields,updatedAt:Date.now()});
  });
}
export async function setClothingArchived(clothingId,archived) {
  const ownerId=getCurrentUserId(); if (!ownerId) throw new Error("請先登入");
  if (archived) {
    const requests=await getDocs(query(collection(db,"borrowRequests"),where("clothingId","==",clothingId)));
    if (requests.docs.some(entry => OPEN_STATUSES.includes(entry.data().status))) throw new Error("請先完成或拒絕這件衣物的借衣請求");
  }
  await runTransaction(db,async transaction => {
    const ref=doc(db,"clothes",clothingId), snap=await transaction.get(ref);
    if (!snap.exists() || snap.data().ownerId !== ownerId) throw new Error("只能操作自己的衣物");
    transaction.update(ref,{archived:archived===true,updatedAt:Date.now()});
  });
}
export function listenToOwnClothes(userId, onChange, onError, lendableOnly = false) {
  const filters = [where("ownerId","==",userId)];
  if (lendableOnly) filters.push(where("isLendable","==",true));
  return onSnapshot(query(collection(db,"clothes"),...filters), snap => onChange(toList(snap,"clothingId")), onError);
}
export function listenToGroup(groupCode, onChange, onError) {
  return onSnapshot(doc(db,"groups",groupCode), () => onChange(), onError);
}
