import type { Candle, HistoryResponse, Timeframe } from "@market-lens/shared";
import { alignToBucket, timeframeToMilliseconds } from "@market-lens/shared";

const API_URL = "https://api.twelvedata.com/time_series";
const MAX_CANDLES = 300;

interface ProviderValue {
  readonly datetime?: unknown;
  readonly open?: unknown;
  readonly high?: unknown;
  readonly low?: unknown;
  readonly close?: unknown;
  readonly volume?: unknown;
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseUtcTimestamp(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/.exec(value);
  if (match === null) return null;
  const [, year, month, day, hour, minute, second] = match;
  const stamp = Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second));
  return Number.isFinite(stamp) ? stamp : null;
}

function finite(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export class HistoryError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Retrieves and validates real Twelve Data OHLC history. */
export async function getHistory(timeframe: Timeframe, apiKey: string | undefined): Promise<HistoryResponse> {
  if (!apiKey?.trim()) throw new HistoryError(503, "provider_not_configured", "Historical data is unavailable because the server provider key is not configured.");

  const url = new URL(API_URL);
  url.search = new URLSearchParams({ symbol: "BTC/USD", interval: timeframe, outputsize: String(MAX_CANDLES), timezone: "UTC" }).toString();
  let response: Response;
  try {
    response = await fetch(url, { headers: { Authorization: `apikey ${apiKey.trim()}` }, signal: AbortSignal.timeout(12_000) });
  } catch {
    throw new HistoryError(502, "provider_unavailable", "Could not reach the historical market data provider.");
  }

  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok || !record(payload) || payload["status"] === "error") {
    throw new HistoryError(502, "provider_error", "The historical market data provider did not return candles. Check provider access and try again.");
  }
  const values = payload["values"];
  if (!Array.isArray(values)) throw new HistoryError(502, "invalid_provider_response", "The provider response did not contain a candle series.");

  const candles: Candle[] = [];
  for (const raw of values as ProviderValue[]) {
    const timestamp = parseUtcTimestamp(raw.datetime);
    const open = finite(raw.open); const high = finite(raw.high); const low = finite(raw.low); const close = finite(raw.close);
    if (timestamp === null || open === null || high === null || low === null || close === null) continue;
    const volume = finite(raw.volume);
    if (alignToBucket(timestamp, timeframe) !== timestamp) continue;
    candles.push({ symbol: "BTC/USD", timeframe, timestamp, open, high, low, close, volume: volume !== null && volume >= 0 ? volume : null, isFinal: timestamp + timeframeToMilliseconds(timeframe) <= Date.now() });
  }

  candles.sort((a, b) => a.timestamp - b.timestamp);
  const seen = new Set<number>();
  for (const candle of candles) {
    if (seen.has(candle.timestamp) || candle.high < candle.low || candle.open < candle.low || candle.open > candle.high || candle.close < candle.low || candle.close > candle.high || (candle.volume !== null && candle.volume < 0)) {
      throw new HistoryError(502, "invalid_provider_data", "Provider candles failed OHLC or timestamp validation.");
    }
    seen.add(candle.timestamp);
  }
  return { symbol: "BTC/USD", timeframe, candles, streamId: "history", throughSequence: 0, integrity: null };
}
