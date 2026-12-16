import test from "node:test";
import assert from "node:assert/strict";
import { fetchWeather, normalizeWeatherCity, parseCwaObservations } from "../weather.js";

const NOW = new Date("2026-12-16T18:45:00+08:00");

function station({
  id = "466920",
  name = "臺北",
  city = "臺北市",
  observedAt = "2026-12-16T18:40:00+08:00",
  temperature = "20.6",
} = {}) {
  return {
    StationName: name,
    StationId: id,
    ObsTime: { DateTime: observedAt },
    GeoInfo: { CountyName: city },
    WeatherElement: { AirTemperature: temperature },
  };
}

function responseWith(...stations) {
  return { success: "true", records: { Station: stations } };
}

test("recognizes 台北市 alias and parses the latest official observation shape", () => {
  const payload = responseWith(
    station({ id: "older", name: "板橋", city: "新北市", temperature: "30.0" }),
    station({ id: "older-taipei", name: "大安森林", observedAt: "2026-12-16T18:30:00+08:00", temperature: "22.4" }),
    station({ id: "latest", name: "臺北", temperature: "20.6" }),
  );

  assert.equal(normalizeWeatherCity("台北市"), "臺北市");
  assert.deepEqual(parseCwaObservations(payload, "台北市", { now: NOW }), {
    city: "臺北市",
    currentTemp: 21,
    stationName: "臺北",
    observedAt: "2026-12-16T18:40:00+08:00",
  });
});

test("uses a configured representative station when its observation is fresh and valid", () => {
  const payload = responseWith(
    station({ id: "newest", name: "大安森林", observedAt: "2026-12-16T18:44:00+08:00", temperature: "23.0" }),
    station({ id: "466920", name: "臺北", observedAt: "2026-12-16T18:30:00+08:00", temperature: "19.4" }),
  );

  assert.equal(parseCwaObservations(payload, "臺北市", {
    now: NOW,
    representativeStation: "466920",
  }).stationName, "臺北");
});

test("prefers the configured Taipei station for the default city", () => {
  const payload = responseWith(
    station({ id: "466930", name: "陽明山", observedAt: "2026-12-16T18:44:00+08:00" }),
    station({ id: "466920", name: "臺北", observedAt: "2026-12-16T18:40:00+08:00" }),
  );
  assert.equal(parseCwaObservations(payload, "臺北市", { now: NOW }).stationName, "臺北");
});

test("rejects missing values and CWA special temperature codes", () => {
  for (const temperature of ["", "X", "-99", "-99.0", "-999"]) {
    assert.throws(
      () => parseCwaObservations(responseWith(station({ temperature })), "臺北市", { now: NOW }),
      /缺值或儀器故障/u,
    );
  }
});

test("rejects observations older than the 30 minute publication window", () => {
  const payload = responseWith(station({ observedAt: "2026-12-16T18:14:00+08:00" }));
  assert.throws(() => parseCwaObservations(payload, "臺北市", { now: NOW }), /超過 30 分鐘/u);
});

test("fetchWeather calls only the local proxy and returns the selected reading", async () => {
  let requestedUrl;
  const result = await fetchWeather("台北市", {
    now: NOW,
    endpoint: "http://127.0.0.1:8787/api/weather",
    fetchImpl: async (url) => {
      requestedUrl = new URL(url);
      return { ok: true, json: async () => responseWith(station({ temperature: "18.2" })) };
    },
  });

  assert.equal(requestedUrl.origin, "http://127.0.0.1:8787");
  assert.equal(requestedUrl.searchParams.get("city"), "臺北市");
  assert.equal(requestedUrl.searchParams.has("Authorization"), false);
  assert.equal(result.currentTemp, 18);
});

test("GitHub Pages reads the published snapshot from the repository subpath", async () => {
  const originalWindow = globalThis.window;
  globalThis.window = {
    location: {
      hostname: "cubemon99.github.io",
      href: "https://cubemon99.github.io/-final_project/index.html",
    },
  };
  let requestedUrl;
  let requestOptions;

  try {
    const result = await fetchWeather("台北市", {
      now: NOW,
      fetchImpl: async (url, options) => {
        requestedUrl = new URL(url);
        requestOptions = options;
        return { ok: true, json: async () => responseWith(station({ temperature: "21.1" })) };
      },
    });
    assert.equal(requestedUrl.origin, "https://cubemon99.github.io");
    assert.equal(requestedUrl.pathname, "/-final_project/weather-observations.json");
    assert.equal(requestedUrl.searchParams.get("city"), "臺北市");
    assert.equal(requestedUrl.searchParams.has("Authorization"), false);
    assert.equal(requestOptions.cache, "no-store");
    assert.equal(result.currentTemp, 21);
  } finally {
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
  }
});

test("reports missing local proxy authorization without exposing a credential", async () => {
  await assert.rejects(fetchWeather("臺北市", {
    fetchImpl: async () => ({
      ok: false,
      status: 503,
      json: async () => ({ error: { code: "MISSING_KEY", message: "safe" } }),
    }),
  }), /CWA_API_KEY/u);
});
