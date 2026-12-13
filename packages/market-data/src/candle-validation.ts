import type {
  Candle,
  ValidationIssue,
  ValidationResult,
} from "@market-lens/shared";
import {
  alignToBucket,
  createValidationResult,
  isTimeframe,
  timeframeToMilliseconds,
} from "@market-lens/shared";

function error(code: string, message: string, field?: string): ValidationIssue {
  return field === undefined
    ? { code, message, severity: "error" }
    : { code, message, severity: "error", field };
}

export interface CandleValidationOptions {
  /**
   * Current host time in UTC Unix milliseconds. When supplied, a candle marked
   * final is rejected if its bucket close boundary has not passed yet.
   */
  readonly now?: number;
}

/**
 * Validates the canonical candle contract and OHLC invariants.
 *
 * This function deliberately does not deduplicate events or infer missing
 * candles. Repeated prices are valid market data, not duplicates.
 */
export function validateCandle(
  candle: Candle,
  options: CandleValidationOptions = {},
): ValidationResult {
  if (options.now !== undefined && !Number.isFinite(options.now)) {
    throw new RangeError("now must be a finite UTC Unix millisecond value");
  }

  const issues: ValidationIssue[] = [];

  if (typeof candle.symbol !== "string" || candle.symbol.trim() === "") {
    issues.push(error("symbol-invalid", "symbol must be a non-empty string", "symbol"));
  }

  const timeframeValid = isTimeframe(candle.timeframe);
  if (!timeframeValid) {
    issues.push(
      error("timeframe-invalid", "timeframe is not a supported value", "timeframe"),
    );
  }

  if (
    !Number.isFinite(candle.timestamp) ||
    !Number.isInteger(candle.timestamp) ||
    candle.timestamp < 0
  ) {
    issues.push(
      error(
        "timestamp-invalid",
        "timestamp must be a non-negative integer UTC Unix millisecond value",
        "timestamp",
      ),
    );
  } else if (timeframeValid) {
    const aligned = alignToBucket(candle.timestamp, candle.timeframe);
    if (aligned !== candle.timestamp) {
      issues.push(
        error(
          "timestamp-not-bucket-aligned",
          `timestamp is not aligned to the start of a ${candle.timeframe} bucket`,
          "timestamp",
        ),
      );
    }
  }

  const prices = [
    ["open", candle.open],
    ["high", candle.high],
    ["low", candle.low],
    ["close", candle.close],
  ] as const;

  let pricesFinite = true;
  for (const [field, value] of prices) {
    if (!Number.isFinite(value)) {
      pricesFinite = false;
      issues.push(error(`${field}-invalid`, `${field} must be a finite number`, field));
    }
  }

  if (pricesFinite) {
    if (candle.high < candle.low) {
      issues.push(
        error("ohlc-high-below-low", "high must be greater than or equal to low", "high"),
      );
    }
    if (candle.high < candle.open || candle.open < candle.low) {
      issues.push(
        error(
          "ohlc-open-outside-range",
          "open must lie within the low-high range",
          "open",
        ),
      );
    }
    if (candle.high < candle.close || candle.close < candle.low) {
      issues.push(
        error(
          "ohlc-close-outside-range",
          "close must lie within the low-high range",
          "close",
        ),
      );
    }
  }

  if (
    candle.volume !== null &&
    (!Number.isFinite(candle.volume) || candle.volume < 0)
  ) {
    issues.push(
      error(
        "volume-invalid",
        "volume must be null or a finite non-negative number",
        "volume",
      ),
    );
  }

  if (typeof candle.isFinal !== "boolean") {
    issues.push(
      error("finality-invalid", "isFinal must be a boolean", "isFinal"),
    );
  } else if (
    candle.isFinal &&
    options.now !== undefined &&
    timeframeValid &&
    Number.isFinite(candle.timestamp) &&
    candle.timestamp + timeframeToMilliseconds(candle.timeframe) > options.now
  ) {
    issues.push(
      error(
        "finality-premature",
        "a candle cannot be final before its bucket close boundary has passed",
        "isFinal",
      ),
    );
  }

  return createValidationResult(issues);
}

export interface CandleListValidation {
  readonly valid: boolean;
  readonly issues: readonly ValidationIssue[];
  readonly invalidIndexes: readonly number[];
}

export interface ExpectedSeriesIdentity {
  readonly symbol: string;
  readonly timeframe: Candle["timeframe"];
}

/**
 * Validates each candle and, when supplied, the series identity each candle
 * claims to belong to.
 */
export function validateCandleList(
  candles: readonly Candle[],
  expected?: ExpectedSeriesIdentity,
  options: CandleValidationOptions = {},
): CandleListValidation {
  const issues: ValidationIssue[] = [];
  const invalidIndexes: number[] = [];

  candles.forEach((candle, index) => {
    const result = validateCandle(candle, options);
    const indexIssues: ValidationIssue[] = result.issues.map((issue) => {
      const field = issue.field === undefined
        ? `candles[${index}]`
        : `candles[${index}].${issue.field}`;
      return { ...issue, field };
    });

    if (expected !== undefined) {
      if (candle.symbol !== expected.symbol) {
        indexIssues.push(
          error(
            "symbol-mismatch",
            `candle symbol does not match series symbol "${expected.symbol}"`,
            `candles[${index}].symbol`,
          ),
        );
      }
      if (candle.timeframe !== expected.timeframe) {
        indexIssues.push(
          error(
            "timeframe-mismatch",
            `candle timeframe does not match series timeframe "${expected.timeframe}"`,
            `candles[${index}].timeframe`,
          ),
        );
      }
    }

    if (indexIssues.length > 0) {
      invalidIndexes.push(index);
      issues.push(...indexIssues);
    }
  });

  return {
    valid: invalidIndexes.length === 0,
    issues,
    invalidIndexes,
  };
}

/** Exposes timeframe interval lookup for callers that already validated a timeframe. */
export function candleIntervalMs(candle: Candle): number {
  return timeframeToMilliseconds(candle.timeframe);
}
