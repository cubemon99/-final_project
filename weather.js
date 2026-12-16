import {
  WEATHER_CITIES,
  LOCAL_WEATHER_PROXY_URL,
  WEATHER_MAX_AGE_MS,
  WEATHER_PROXY_URL,
  WEATHER_REPRESENTATIVE_STATIONS,
} from "./constants.js";

const cityNames = new Map(WEATHER_CITIES.map((city) => [city, city]));

function defaultWeatherEndpoint() {
  const hostname = typeof window === "undefined" ? "" : window.location.hostname;
  return ["localhost", "127.0.0.1", "::1"].includes(hostname)
    ? LOCAL_WEATHER_PROXY_URL
    : WEATHER_PROXY_URL;
}

export function normalizeWeatherCity(city) {
  const name = String(city ?? "").trim().replaceAll("台", "臺");
  return cityNames.get(name) ?? "";
}

function readTemperature(value) {
  if (value === null || value === undefined) return null;
  const text = String(value).trim().toUpperCase();
  if (!text || text === "X" || !Number.isFinite(Number(text))) return null;
  const temperature = Number(text);
  if (temperature === -99 || temperature === -999) return null;
  return temperature;
}

export function parseCwaObservations(data, city, {
  now = new Date(),
  maxAgeMs = WEATHER_MAX_AGE_MS,
  representativeStation,
} = {}) {
  const normalizedCity = normalizeWeatherCity(city);
  if (!normalizedCity) throw new Error("請選擇有效的臺灣縣市。");

  const stations = data?.records?.Station;
  if (!Array.isArray(stations)) {
    throw new Error("氣象署回傳格式不完整，暫時無法讀取測站觀測，請重試。");
  }

  const countyStations = stations.filter((station) => (
    normalizeWeatherCity(station?.GeoInfo?.CountyName) === normalizedCity
  ));
  if (!countyStations.length) {
    throw new Error(`${normalizedCity}目前沒有可用的氣象署測站資料，請重試。`);
  }

  const nowMs = now instanceof Date ? now.getTime() : Number(now);
  const validTemperatures = countyStations.flatMap((station) => {
    const temperature = readTemperature(station?.WeatherElement?.AirTemperature);
    const observedAt = station?.ObsTime?.DateTime;
    const observedMs = typeof observedAt === "string" ? Date.parse(observedAt) : NaN;
    if (temperature === null || !Number.isFinite(observedMs)) return [];
    return [{ station, temperature, observedAt, observedMs }];
  });

  if (!validTemperatures.length) {
    throw new Error(`${normalizedCity}目前測站氣溫缺值或儀器故障，沒有可用的實測資料，請重試。`);
  }

  const notFuture = validTemperatures.filter(({ observedMs }) => observedMs <= nowMs + 5 * 60 * 1000);
  if (!notFuture.length) {
    throw new Error(`${normalizedCity}測站回傳的觀測時間晚於目前時間，資料時間異常，請重試。`);
  }

  const fresh = notFuture.filter(({ observedMs }) => nowMs - observedMs <= maxAgeMs);
  if (!fresh.length) {
    throw new Error(`${normalizedCity}最新觀測已超過 30 分鐘，資料過舊，請重試。`);
  }

  fresh.sort((first, second) => second.observedMs - first.observedMs);
  const preferredStation = representativeStation ?? WEATHER_REPRESENTATIVE_STATIONS[normalizedCity];
  const selected = preferredStation
    ? fresh.find(({ station }) => (
      station.StationId === preferredStation || station.StationName === preferredStation
    )) ?? fresh[0]
    : fresh[0];

  return {
    city: normalizedCity,
    currentTemp: Math.round(selected.temperature),
    stationName: selected.station.StationName,
    observedAt: selected.observedAt,
  };
}

const proxyErrors = {
  MISSING_KEY: "天氣服務端尚未設定 CWA_API_KEY，請聯絡網站管理者。",
  CWA_AUTH: "氣象署授權失敗，請聯絡網站管理者確認授權碼。",
  CWA_TIMEOUT: "連線氣象署逾時，請稍後重試。",
  CWA_UNAVAILABLE: "目前無法連線氣象署觀測服務，請稍後重試。",
};

export async function fetchWeather(city, {
  now = new Date(),
  maxAgeMs = WEATHER_MAX_AGE_MS,
  representativeStation,
  fetchImpl = fetch,
  endpoint,
} = {}) {
  const normalizedCity = normalizeWeatherCity(city);
  if (!normalizedCity) throw new Error("請選擇有效的臺灣縣市。");

  let response;
  let isLocalProxy = false;
  try {
    const baseUrl = typeof window === "undefined" ? "https://unit-test.invalid/" : window.location.href;
    const url = new URL(endpoint ?? defaultWeatherEndpoint(), baseUrl);
    isLocalProxy = url.origin === new URL(LOCAL_WEATHER_PROXY_URL).origin;
    url.searchParams.set("city", normalizedCity);
    response = await fetchImpl(url, {
      signal: AbortSignal.timeout(25000),
      cache: "no-store",
    });
  } catch (error) {
    if (error?.name === "TimeoutError" || error?.name === "AbortError") {
      throw new Error(isLocalProxy
        ? "連線本機天氣代理逾時，請確認代理正在執行後重試。"
        : "線上天氣服務逾時，請稍後重試。");
    }
    throw new Error(isLocalProxy
      ? "無法連線本機天氣代理，請啟動 node weather-proxy.mjs 後重試。"
      : "無法連線線上天氣服務，請稍後重試。");
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error("天氣服務回傳了無法讀取的資料，請重試。");
  }

  if (!response.ok) {
    const code = payload?.error?.code;
    throw new Error(proxyErrors[code] ?? "氣象署觀測查詢失敗，請稍後重試。");
  }

  return parseCwaObservations(payload, normalizedCity, { now, maxAgeMs, representativeStation });
}
