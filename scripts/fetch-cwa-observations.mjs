import { writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { WEATHER_CITIES } from "../constants.js";

const CWA_ENDPOINT = "https://opendata.cwa.gov.tw/api/v1/rest/datastore/O-A0003-001";
const allowedCities = new Set(WEATHER_CITIES);
const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function normalizeCity(value) {
  return String(value ?? "").trim().replaceAll("台", "臺");
}

export function createWeatherSnapshot(data, generatedAt = new Date()) {
  if (String(data?.success).toLowerCase() !== "true" || !Array.isArray(data?.records?.Station)) {
    throw new Error("氣象署回傳格式不完整，沒有發布新的天氣資料。");
  }

  const observedStations = data.records.Station.filter((station) => (
    allowedCities.has(normalizeCity(station?.GeoInfo?.CountyName))
  ));
  const timestamp = generatedAt instanceof Date ? generatedAt.toISOString() : new Date(generatedAt).toISOString();
  return {
    success: "true",
    generatedAt: timestamp,
    records: { Station: observedStations },
  };
}

export async function fetchAndWriteWeatherSnapshot({ apiKey = process.env.CWA_API_KEY } = {}) {
  if (!apiKey?.trim()) throw new Error("CWA_API_KEY 未設定；沒有發布新的天氣資料。");

  const cwaUrl = new URL(CWA_ENDPOINT);
  cwaUrl.searchParams.set("Authorization", apiKey.trim());
  cwaUrl.searchParams.set("format", "JSON");

  let response;
  try {
    response = await fetch(cwaUrl, { signal: AbortSignal.timeout(8000) });
  } catch (error) {
    const timeout = error?.name === "TimeoutError" || error?.name === "AbortError";
    throw new Error(timeout ? "連線氣象署逾時；沒有發布新的天氣資料。" : "無法連線氣象署；沒有發布新的天氣資料。");
  }

  if (response.status === 401 || response.status === 403) {
    throw new Error("氣象署授權失敗；沒有發布新的天氣資料。");
  }
  if (!response.ok) throw new Error("氣象署觀測查詢失敗；沒有發布新的天氣資料。");

  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error("氣象署回傳資料無法讀取；沒有發布新的天氣資料。");
  }

  const snapshot = createWeatherSnapshot(data);
  const destination = resolve(projectRoot, "public", "weather-observations.json");
  await writeFile(destination, JSON.stringify(snapshot), "utf8");
  console.log(`Published ${snapshot.records.Station.length} station observations at ${snapshot.generatedAt}.`);
  return snapshot;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  fetchAndWriteWeatherSnapshot().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
