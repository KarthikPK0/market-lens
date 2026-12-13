import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { createMarketLensServer } from "./app.ts";
import { LiveMarketPipeline } from "./live-pipeline.ts";

const FRONTEND_ORIGIN = "https://market-lens-1-9246.onrender.com";

async function withServer<T>(
  callback: (baseUrl: string) => Promise<T>,
  livePipeline?: LiveMarketPipeline,
): Promise<T> {
  const previousOrigin = process.env["FRONTEND_ORIGIN"];
  process.env["FRONTEND_ORIGIN"] = FRONTEND_ORIGIN;
  const server = createMarketLensServer(livePipeline);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address() as AddressInfo;
  try {
    return await callback(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
    if (previousOrigin === undefined) delete process.env["FRONTEND_ORIGIN"];
    else process.env["FRONTEND_ORIGIN"] = previousOrigin;
  }
}

test("approved frontend origin receives exact CORS headers", async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/health`, { headers: { Origin: FRONTEND_ORIGIN } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("access-control-allow-origin"), FRONTEND_ORIGIN);
    assert.equal(response.headers.get("vary"), "Origin");
    assert.equal(response.headers.get("access-control-allow-credentials"), null);
  });
});

test("unapproved origin receives no permissive CORS headers", async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/health`, { headers: { Origin: "https://attacker.example" } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("access-control-allow-origin"), null);
    assert.equal(response.headers.get("access-control-allow-credentials"), null);
  });
});

test("requests without Origin continue to work without CORS headers", async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/health`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("access-control-allow-origin"), null);
    assert.equal(response.headers.get("vary"), null);
    assert.equal((await response.json() as { status: string }).status, "ok");
  });
});

test("approved OPTIONS preflight allows GET, OPTIONS and requested Content-Type", async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/history`, {
      method: "OPTIONS",
      headers: {
        Origin: FRONTEND_ORIGIN,
        "Access-Control-Request-Method": "GET",
        "Access-Control-Request-Headers": "content-type",
      },
    });
    assert.equal(response.status, 204);
    assert.equal(response.headers.get("access-control-allow-origin"), FRONTEND_ORIGIN);
    assert.equal(response.headers.get("access-control-allow-methods"), "GET, OPTIONS");
    assert.equal(response.headers.get("access-control-allow-headers"), "Content-Type");
    assert.equal(response.headers.get("access-control-allow-credentials"), null);
  });
});

test("history errors retain CORS headers for the approved frontend", async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/history?symbol=ETH%2FUSD&timeframe=1min`, { headers: { Origin: FRONTEND_ORIGIN } });
    assert.equal(response.status, 400);
    assert.equal(response.headers.get("access-control-allow-origin"), FRONTEND_ORIGIN);
    assert.equal((await response.json() as { error: string }).error, "unsupported_symbol");
  });
});

test("SSE response keeps CORS headers and streams its initial snapshot", async () => {
  const pipeline = new LiveMarketPipeline({ apiKey: "unused-test-key", createSocket: () => { throw new Error("socket must not start in this test"); } });
  await withServer(async (baseUrl) => {
    const controller = new AbortController();
    const response = await fetch(`${baseUrl}/api/stream?timeframe=1min`, {
      headers: { Origin: FRONTEND_ORIGIN, Accept: "text/event-stream" },
      signal: controller.signal,
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "text/event-stream; charset=utf-8");
    assert.equal(response.headers.get("access-control-allow-origin"), FRONTEND_ORIGIN);
    assert.equal(response.headers.get("vary"), "Origin");
    assert.equal(response.headers.get("access-control-allow-credentials"), null);
    const reader = response.body?.getReader();
    assert.ok(reader);
    const firstChunk = await reader.read();
    const frame = new TextDecoder().decode(firstChunk.value);
    assert.match(frame, /event: snapshot\ndata: /);
    assert.equal(JSON.parse(frame.split("data: ")[1]?.trim() ?? "{}").type, "snapshot");
    await reader.cancel();
    controller.abort();
  }, pipeline);
});

test("preflight rejects unapproved origins and unsupported request headers", async () => {
  await withServer(async (baseUrl) => {
    const deniedOrigin = await fetch(`${baseUrl}/api/health`, {
      method: "OPTIONS",
      headers: { Origin: "https://attacker.example", "Access-Control-Request-Method": "GET" },
    });
    assert.equal(deniedOrigin.status, 403);
    assert.equal(deniedOrigin.headers.get("access-control-allow-origin"), null);

    const deniedHeader = await fetch(`${baseUrl}/api/health`, {
      method: "OPTIONS",
      headers: { Origin: FRONTEND_ORIGIN, "Access-Control-Request-Method": "GET", "Access-Control-Request-Headers": "authorization" },
    });
    assert.equal(deniedHeader.status, 400);
    assert.equal(deniedHeader.headers.get("access-control-allow-headers"), null);
  });
});
