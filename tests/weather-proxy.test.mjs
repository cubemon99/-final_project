import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { startWeatherProxy } from "../weather-proxy.mjs";

test("local proxy allows only listed county queries and never returns its server credential", async () => {
  const originalKey = process.env.CWA_API_KEY;
  delete process.env.CWA_API_KEY;
  const server = startWeatherProxy({ port: 0 });
  await once(server, "listening");
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}/api/weather`;

  try {
    const unknownCity = await fetch(`${baseUrl}?city=London`, {
      headers: { Origin: "http://localhost:5501", Connection: "close" },
    });
    assert.equal(unknownCity.status, 400);
    assert.equal(unknownCity.headers.get("access-control-allow-origin"), "http://localhost:5501");

    const extraQuery = await fetch(`${baseUrl}?city=%E8%87%BA%E5%8C%97%E5%B8%82&Authorization=not-a-key`, {
      headers: { Origin: "http://127.0.0.1:5501", Connection: "close" },
    });
    assert.equal(extraQuery.status, 400);

    const missingKey = await fetch(`${baseUrl}?city=%E8%87%BA%E5%8C%97%E5%B8%82`, {
      headers: { Origin: "http://127.0.0.1:5501", Connection: "close" },
    });
    assert.equal(missingKey.status, 503);
    const message = await missingKey.text();
    assert.match(message, /MISSING_KEY/u);
    assert.doesNotMatch(message, /not-a-key/u);
  } finally {
    await new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections();
    });
    if (originalKey === undefined) delete process.env.CWA_API_KEY;
    else process.env.CWA_API_KEY = originalKey;
  }
});
