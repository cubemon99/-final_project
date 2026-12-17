import { getDailyOutfit } from "./outfitStorage.js";
import { ensurePreferenceOnboarding } from "./preferences.js";
import { thermalOffset, optionLabels } from "./preferenceData.js";
import { fetchCurrentWeather as fetchWeather } from "./weather-live.js";
import { chooseOutfit, getRecommendationMessage, getRecommendations } from "./recommendations.js";
const $ = id => document.getElementById(id);
const citySelect = $("city"), retryButton = $("retryButton"), status = $("status"), outfits = $("outfits");
let requestVersion = 0, savingChoice = false, manualTemp = null;
let userPreferences=null;
function element(tag, className, text) {
  const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node;
}
function renderWeather(weather) {
  $("weatherTemperature").textContent = weather.currentTemp + "°C";
  $("weatherSource").textContent = weather.manual ? "手動設定" : weather.estimated ? "模式估算・備援" : "氣象署實測";
  $("automaticWeatherButton").hidden = !weather.manual;
  $("weatherSummary").textContent = weather.manual ? "依你輸入的氣溫推薦・非即時實測" : `${weather.estimated ? "Open-Meteo" : weather.stationName + "測站"}・${new Intl.DateTimeFormat("zh-TW",{timeZone:"Asia/Taipei",month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date(weather.observedAt))} ${weather.estimated ? "估算（非測站實測）" : "觀測"}`;
  if(weather.estimated){const credit=element("a","","Open-Meteo 來源");credit.href="https://open-meteo.com/";credit.target="_blank";credit.rel="noopener noreferrer";$("weatherSummary").append(" · ",credit);}
}
async function loadClothes() {
  const { getCurrentUserId } = await import("./sharedCloset.js");
  const userId = getCurrentUserId();
  if (!userId) throw new Error("先到「共享衣櫃」登入，再查看今日推薦。");
  const { db } = await import("./firebase.js");
  const { collection, getDocs, query, where } = await import("https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js");
  const snapshot = await getDocs(query(collection(db,"clothes"),where("ownerId","==",userId)));
  return snapshot.docs.map(entry => ({...entry.data(),clothingId:entry.id})).filter(clothing => clothing.archived !== true);
}
function clothingFigure(clothing) {
  const figure = element("figure","outfit-piece");
  let photo;
  if (clothing.photoUrl) {
    photo = element("img","clothing-photo"); photo.src = clothing.photoUrl; photo.alt = clothing.name;
    photo.addEventListener("error",() => photo.replaceWith(element("div","clothing-photo no-photo","照片無法載入")),{once:true});
  } else if (["shirt","coat","pants"].includes(clothing.imageKey)) {
    photo = element("div","clothing-photo generated-photo"); photo.dataset.imageKey = clothing.imageKey;
    photo.setAttribute("role","img"); photo.setAttribute("aria-label",clothing.name + "（AI 示意圖）");
  } else { photo = element("div","clothing-photo no-photo",{top:"上身",bottom:"下身",outer:"外套",dress:"洋裝"}[clothing.category] || "衣物"); }
  const label = clothing.name + (!clothing.photoUrl && ["shirt","coat","pants"].includes(clothing.imageKey) ? " · 示意圖" : "");
  figure.append(photo,element("figcaption","",label)); return figure;
}
function renderOutfits(weather, clothes, version) {
  const effectiveTemp=weather.currentTemp+thermalOffset(userPreferences);
  const recommendations = getRecommendations(effectiveTemp,clothes,userPreferences);
  const clothesById = new Map(clothes.map(clothing => [clothing.clothingId,clothing]));
  const choices = [recommendations.outfitA,recommendations.outfitB].filter(Boolean);
  outfits.replaceChildren(); status.textContent = choices.length ? "" : getRecommendationMessage(effectiveTemp,clothes,recommendations);
  $("emptyAction").hidden = choices.length > 0;
  choices.forEach((outfit,index) => {
    const card = element("article","outfit-card");
    const head = element("div","outfit-header"), reason = element("p","outfit-reason",index === 0 ? "溫度適合・優先少穿" : "另一種搭配");
    head.append(element("h2","",index === 0 ? "方案 A" : "方案 B"),reason);
    const pieces = element("div","outfit-pieces");
    for (const clothingId of [outfit.topId,outfit.bottomId,outfit.outerId].filter(Boolean)) {
      const clothing = clothesById.get(clothingId); if (clothing) pieces.append(clothingFigure(clothing));
    }
    const button = element("button","btn btn-primary choose-outfit","就穿這套"); button.type = "button";
    button.addEventListener("click",async () => {
      if (savingChoice || button.disabled || version !== requestVersion) return;
      savingChoice = true;
      const buttons = [...outfits.querySelectorAll("button")]; buttons.forEach(control => {control.disabled = true;});
      [citySelect,retryButton,$("manualWeatherButton"),$("automaticWeatherButton")].forEach(control => {control.disabled = true;});
      button.textContent = "正在儲存…";
      try {
        await chooseOutfit(outfit);
        [...outfits.children].forEach(other => {other.hidden = other !== card;});
        card.classList.add("is-chosen"); button.textContent = "✓ 已選擇"; reason.textContent = "已記錄今天穿著";
        $("selectionNotice").textContent = "穿著記錄已儲存，這套衣物的穿著次數已更新。"; $("selectionNotice").hidden = false;
        $("restartRecommendation").hidden = false; status.textContent = "";
      } catch(error) {
        status.textContent = "儲存失敗：" + error.message; buttons.forEach(control => {control.disabled = false;}); button.textContent = "就穿這套";
      } finally {
        savingChoice = false;
        [citySelect,retryButton,$("manualWeatherButton"),$("automaticWeatherButton")].forEach(control => {control.disabled = false;});
      }
    });
    card.append(head,pieces,button); outfits.append(card);
  });
  const neglected = clothes.find(clothing => clothing.lastWornDate && Number.isFinite(Date.parse(clothing.lastWornDate)) && (Date.now() - new Date(clothing.lastWornDate + "T00:00:00+08:00").getTime()) / 86400000 >= 90);
  $("unwornNotice").hidden = !neglected;
  if (neglected) $("unwornNotice").textContent = neglected.name + "已超過 90 天沒穿";
}

