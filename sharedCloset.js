// sharedCloset.js — 共享衣櫃（負責人：岑倢）
import { db } from "./firebase.js";
import {
  doc, getDoc, setDoc, updateDoc, addDoc,
  collection, query, where, getDocs, arrayUnion,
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

// 建立或更新使用者資料，並記住「我是誰」
export async function registerUser(userId, userName) {
  if (!userId) throw new Error("請輸入 userId");
  localStorage.setItem("userId", userId);
  await setDoc(doc(db, "users", userId), { userId, userName }, { merge: true });
}

// ---------- 群組 ----------

// 加入群組：群組不存在就建立，存在就把自己加進 members
export async function joinGroup(groupCode, userId) {
  if (!groupCode) throw new Error("請輸入群組代碼");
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
}

// 取得群組成員：回傳 [{ userId, userName }, ...]
export async function getGroupMembers(groupCode) {
  const groupSnap = await getDoc(doc(db, "groups", groupCode));
  if (!groupSnap.exists()) return [];

  const memberIds = groupSnap.data().members || [];
  const members = [];
  for (const memberId of memberIds) {
    const userSnap = await getDoc(doc(db, "users", memberId));
    members.push({
      userId: memberId,
      userName: userSnap.exists() ? userSnap.data().userName : memberId,
    });
  }
  return members;
}

// ---------- 朋友衣櫃 ----------

// 只取朋友標記「可外借」的衣服
export async function getFriendCloset(friendId) {
  const q = query(
    collection(db, "clothes"),
    where("ownerId", "==", friendId),
    where("isLendable", "==", true),
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ clothingId: d.id, ...d.data() }));
}

// ---------- 借衣請求 ----------

// 送出借衣請求，回傳 requestId
export async function sendBorrowRequest(clothingId, lenderId) {
  const borrowerId = getCurrentUserId();
  if (!borrowerId) throw new Error("請先登入");
  if (borrowerId === lenderId) throw new Error("不能借自己的衣服");

  const clothingSnap = await getDoc(doc(db, "clothes", clothingId));
  if (!clothingSnap.exists()) throw new Error("找不到這件衣服");

  const requestRef = await addDoc(collection(db, "borrowRequests"), {
    clothingId,
    clothingName: clothingSnap.data().name,
    borrowerId,
    lenderId,
    status: "pending",
    requestDate: todayString(),
    returnDate: "",
  });
  await updateDoc(requestRef, { requestId: requestRef.id });
  return requestRef.id;
}

// 取得自己收到的、送出的請求：回傳 { received: [...], sent: [...] }
export async function getBorrowRequests(userId) {
  const requests = collection(db, "borrowRequests");
  const [receivedSnap, sentSnap] = await Promise.all([
    getDocs(query(requests, where("lenderId", "==", userId))),
    getDocs(query(requests, where("borrowerId", "==", userId))),
  ]);
  const toList = (snap) => snap.docs.map((d) => ({ requestId: d.id, ...d.data() }));
  return { received: toList(receivedSnap), sent: toList(sentSnap) };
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
