import { needsOnboarding, safeReturnTo } from "./preferenceData.js";
import { mountClothingFlow, openClothingForm, openClothingDetails } from "./clothingFlow.js";
// SharedClosetScreen.js — 把共享衣櫃的資料放進畫面（負責人：岑倢）
import {
  getCurrentUser, getCurrentUserId, registerUser, joinGroup, getGroupMembers,
  getFriendCloset, sendBorrowRequest, listenToBorrowRequests, respondToRequest, todayString,
  addClothing, listenToOwnClothes, listenToGroup,
} from "./sharedCloset.js";
import { CATEGORY_LABELS, STATUS_LABELS } from "./constants.js";

const $ = (id) => document.getElementById(id);

// 畫面狀態
let currentUser = null;
let selectedFriend = null;      // { userId, userName }
let selectedClothing = null;    // 正在借的那件衣服
let requests = { received: [], sent: [] };
let activeTab = "received";
let stopListening = null;
let stopGroup = null;
let stopOwn = null;
let stopFriend = null;
let friendVersion = 0;
let ownClothes = [];
let ownCategory = "all";
let showArchived = false;

// ---------- 共用小工具 ----------

function createElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function showToast(message, isError = false) {
  const toast = $("toast");
  toast.textContent = message;
  toast.classList.toggle("is-error", isError);
  toast.hidden = false;
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => { toast.hidden = true; }, 2500);
}

// 包住會出錯的動作：出錯時跳紅色提示，按鈕執行中先停用
async function runAction(button, action) {
  if (button) button.disabled = true;
  try {
    await action();
  } catch (err) {
    console.error(err);
    showToast(err.message, true);
  } finally {
    if (button) button.disabled = false;
  }
}

function showView(viewId) {
  ["closetView", "borrowFormView", "requestsView", "ownClosetView", "clothingFormView", "clothingDetailView"].forEach((id) => { $(id).hidden = id !== viewId; });
  const own = ["ownClosetView","clothingFormView","clothingDetailView"].includes(viewId);
  document.title = (own ? "我的衣櫃" : "共享衣櫃") + "｜二選衣";
  $("ownClosetLink").classList.toggle("is-active", own);
  $("sharedClosetLink").classList.toggle("is-active", !own);
  if (own) { $("ownClosetLink").setAttribute("aria-current","page"); $("sharedClosetLink").removeAttribute("aria-current"); }
  else { $("sharedClosetLink").setAttribute("aria-current","page"); $("ownClosetLink").removeAttribute("aria-current"); }
  window.scrollTo(0, 0);
}

// "2026-12-18" → "12/18"
function shortDate(dateString) {
  if (!dateString) return "";
  const [, month, day] = dateString.split("-");
  return `${Number(month)}/${Number(day)}`;
}

function dateRangeText(request) {
  if (!request.startDate) return `送出於 ${shortDate(request.requestDate)}`;
  return `${shortDate(request.startDate)} – ${shortDate(request.endDate || request.startDate)}`;
}

function createPhoto(clothing) {
  if (clothing.photoUrl) {
    const img = createElement("img", "clothing-photo");
    img.src = clothing.photoUrl;
    img.alt = clothing.name;
    img.addEventListener("error", () => {
      const placeholder = createElement("div", "clothing-photo", "照片無法載入");
      img.replaceWith(placeholder);
    }, { once: true });
    return img;
  }
  const key = clothing.imageKey;
  const photo = createElement("div", "clothing-photo");
  if (["shirt","coat","pants"].includes(key)) {
    photo.classList.add("generated-photo"); photo.dataset.imageKey = key;
    photo.setAttribute("role", "img"); photo.setAttribute("aria-label", clothing.name + "（AI 示意圖）");
    photo.title = "AI 生成示意圖";
  } else { photo.textContent = CATEGORY_LABELS[clothing.category] || "未提供照片"; }
  return photo;
}

// ---------- D1 朋友衣櫃 ----------

async function showFriends(groupCode) {
  const members = await getGroupMembers(groupCode);
  const friends = members.filter((member) => member.userId !== currentUser.userId);
  const friendList = $("friendList");
  friendList.innerHTML = "";

  if (!friends.length) {
    friendList.append(createElement("p", "hint", "群組裡還沒有其他人，把群組代碼傳給朋友吧"));
    $("friendClosetTitle").hidden = true;
    $("friendClosetList").innerHTML = "";
    return;
  }
  friends.forEach((friend) => {
    const chip = createElement("button", "chip", friend.userName);
    chip.type = "button";
    chip.dataset.userId = friend.userId;
    chip.onclick = () => runAction(chip, () => selectFriend(friend));
    friendList.append(chip);
  });
  const stillThere = selectedFriend && friends.find((f) => f.userId === selectedFriend.userId);
  await selectFriend(stillThere || friends[0]);
}

