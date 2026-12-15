/** Exit codes from the proposal (§3.6). They are part of the contract agents rely on. */
export const EXIT = {
  ok: 0,
  internal: 1,
  usage: 2,
  notFound: 3,
  auth: 4,
  rateLimited: 5,
  rejected: 6,
  /** Transient: network, timeout, a 5xx from Linear, or a local lock held by another lin. */
  network: 7,
  /** Some writes landed and some did not (multi-team batch, relations after an issue write). */
  partial: 8,
} as const;

export type ExitCode = (typeof EXIT)[keyof typeof EXIT];

export class LinError extends Error {
  /**
   * Overrides the default (exit 5 and 7 are retryable). A write that failed in flight sets it to false:
   * Linear may have applied it, so repeating it blindly could apply it twice.
   */
  retry?: boolean;

  constructor(
    readonly code: string,
    readonly exit: ExitCode,
    message: string,
    readonly hint?: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }

  get retryable(): boolean {
    return this.retry ?? (this.exit === EXIT.rateLimited || this.exit === EXIT.network);
  }

  toJSON() {
    return {
      error: {
        code: this.code,
        exit: this.exit,
        message: this.message,
        hint: this.hint,
        retryable: this.retryable,
        ...this.extra,
      },
    };
  }
}

export const usage = (message: string, hint?: string) => new LinError("usage", EXIT.usage, message, hint);
