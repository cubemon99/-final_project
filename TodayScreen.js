import { fetchWeather } from "./weather.js";
import { chooseOutfit, getRecommendationMessage, getRecommendations } from "./recommendations.js";

const citySelect = document.querySelector("#city");
const retryButton = document.querySelector("#retryButton");
const weatherSummary = document.querySelector("#weatherSummary");
const status = document.querySelector("#status");
const outfits = document.querySelector("#outfits");
let requestVersion = 0;
let savingChoice = false;

function formatTaiwanTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "觀測時間無法辨識";
  return new Intl.DateTimeFormat("zh-TW", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
}

function renderWeather(weather) {
  weatherSummary.textContent = `${weather.city}｜實測氣溫 ${weather.currentTemp}°C｜測站：${weather.stationName}｜觀測時間：${formatTaiwanTime(weather.observedAt)}（台灣時間）`;
}

async function loadClothes() {
  const { getCurrentUserId } = await import("./sharedCloset.js");
  const userId = getCurrentUserId();
  if (!userId) throw new Error("尚未登入，請先在小組頁面登入後再讀取衣櫃。");

  const { db } = await import("./firebase.js");
  const { collection, getDocs, query, where } = await import(
    "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js"
  );
  const snapshot = await getDocs(query(collection(db, "clothes"), where("ownerId", "==", userId)));
  return snapshot.docs.map((entry) => ({ ...entry.data(), clothingId: entry.id }));
}

function makeClothingRow(clothing) {
  const row = document.createElement("p");
  if (clothing.photoUrl) {
    const image = document.createElement("img");
    image.src = clothing.photoUrl;
    image.alt = "";
    image.addEventListener("error", () => image.remove(), { once: true });
    row.append(image);
  }
  row.append(document.createTextNode(clothing.name || "未命名衣物"));
  return row;
}

function renderOutfits(weather, clothes, version) {
  const recommendations = getRecommendations(weather.currentTemp, clothes);
  const clothesById = new Map(clothes.map((clothing) => [clothing.clothingId, clothing]));
  status.textContent = getRecommendationMessage(weather.currentTemp, clothes, recommendations);

  [recommendations.outfitA, recommendations.outfitB].filter(Boolean).forEach((outfit, index) => {
    const card = document.createElement("article");
    const title = document.createElement("h2");
    title.textContent = index === 0 ? "穿搭 A" : "穿搭 B";
    card.append(title);

    for (const clothingId of [outfit.topId, outfit.bottomId, outfit.outerId].filter(Boolean)) {
      const clothing = clothesById.get(clothingId);
      if (clothing) card.append(makeClothingRow(clothing));
    }

    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "選這套並記錄穿著";
    button.addEventListener("click", async () => {
      if (savingChoice || button.disabled || version !== requestVersion) return;
      savingChoice = true;
      const choiceButtons = [...outfits.querySelectorAll("button")];
      choiceButtons.forEach((control) => { control.disabled = true; });
      citySelect.disabled = true;
      retryButton.disabled = true;
      try {
        await chooseOutfit(outfit);
        button.textContent = "已記錄穿著";
        status.textContent = "已更新這套穿搭中每件衣服的 wearCount 與 lastWornDate。";
      } catch (error) {
        status.textContent = `穿著記錄失敗：${error.message || "請稍後重試。"}`;
        choiceButtons.forEach((control) => { control.disabled = false; });
      } finally {
        savingChoice = false;
        citySelect.disabled = false;
        retryButton.disabled = false;
      }
    });
    card.append(button);
    outfits.append(card);
  });
}

async function loadToday() {
  if (savingChoice) return;
  const version = ++requestVersion;
  const city = citySelect.value;
  let weather = null;
  let weatherError = null;
  let clothes = null;
  let clothesError = null;
  let weatherReady = false;
  let clothesReady = false;

  weatherSummary.textContent = "正在查詢氣象署最新實測……";
  status.textContent = "正在載入今日天氣與衣櫃……";
  outfits.replaceChildren();
  retryButton.hidden = true;

  const renderAvailableResults = () => {
    if (version !== requestVersion || !weatherReady) return;
    if (weatherError) {
      weatherSummary.textContent = "目前沒有可用的實測氣溫。";
      status.textContent = weatherError;
      retryButton.hidden = false;
      return;
    }

    renderWeather(weather);
    if (!clothesReady) {
      status.textContent = "天氣已載入，正在讀取你的衣櫃……";
      return;
    }
    if (clothesError) {
      status.textContent = `天氣已載入；衣櫃讀取失敗：${clothesError}`;
      retryButton.hidden = false;
      return;
    }
    renderOutfits(weather, clothes, version);
  };

  const weatherTask = fetchWeather(city).then((result) => {
    weather = result;
    weatherReady = true;
    renderAvailableResults();
  }).catch((error) => {
    weatherError = error.message || "天氣查詢失敗，請重試。";
    weatherReady = true;
    renderAvailableResults();
  });

  const clothesTask = loadClothes().then((result) => {
    clothes = result;
    clothesReady = true;
    renderAvailableResults();
  }).catch((error) => {
    clothesError = error.message || "無法讀取衣櫃。";
    clothesReady = true;
    renderAvailableResults();
  });

  await Promise.all([weatherTask, clothesTask]);
}

citySelect.addEventListener("change", loadToday);
retryButton.addEventListener("click", loadToday);
document.querySelector("#weatherForm").addEventListener("submit", (event) => event.preventDefault());
loadToday();