async function selectFriend(friend) {
  if (stopFriend) stopFriend();
  selectedFriend = friend;
  document.querySelectorAll("#friendList .chip").forEach((chip) => {
    chip.classList.toggle("is-active", chip.dataset.userId === friend.userId);
  });
  $("friendClosetTitle").textContent = `${friend.userName}的衣櫃`;
  $("friendClosetTitle").hidden = false;
  await showFriendCloset();
  stopFriend = listenToOwnClothes(friend.userId, () => runAction(null, showFriendCloset), showConnectionError, true);
}

async function showFriendCloset() {
  const list = $("friendClosetList");
  const version = ++friendVersion;
  list.textContent = "正在讀取朋友衣櫃…";
  const clothes = await getFriendCloset(selectedFriend.userId);
  if (version !== friendVersion) return;
  list.innerHTML = "";
  if (!clothes.length) {
    list.append(createElement("p", "empty-text", "這位朋友還沒有開放外借的衣服"));
    return;
  }
  clothes.forEach((clothing) => {
    const card = createElement("div", "clothing-card");
    const borrowButton = createElement("button", "btn btn-outline", clothing.isAvailable ? "借" : "借出中");
    borrowButton.type = "button";
    borrowButton.disabled = !clothing.isAvailable;
    borrowButton.onclick = () => openBorrowForm(clothing);
    card.append(createPhoto(clothing), createElement("p", "clothing-name", clothing.name), borrowButton);
    list.append(card);
  });
}

// D1 下方的請求摘要：收到的待回覆 +（自己送出、還沒結束的）
function showRequestSummary() {
  const list = $("requestSummaryList");
  list.innerHTML = "";
  const pendingReceived = requests.received.filter((r) => r.status === "pending");
  const returnedReceived = requests.received.filter((r) => r.status === "returned");
  const openSent = requests.sent.filter((r) => !["rejected", "completed"].includes(r.status));

  const badge = $("newRequestBadge");
  const needAction = pendingReceived.length + returnedReceived.length;
  badge.textContent = needAction;
  badge.hidden = needAction === 0;

  [...pendingReceived, ...returnedReceived].slice(0, 2).forEach((request) => {
    const row = createElement("div", "card summary-row");
    const text = request.status === "pending"
      ? `${request.borrowerName || request.borrowerId} 想借「${request.clothingName}」`
      : `${request.borrowerName || request.borrowerId} 已歸還「${request.clothingName}」`;
    const viewButton = createElement("button", "btn btn-primary", "查看");
    viewButton.type = "button";
    viewButton.onclick = () => openRequests("received");
    row.append(createElement("span", "", text), viewButton);
    list.append(row);
  });
  openSent.slice(0, 2).forEach((request) => {
    const row = createElement("div", "card summary-row");
    row.onclick = () => openRequests("sent");
    row.append(
      createElement("span", "", `我 → ${request.lenderName || request.lenderId}：${request.clothingName}`),
      createElement("span", "summary-status", STATUS_LABELS[request.status]),
    );
    list.append(row);
  });
  if (!list.children.length) list.append(createElement("p", "hint", "目前沒有借衣請求"));
}

// ---------- D2 送出借衣請求 ----------

function openBorrowForm(clothing) {
  selectedClothing = clothing;
  const summary = $("borrowClothingSummary");
  summary.innerHTML = "";
  const info = createElement("div");
  const details = [CATEGORY_LABELS[clothing.category], clothing.size, "目前可借"].filter(Boolean).join("・");
  info.append(createElement("h2", "", clothing.name), createElement("p", "", details));
  summary.append(createPhoto(clothing), info);

  const today = todayString();
  $("startDateInput").min = today;
  $("endDateInput").min = today;
  $("borrowForm").reset();
  showView("borrowFormView");
}

async function submitBorrowRequest(event) {
  event.preventDefault();
  const startDate = $("startDateInput").value;
  const endDate = $("endDateInput").value;
  if (!startDate || !endDate) {
    showToast("請選擇預計借用日期", true);
    return;
  }
  await runAction($("submitBorrowButton"), async () => {
    await sendBorrowRequest(selectedClothing.clothingId, selectedFriend.userId, {
      startDate,
      endDate,
      message: $("messageInput").value.trim(),
    });
    showToast("已送出借衣請求");
    await showFriendCloset();
    openRequests("sent");
  });
}

// ---------- D3 借衣請求列表 ----------

function openRequests(tab) {
  activeTab = tab;
  showRequestList();
  showView("requestsView");
}

