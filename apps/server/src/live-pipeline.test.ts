import assert from "node:assert/strict";
import { test } from "node:test";
import type { ProviderSocket } from "./live-pipeline.ts";
import { LiveMarketPipeline } from "./live-pipeline.ts";

class FakeSocket implements ProviderSocket {
  readyState = 0;
  readonly sent: string[] = [];
  private readonly handlers = new Map<string, ((event?: { data: unknown }) => void)[]>();

  addEventListener(type: string, listener: (event?: { data: unknown }) => void): void {
    const listeners = this.handlers.get(type) ?? [];
    listeners.push(listener);
    this.handlers.set(type, listeners);
  }

  send(data: string): void { this.sent.push(data); }
  close(): void { this.readyState = 3; this.fire("close"); }
  open(): void { this.readyState = 1; this.fire("open"); }
  message(data: unknown): void { this.fire("message", { data }); }
  private fire(type: string, event?: { data: unknown }): void { for (const handler of this.handlers.get(type) ?? []) handler(event); }
}

function price(timestamp: number, value: number, symbol = "BTC/USD"): string {
  return JSON.stringify({ event: "price", symbol, timestamp, price: value, day_volume: 999 });
}

test("pipeline subscribes, validates ticks, and emits sequenced no-volume candle events", () => {
  const socket = new FakeSocket();
  const pipeline = new LiveMarketPipeline({ apiKey: "test-key", createSocket: () => socket, now: () => 1_700_000_100_000, fetchHistory: async () => { throw new Error("not used"); } });
  const events: { type: string; sequence?: number; revision?: number; timeframe?: string; candle?: { volume: number | null } }[] = [];
  pipeline.subscribe((event) => { if (event.type !== "snapshot") events.push(event); });
  pipeline.start();
  socket.open();
  assert.deepEqual(JSON.parse(socket.sent[0] ?? "{}"), { action: "subscribe", params: { symbols: "BTC/USD" } });
  socket.message(price(1_700_000_040, 42_000));
  socket.message(price(1_700_000_040, 42_000)); // Same timestamp and price remains a valid event.
  socket.message(price(1_700_000_030, 41_999)); // Older event is rejected by the aggregators.
  socket.message(price(1_700_000_041, Number.NaN));
  socket.message(price(1_700_000_041, 1, "ETH/USD"));
  const updates = events.filter((event) => event.type === "candle.update" && event.timeframe === "1min");
  assert.ok(updates.length >= 2);
  assert.ok((updates[0]?.sequence ?? 0) > 0);
  assert.equal(updates[0]?.candle?.volume, null);
  assert.ok((updates[1]?.revision ?? 0) > (updates[0]?.revision ?? 0));
  assert.equal(pipeline.snapshot("1min").candles[0]?.volume, null);
  pipeline.stop();
});

test("pipeline reconnects with capped backoff and resubscribes", async () => {
  const sockets: FakeSocket[] = [];
  const pipeline = new LiveMarketPipeline({
    apiKey: "test-key", createSocket: () => { const socket = new FakeSocket(); sockets.push(socket); return socket; },
    reconnectBaseMs: 1, maxReconnectMs: 2, fetchHistory: async () => { throw new Error("offline in reconnect test"); },
  });
  pipeline.start();
  sockets[0]?.open();
  sockets[0]?.close();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(sockets.length, 2);
  sockets[1]?.open();
  assert.deepEqual(JSON.parse(sockets[1]?.sent[0] ?? "{}"), { action: "subscribe", params: { symbols: "BTC/USD" } });
  pipeline.stop();
});
