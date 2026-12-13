import { createServer, type Server } from "node:http";
import { isTimeframe, TIMEFRAMES } from "@market-lens/shared";
import { getHistory, HistoryError } from "./history.ts";
import type { LiveMarketPipeline } from "./live-pipeline.ts";

export const SERVICE_NAME = "@market-lens/server";

function sendJson(
  response: import("node:http").ServerResponse,
  statusCode: number,
  payload: unknown,
): void {
  const body = JSON.stringify(payload);
  response.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "content-length": Buffer.byteLength(body),
  });
  response.end(body);
}

export function createMarketLensServer(livePipeline?: LiveMarketPipeline): Server {
  return createServer((request, response) => {
    const method = request.method ?? "GET";
    const url = new URL(request.url ?? "/", "http://localhost");

    if (method === "GET" && url.pathname === "/api/health") {
      sendJson(response, 200, {
        status: "ok",
        service: SERVICE_NAME,
        time: new Date().toISOString(),
      });
      return;
    }

    if (method === "GET" && url.pathname === "/api/metadata") {
      sendJson(response, 200, {
        service: SERVICE_NAME,
        symbolSupport: "provider-independent; demo instrument planned as BTC/USD",
        timeframes: TIMEFRAMES,
        providerStatus: livePipeline?.connectionState ?? "historical-on-request",
        note: "Historical candles are fetched on request; live candles are available on /api/stream.",
      });
      return;
    }

    if (method === "GET" && url.pathname === "/api/history") {
      const symbol = url.searchParams.get("symbol") ?? "BTC/USD";
      const timeframe = url.searchParams.get("timeframe") ?? "1min";
      if (symbol !== "BTC/USD") {
        sendJson(response, 400, { error: "unsupported_symbol", message: "Only BTC/USD history is currently supported." });
        return;
      }
      if (!isTimeframe(timeframe)) {
        sendJson(response, 400, { error: "invalid_timeframe", message: `timeframe must be one of: ${TIMEFRAMES.join(", ")}.` });
        return;
      }
      void getHistory(timeframe, process.env["TWELVE_DATA_API_KEY"]).then((history) => {
        if (!response.destroyed) sendJson(response, 200, history);
      }).catch((error: unknown) => {
        if (response.destroyed) return;
        if (error instanceof HistoryError) sendJson(response, error.status, { error: error.code, message: error.message });
        else sendJson(response, 502, { error: "history_failed", message: "Could not retrieve historical candles." });
      });
      return;
    }

    if (method === "GET" && url.pathname === "/api/stream") {
      const timeframe = url.searchParams.get("timeframe") ?? "1min";
      if (!isTimeframe(timeframe)) {
        sendJson(response, 400, { error: "invalid_timeframe", message: `timeframe must be one of: ${TIMEFRAMES.join(", ")}.` });
        return;
      }
      if (!livePipeline) {
        sendJson(response, 503, { error: "live_feed_unavailable", message: "Live streaming is unavailable because TWELVE_DATA_API_KEY is not configured." });
        return;
      }
      response.writeHead(200, {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache, no-transform",
        "connection": "keep-alive",
      });
      response.write(`event: snapshot\ndata: ${JSON.stringify(livePipeline.snapshot(timeframe))}\n\n`);
      const unsubscribe = livePipeline.subscribe((message) => {
        if (message.type !== "snapshot" && message.type !== "market.status" && !("timeframe" in message && message.timeframe === timeframe)) return;
        response.write(`event: ${message.type}\ndata: ${JSON.stringify(message)}\n\n`);
      });
      response.on("close", unsubscribe);
      return;
    }

    sendJson(response, 404, {
      error: "not_found",
      message: "This endpoint is not implemented.",
    });
  });
}