// 依身分和狀態決定按鈕：[文字, 新狀態, 樣式]
function getActions(request, isReceived) {
  if (isReceived && request.status === "pending") {
    return [["拒絕", "rejected", "btn-outline"], ["同意", "accepted", "btn-primary"]];
  }
  if (isReceived && request.status === "returned") return [["確認收到", "completed", "btn-primary"]];
  if (!isReceived && request.status === "accepted") return [["我已歸還", "returned", "btn-primary"]];
  return [];
}

function createRequestCard(request, isReceived) {
  const card = createElement("article", "card request-card");
  const title = isReceived
    ? `${request.borrowerName || request.borrowerId} 想借「${request.clothingName}」`
    : `向 ${request.lenderName || request.lenderId} 借「${request.clothingName}」`;
  const pill = createElement("span", "status-pill", STATUS_LABELS[request.status]);
  pill.classList.toggle("is-pending", request.status === "pending");

  const head = createElement("div", "request-head");
  head.append(createElement("p", "request-title", title), pill);
  card.append(head, createElement("p", "request-meta", dateRangeText(request)));
  if (request.message) card.append(createElement("p", "request-meta", `留言：${request.message}`));

  const actions = getActions(request, isReceived);
  if (actions.length) {
    const actionRow = createElement("div", "request-actions");
    actions.forEach(([label, status, style]) => {
      const button = createElement("button", `btn ${style}`, label);
      button.type = "button";
      button.onclick = () => runAction(button, async () => {
        await respondToRequest(request.requestId, status);
        showToast(`已${label}`);
        if (selectedFriend) await showFriendCloset();
      });
      actionRow.append(button);
    });
    card.append(actionRow);
  }
  return card;
}

function showRequestList() {
  const pendingCount = requests.received.filter((r) => r.status === "pending").length;
  $("receivedTab").textContent = pendingCount ? `收到 (${pendingCount})` : "收到";
  $("receivedTab").classList.toggle("is-active", activeTab === "received");
  $("sentTab").classList.toggle("is-active", activeTab === "sent");

  const list = $("requestList");
  list.innerHTML = "";
  const isReceived = activeTab === "received";
  const items = isReceived ? requests.received : requests.sent;
  if (!items.length) {
    list.append(createElement("p", "hint", isReceived ? "還沒有人向你借衣服" : "你還沒有送出借衣請求"));
    return;
  }
  items.forEach((request) => list.append(createRequestCard(request, isReceived)));
}

// ---------- 登入與啟動 ----------

function askLogin() {
  return new Promise((resolve) => {
    const dialog = $("loginDialog");
    $("loginForm").onsubmit = async (event) => {
      event.preventDefault();
      await runAction(null, async () => {
        await registerUser($("loginUserIdInput").value.trim(), $("loginUserNameInput").value.trim());
        dialog.close();
        resolve();
      });
    };
    $("closeLoginButton").onclick = () => { dialog.close(); resolve(false); };
    dialog.oncancel = () => resolve(false);
    dialog.showModal();
  });
}

function showCurrentUser() {
  const text = $("currentUserText");
  text.textContent = `目前身分：${currentUser.userName}（${currentUser.userId}） `;
  const switchButton = createElement("button", "", "切換");
  switchButton.type = "button";
  switchButton.onclick = () => {
    localStorage.removeItem("userId");
    localStorage.removeItem("groupCode");
    location.reload();
  };
  text.append(switchButton);
}

function startListening() {
  if (stopListening) stopListening();
  stopListening = listenToBorrowRequests(currentUser.userId, (latest) => {
    $("connectionStatus").textContent = "已連接 Firebase・借衣請求即時同步";
    requests = latest;
    showRequestSummary();
    showRequestList();
  }, showConnectionError);
}

async function init() {
  wireNavigation();
  if (!getCurrentUserId()) await askLogin();
  if (!getCurrentUserId()) {
    $("connectionStatus").textContent = "請點下方「共享衣櫃」登入，再使用群組與衣物建檔。";
    $("groupForm").hidden = true;
    $("clothingForm").querySelectorAll("input,select,button").forEach(control => { control.disabled = true; });
    return;
  }
  currentUser = await getCurrentUser();
  if(needsOnboarding(currentUser)){location.replace("./Onboarding.html?returnTo="+encodeURIComponent(safeReturnTo(location.pathname+location.search)));return;}
  showCurrentUser();
  startListening();
  if (stopOwn) stopOwn();
  stopOwn = listenToOwnClothes(currentUser.userId, renderOwnClothes, showConnectionError);


  const groupCode = localStorage.getItem("groupCode") || currentUser.groupCode;
  if (groupCode) {
    $("groupCodeInput").value = groupCode;
    await runAction(null, () => showFriends(groupCode));
    watchGroup(groupCode);
  }

  $("groupForm").onsubmit = (event) => {
    event.preventDefault();
    const button = event.submitter;
    runAction(button, async () => {
      const code = $("groupCodeInput").value.trim();
      await joinGroup(code, currentUser.userId);
      showToast(`已加入 ${code}`);
      await showFriends(code);
      watchGroup(code);
    });
  };
  $("borrowForm").onsubmit = submitBorrowRequest;
  $("openRequestsButton").onclick = () => openRequests(activeTab);
  $("receivedTab").onclick = () => { activeTab = "received"; showRequestList(); };
  $("sentTab").onclick = () => { activeTab = "sent"; showRequestList(); };
  document.querySelectorAll("[data-back]").forEach((button) => {
    button.onclick = () => showView("closetView");
  });
}

