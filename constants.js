// constants.js 
export const RECOMMEND_COUNT = 2;
export const UNWORN_DAYS_LIMIT = 90;
export const MAX_GROUP_MEMBERS = 5;

export const CATEGORY_LABELS = { top: "上身", bottom: "下身", outer: "外套", dress: "洋裝" };
export const STATUS_LABELS = {
  pending: "待回覆",ㄨㄟ
  accepted: "已同意",
  rejected: "已拒絕",
  returned: "已歸還・待確認",
  completed: "已完成",
};

export const WEATHER_CITIES = Object.freeze([
  "臺北市", "新北市", "桃園市", "臺中市", "臺南市", "高雄市",
  "基隆市", "新竹市", "嘉義市", "新竹縣", "苗栗縣", "彰化縣",
  "南投縣", "雲林縣", "嘉義縣", "屏東縣", "宜蘭縣", "花蓮縣",
  "臺東縣", "澎湖縣", "金門縣", "連江縣",
]);


export const WEATHER_REPRESENTATIVE_STATIONS = Object.freeze({
  "臺北市": "466920",
});

export const WEATHER_MAX_AGE_MS = 30 * 60 * 1000;
export const LOCAL_WEATHER_PROXY_URL = "http://127.0.0.1:8787/api/weather";
export const WEATHER_PROXY_URL = "weather-observations.json";