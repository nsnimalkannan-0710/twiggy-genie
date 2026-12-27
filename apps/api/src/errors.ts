import type { PolicyViolationCode, StructuredPolicyError } from '@twiggy/shared';

export class PolicyError extends Error {
  public readonly code: PolicyViolationCode;
  public readonly statusCode: number;
  public readonly details?: Record<string, unknown>;

  constructor(
    code: PolicyViolationCode,
    message: string,
    statusCode = 400,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'PolicyError';
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }

  toJSON(): StructuredPolicyError {
    return {
      code: this.code,
      message: this.message,
      ...(this.details ? { details: this.details } : {}),
    };
  }
}

export function asPolicyError(err: unknown): PolicyError | null {
  return err instanceof PolicyError ? err : null;
}
