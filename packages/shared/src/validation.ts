/** Shared, provider-independent validation result shapes. */

export type ValidationSeverity = "error" | "warning";

export interface ValidationIssue {
  /** Stable machine-readable code, for example "ohlc-high-below-open". */
  readonly code: string;
  readonly message: string;
  readonly severity: ValidationSeverity;
  /** Optional field name within the validated object. */
  readonly field?: string;
}

export interface ValidationResult {
  readonly valid: boolean;
  readonly issues: readonly ValidationIssue[];
}

export function createValidationResult(
  issues: readonly ValidationIssue[],
): ValidationResult {
  return {
    valid: !issues.some((issue) => issue.severity === "error"),
    issues,
  };
}
