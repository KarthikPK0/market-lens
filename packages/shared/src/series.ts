import type { Timeframe } from "./timeframe.ts";

export type SeriesId = string;

/** The only series kind implemented by the initial engine. */
export type SeriesKind = "candles";

/** Host-supplied series configuration. `id` is generated when omitted. */
export interface SeriesOptions {
  readonly id?: SeriesId;
  readonly symbol: string;
  readonly timeframe: Timeframe;
  readonly kind?: SeriesKind;
  readonly title?: string;
}

/** A resolved series identity owned by one chart instance. */
export interface SeriesDescriptor {
  readonly id: SeriesId;
  readonly symbol: string;
  readonly timeframe: Timeframe;
  readonly kind: SeriesKind;
  readonly title?: string;
}
