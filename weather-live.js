import { fetchWeather, normalizeWeatherCity } from "./weather.js";
const cityPoints = {
  "臺北市":[25.04,121.56],"新北市":[25.01,121.46],"桃園市":[24.99,121.31],"臺中市":[24.15,120.67],"臺南市":[22.99,120.21],"高雄市":[22.63,120.30],
  "基隆市":[25.13,121.74],"新竹市":[24.81,120.97],"嘉義市":[23.48,120.45],"新竹縣":[24.84,121.01],"苗栗縣":[24.56,120.82],"彰化縣":[24.08,120.54],
  "南投縣":[23.91,120.68],"雲林縣":[23.71,120.54],"嘉義縣":[23.46,120.25],"屏東縣":[22.67,120.49],"宜蘭縣":[24.76,121.75],"花蓮縣":[23.98,121.61],
  "臺東縣":[22.76,121.15],"澎湖縣":[23.57,119.58],"金門縣":[24.43,118.32],"連江縣":[26.16,119.95],
};
export function parseLiveWeather(payload,city,now=new Date()) {
  const temp=payload?.current?.temperature_2m, time=payload?.current?.time;
  const observedAt=typeof time === "string" ? (/Z$|[+-]\d\d:\d\d$/.test(time) ? time : time+"+08:00") : "";
  const age=Number(now)-Date.parse(observedAt);
  if (!Number.isFinite(temp) || temp < -50 || temp > 60 || !Number.isFinite(age) || age > 30*60000 || age < -5*60000) throw new Error("備援天氣時間或氣溫無效，請稍後重試。");
  return {city,currentTemp:Math.round(temp),stationName:"Open-Meteo",observedAt,source:"open-meteo",estimated:true};
}
export async function fetchCurrentWeather(city,{fetchImpl=fetch,cwaFetch=fetchWeather,now=new Date()}={}) {
  const normalized=normalizeWeatherCity(city), point=cityPoints[normalized];
  if (!point) throw new Error("請選擇有效的臺灣縣市。");
  try { return await cwaFetch(normalized); } catch (primaryError) {
    const url=new URL("https://api.open-meteo.com/v1/forecast");
    url.search=new URLSearchParams({latitude:point[0],longitude:point[1],current:"temperature_2m",timezone:"Asia/Taipei",forecast_days:"1"}).toString();
    try {
      const response=await fetchImpl(url,{signal:AbortSignal.timeout(12000),cache:"no-store"});
      if (!response.ok) throw new Error("備援服務暫時無法連線");
      return {...parseLiveWeather(await response.json(),normalized,now),primaryError:primaryError.message};
    } catch { throw new Error("氣象署資料暫不可用，備援查詢也未成功。請重新查詢或手動輸入氣溫。"); }
  }
}
