// SharedClosetScreen.js — 把共享衣櫃的資料放進畫面（負責人：岑倢）
import {
  getCurrentUser, getCurrentUserId, registerUser, joinGroup, getGroupMembers,
  getFriendCloset, sendBorrowRequest, listenToBorrowRequests, respondToRequest, todayString,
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
  ["closetView", "borrowFormView", "requestsView"].forEach((id) => { $(id).hidden = id !== viewId; });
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
    return img;
  }
  return createElement("div", "clothing-photo", CATEGORY_LABELS[clothing.category] || "");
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
    chip.onclick = () => selectFriend(friend);
    friendList.append(chip);
  });
  const stillThere = selectedFriend && friends.find((f) => f.userId === selectedFriend.userId);
  await selectFriend(stillThere || friends[0]);
}

async function selectFriend(friend) {
  selectedFriend = friend;
  document.querySelectorAll("#friendList .chip").forEach((chip) => {
    chip.classList.toggle("is-active", chip.dataset.userId === friend.userId);
  });
  $("friendClosetTitle").textContent = `${friend.userName}的衣櫃`;
  $("friendClosetTitle").hidden = false;
  await showFriendCloset();
}

async function showFriendCloset() {
  const list = $("friendClosetList");
  const clothes = await getFriendCloset(selectedFriend.userId);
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
    requests = latest;
    showRequestSummary();
    showRequestList();
  });
}

async function init() {
  if (!getCurrentUserId()) await askLogin();
  currentUser = await getCurrentUser();
  showCurrentUser();
  startListening();

  const groupCode = localStorage.getItem("groupCode") || currentUser.groupCode;
  if (groupCode) {
    $("groupCodeInput").value = groupCode;
    await runAction(null, () => showFriends(groupCode));
  }

  $("groupForm").onsubmit = (event) => {
    event.preventDefault();
    const button = event.submitter;
    runAction(button, async () => {
      const code = $("groupCodeInput").value.trim();
      await joinGroup(code, currentUser.userId);
      showToast(`已加入 ${code}`);
      await showFriends(code);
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

init();
