import test from "node:test";
import assert from "node:assert/strict";
import { createWeatherSnapshot } from "../scripts/fetch-cwa-observations.mjs";

test("snapshot publishes supported counties and strips unrelated CWA envelope fields", () => {
  const taipeiStation = {
    StationName: "臺北",
    StationId: "466920",
    ObsTime: { DateTime: "2026-12-16T18:50:00+08:00" },
    GeoInfo: { CountyName: "臺北市" },
    WeatherElement: { AirTemperature: "21.1" },
  };
  const unsupportedStation = {
    ...taipeiStation,
    StationId: "other",
    GeoInfo: { CountyName: "外島測試縣" },
  };
  const snapshot = createWeatherSnapshot({
    success: "true",
    request: { Authorization: "should not be copied" },
    records: { Station: [taipeiStation, unsupportedStation] },
  }, new Date("2026-12-16T18:51:00+08:00"));

  assert.equal(snapshot.success, "true");
  assert.equal(snapshot.generatedAt, "2026-12-16T10:51:00.000Z");
  assert.deepEqual(snapshot.records.Station, [taipeiStation]);
  assert.equal(JSON.stringify(snapshot).includes("should not be copied"), false);
});

test("snapshot creation rejects unsuccessful or malformed CWA responses", () => {
  assert.throws(() => createWeatherSnapshot({ success: "false" }), /沒有發布新的天氣資料/u);
  assert.throws(() => createWeatherSnapshot({ success: "true", records: {} }), /格式不完整/u);
});
