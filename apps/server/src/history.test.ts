import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { getHistory } from "./history.ts";

test("history adapter requests UTC BTC/USD bars and sorts canonical candles", async () => {
  const fetchMock = mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    assert.equal(url.pathname, "/time_series");
    assert.equal(url.searchParams.get("symbol"), "BTC/USD");
    assert.equal(url.searchParams.get("interval"), "1min");
    assert.equal(url.searchParams.get("timezone"), "UTC");
    assert.equal(new Headers(init?.headers).get("authorization"), "apikey test-secret");
    return new Response(JSON.stringify({ values: [
      { datetime: "2024-01-01 00:01:00", open: "101", high: "103", low: "100", close: "102" },
      { datetime: "2024-01-01 00:00:00", open: "99", high: "102", low: "98", close: "101" },
    ] }), { status: 200 });
  });
  try {
    const result = await getHistory("1min", "test-secret");
    assert.equal(result.candles.length, 2);
    assert.equal(result.candles[0]?.timestamp, Date.UTC(2024, 0, 1));
    assert.equal(result.candles[0]?.volume, null);
    assert.equal(result.candles[1]?.close, 102);
  } finally {
    fetchMock.mock.restore();
  }
});

test("history adapter rejects malformed OHLC and missing credentials", async () => {
  await assert.rejects(getHistory("1min", undefined), { code: "provider_not_configured" });
  const fetchMock = mock.method(globalThis, "fetch", async () => new Response(JSON.stringify({ values: [
    { datetime: "2024-01-01 00:00:00", open: 99, high: 90, low: 98, close: 99 },
  ] }), { status: 200 }));
  try {
    await assert.rejects(getHistory("1min", "test-secret"), { code: "invalid_provider_data" });
  } finally {
    fetchMock.mock.restore();
  }
});
