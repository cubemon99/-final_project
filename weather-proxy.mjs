import { createServer } from "node:http";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { WEATHER_CITIES } from "./constants.js";

const CWA_ENDPOINT = "https://opendata.cwa.gov.tw/api/v1/rest/datastore/O-A0003-001";
const CITY_SET = new Set(WEATHER_CITIES);

function normalizeCity(value) {
  return String(value ?? "").trim().replaceAll("台", "臺");
}

function setCorsHeaders(request, response) {
  const origin = request.headers.origin;
  if (!origin) return true;

  let parsedOrigin;
  try {
    parsedOrigin = new URL(origin);
  } catch {
    return false;
  }
  const isLoopback = parsedOrigin.protocol === "http:" &&
    (parsedOrigin.hostname === "localhost" || parsedOrigin.hostname === "127.0.0.1");
  if (!isLoopback) return false;

  response.setHeader("Access-Control-Allow-Origin", origin);
  response.setHeader("Vary", "Origin");
  response.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  response.setHeader("Access-Control-Allow-Headers", "Content-Type");
  return true;
}

function sendJson(response, statusCode, body) {
  response.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  response.end(JSON.stringify(body));
}

async function handleWeatherRequest(request, response) {
  if (!setCorsHeaders(request, response)) {
    sendJson(response, 403, { error: { code: "ORIGIN_DENIED", message: "此本機代理只接受本機開發頁面。" } });
    return;
  }

  if (request.method === "OPTIONS") {
    response.writeHead(204);
    response.end();
    return;
  }

  const requestUrl = new URL(request.url, "http://127.0.0.1:8787");
  if (request.method !== "GET" || requestUrl.pathname !== "/api/weather") {
    sendJson(response, 404, { error: { code: "NOT_FOUND", message: "找不到此本機天氣路徑。" } });
    return;
  }
  if ([...requestUrl.searchParams.keys()].some((key) => key !== "city") ||
      requestUrl.searchParams.getAll("city").length !== 1) {
    sendJson(response, 400, { error: { code: "INVALID_QUERY", message: "查詢只接受一個縣市欄位。" } });
    return;
  }

  const city = normalizeCity(requestUrl.searchParams.get("city"));
  if (!CITY_SET.has(city)) {
    sendJson(response, 400, { error: { code: "INVALID_CITY", message: "請指定臺灣縣市。" } });
    return;
  }
  const authorization = process.env.CWA_API_KEY;
  if (!authorization?.trim()) {
    sendJson(response, 503, { error: { code: "MISSING_KEY", message: "氣象署授權尚未設定。" } });
    return;
  }

  const cwaUrl = new URL(CWA_ENDPOINT);
  cwaUrl.searchParams.set("Authorization", authorization.trim());
  cwaUrl.searchParams.set("format", "JSON");

  let cwaResponse;
  try {
    cwaResponse = await fetch(cwaUrl, { signal: AbortSignal.timeout(8000) });
  } catch (error) {
    const timeout = error?.name === "TimeoutError" || error?.name === "AbortError";
    sendJson(response, timeout ? 504 : 502, {
      error: { code: timeout ? "CWA_TIMEOUT" : "CWA_UNAVAILABLE", message: "氣象署觀測查詢失敗。" },
    });
    return;
  }

  if (cwaResponse.status === 401 || cwaResponse.status === 403) {
    sendJson(response, 502, { error: { code: "CWA_AUTH", message: "氣象署授權失敗。" } });
    return;
  }
  if (!cwaResponse.ok) {
    sendJson(response, 502, { error: { code: "CWA_UNAVAILABLE", message: "氣象署觀測服務無法查詢。" } });
    return;
  }

  let data;
  try {
    data = await cwaResponse.json();
  } catch {
    sendJson(response, 502, { error: { code: "CWA_UNAVAILABLE", message: "氣象署回傳資料無法讀取。" } });
    return;
  }
  if (String(data?.success).toLowerCase() !== "true") {
    sendJson(response, 502, { error: { code: "CWA_AUTH", message: "氣象署未接受授權碼或查詢要求。" } });
    return;
  }

  const stations = data.records?.Station;
  if (!Array.isArray(stations)) {
    sendJson(response, 502, { error: { code: "CWA_UNAVAILABLE", message: "氣象署回傳格式不完整。" } });
    return;
  }
  const cityStations = stations.filter((station) => normalizeCity(station?.GeoInfo?.CountyName) === city);
  sendJson(response, 200, { success: "true", records: { Station: cityStations } });
}

export function startWeatherProxy({ port = Number(process.env.WEATHER_PROXY_PORT || 8787) } = {}) {
  const server = createServer((request, response) => {
    handleWeatherRequest(request, response).catch(() => {
      if (!response.headersSent) {
        sendJson(response, 500, { error: { code: "PROXY_ERROR", message: "本機天氣代理發生錯誤。" } });
      } else {
        response.destroy();
      }
    });
  });
  server.listen(port, "127.0.0.1", () => {
    console.log(`Weather proxy listening on http://127.0.0.1:${port}`);
    if (!process.env.CWA_API_KEY?.trim()) {
      console.warn("CWA_API_KEY 尚未設定；天氣查詢會回報設定錯誤。");
    }
  });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  startWeatherProxy();
}