function showConnectionError(err) {
  console.error(err);
  const text = err.code === "permission-denied" ? "Firebase 拒絕存取，請專案管理員檢查 Firestore 規則。" : "Firebase 連線失敗，請確認網路後重新整理。";
  $("connectionStatus").textContent = text;
  $("ownClosetStatus").textContent = text;
  showToast(text, true);
}
function watchGroup(code) {
  if (stopGroup) stopGroup();
  stopGroup = listenToGroup(code, () => runAction(null, () => showFriends(code)), showConnectionError);
}
function wireNavigation() {
  $("addClothingButton").onclick = async () => {
    if (!currentUser) { await askLogin(); if (getCurrentUserId()) location.reload(); return; }
    openClothingForm();
  };
  mountClothingFlow({showView,showToast,runAction,createPhoto,getClothes:()=>ownClothes});
  $("toggleArchivedClothes").onclick=()=>{showArchived=!showArchived;renderOwnClothes(ownClothes);};
  document.querySelectorAll("#ownCategoryFilters [data-category]").forEach(button => {
    button.onclick = () => {
      ownCategory = button.dataset.category;
      document.querySelectorAll("#ownCategoryFilters [data-category]").forEach(chip => {
        const active = chip === button; chip.classList.toggle("is-active",active); chip.setAttribute("aria-pressed",String(active));
      });
      renderOwnClothes(ownClothes);
    };
  });
  $("ownClosetLink").onclick = event => {
    event.preventDefault();
    if (!currentUser) { location.href = "./SharedClosetScreen.html?view=mine"; return; }
    showView("ownClosetView");
  };
  $("sharedClosetLink").onclick = event => {
    event.preventDefault();
    if (!currentUser) { location.reload(); return; }
    showView("closetView");
  };
  if (new URLSearchParams(location.search).get("view") === "mine") showView("ownClosetView");

}
function renderOwnClothes(clothes) {
  ownClothes = clothes;
  $("ownClothingCount").textContent = "共 " + clothes.filter(item=>item.archived!==true).length + " 件";
  $("toggleArchivedClothes").hidden=!clothes.some(item=>item.archived===true);
  $("toggleArchivedClothes").textContent=showArchived?"返回我的衣櫃":"查看已刪除衣物";
  const list = $("ownClosetList"); list.replaceChildren();
  const visible = clothes.filter(clothing => (clothing.archived===true)===showArchived && (ownCategory === "all" || clothing.category === ownCategory));
  $("ownClosetStatus").textContent = !clothes.length ? "還沒有衣物，點右上角「＋ 新增」建立第一件。" : !visible.length ? "這個分類還沒有衣物。" : "";
  visible.slice().sort((a,b) => (b.createdAt || 0) - (a.createdAt || 0)).forEach(clothing => {
    const card = createElement("article", "clothing-card wardrobe-item");
    card.tabIndex=0;card.setAttribute("role","button");card.setAttribute("aria-label","查看"+clothing.name);
    card.onclick=()=>openClothingDetails(clothing);card.onkeydown=event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();openClothingDetails(clothing);}};
    const photo = createElement("div", "photo-wrap"); photo.append(createPhoto(clothing));
    card.append(photo, createElement("p", "clothing-name", clothing.name));
    if (clothing.lastWornDate) {
      const days = Math.floor((Date.now() - new Date(clothing.lastWornDate + "T00:00:00+08:00").getTime()) / 86400000);
      if (days >= 90) { photo.append(createElement("span","unworn-dot")); card.append(createElement("p","unworn-label",days + " 天沒穿")); }
    }
    if (!clothing.photoUrl && ["shirt","coat","pants"].includes(clothing.imageKey)) card.append(createElement("p","photo-note","AI 示意圖"));
    list.append(card);
  });
}
window.addEventListener("pagehide", () => { stopListening?.(); stopGroup?.(); stopOwn?.(); stopFriend?.(); });
init().catch(showConnectionError);