function renderSavedOutfit(outfit, clothes) {
  const byId = new Map(clothes.map(clothing => [clothing.clothingId, clothing]));
  const ids = [outfit.topId, outfit.bottomId, outfit.outerId].filter(Boolean);
  outfits.replaceChildren();
  const card = element("article", "outfit-card is-chosen");
  const head = element("div", "outfit-header");
  head.append(element("h2", "", "今日穿搭"), element("p", "outfit-reason", "已記錄今天穿著"));
  const pieces = element("div", "outfit-pieces");
  for (const id of ids) if (byId.has(id)) pieces.append(clothingFigure(byId.get(id)));
  const button = element("button", "btn btn-primary choose-outfit", "✓ 已選擇");
  button.type = "button"; button.disabled = true;
  card.append(head, pieces, button); outfits.append(card);
  $("emptyAction").hidden = true;
  $("restartRecommendation").hidden = false;
  $("selectionNotice").hidden = false;
  $("selectionNotice").textContent = ids.every(id => byId.has(id))
    ? "已還原今天選好的穿搭，穿著次數不會重複計算。"
    : "這套穿搭的部分衣物已移除，你可以重新挑選。";
  status.textContent = "";
}

async function loadToday({ reselect = false } = {}) {
  if (savingChoice) return;
  const version = ++requestVersion, city = citySelect.value;
  status.textContent = "正在讀取天氣與你的衣櫃…"; outfits.replaceChildren();
  $("weatherTemperature").textContent = "—°C"; $("weatherSummary").textContent = "正在查詢…";
  ["emptyAction","selectionNotice","restartRecommendation","unwornNotice"].forEach(id => {$(id).hidden = true;}); retryButton.hidden = true;
  const [weatherResult,clothesResult,choiceResult] = await Promise.allSettled([
    manualTemp === null ? fetchWeather(city) : Promise.resolve({city,currentTemp:manualTemp,manual:true}), loadClothes(), getDailyOutfit(),
  ]);
  if (version !== requestVersion) return;
  if (weatherResult.status === "fulfilled") renderWeather(weatherResult.value);
  // Restore the committed choice before generating recommendations, even if weather is unavailable.
  if (choiceResult.status === "fulfilled" && choiceResult.value && clothesResult.status === "fulfilled" && !reselect) {
    renderSavedOutfit(choiceResult.value, clothesResult.value);
    if (weatherResult.status === "rejected") {
      $("weatherSummary").textContent = "暫時無法更新天氣；今天選好的穿搭已保留。";
      retryButton.hidden = false;
    }
    return;
  }
  if (choiceResult.status === "rejected") {
    status.textContent = "無法讀取今天的穿搭紀錄，請重試，避免覆蓋已選好的組合。";
    retryButton.hidden = false; return;
  }
  if (weatherResult.status === "rejected") {
    $("weatherSummary").textContent = "暫時無法取得最新實測，可手動輸入氣溫。";
    status.textContent = weatherResult.reason.message || "天氣查詢失敗"; retryButton.hidden = false; return;
  }
  renderWeather(weatherResult.value);
  if (clothesResult.status === "rejected") {
    status.textContent = clothesResult.reason.message || "衣櫃讀取失敗，請稍後重試。";
    $("emptyAction").textContent = "前往共享衣櫃登入 →"; $("emptyAction").href = "./SharedClosetScreen.html"; $("emptyAction").hidden = false; retryButton.hidden = false; return;
  }
  $("emptyAction").textContent = "新增衣物，開始今日搭配 →"; $("emptyAction").href = "./SharedClosetScreen.html?view=mine";
  renderOutfits(weatherResult.value,clothesResult.value,version);
}
citySelect.addEventListener("change",loadToday); retryButton.addEventListener("click",loadToday);
$("weatherForm").addEventListener("submit",event => event.preventDefault());
$("manualWeatherButton").onclick = () => { $("manualTemperature").value = manualTemp ?? ""; $("manualWeatherDialog").showModal(); };
$("closeManualButton").onclick = () => $("manualWeatherDialog").close();
$("manualWeatherForm").onsubmit = event => {
  event.preventDefault(); const value = Number($("manualTemperature").value);
  if (!Number.isInteger(value) || value < -20 || value > 50 || $("manualTemperature").value === "") return;
  manualTemp = value; $("manualWeatherDialog").close(); loadToday();
};
$("automaticWeatherButton").onclick = () => { manualTemp = null; loadToday(); };
$("restartRecommendation").onclick = () => loadToday({ reselect: true });
async function startToday(){
  const link=element("a","style-settings-link","我的風格");link.href="./Onboarding.html?returnTo=.%2Findex.html";document.querySelector(".page-header").append(link);
  try {
    const profile=await ensurePreferenceOnboarding("./index.html");if(profile.redirected)return;
    userPreferences=profile.preferences;
    if(userPreferences){const offset=thermalOffset(userPreferences),styles=optionLabels("styles",userPreferences.styles).join("・"),note=element("p","hint preference-hint",`依「${styles}」・${optionLabels('thermal',userPreferences.thermal).join('')}（體感 ${offset>0?'+':''}${offset}°C）推薦`);document.getElementById("weatherForm").after(note);}
    await loadToday();
  } catch(error){status.textContent="讀取設定失敗："+error.message;retryButton.hidden=false;}
}
document.querySelector('.bottom-tab-bar a.is-active')?.addEventListener("click", event => event.preventDefault());
startToday();
