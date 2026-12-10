/**
 * Typed HTTP error for Mercado Libre integration failures.
 * Maps cleanly onto the server's uniform `{ error: { code, message, details } }` envelope.
 */

export type MlHttpStatus = 400 | 401 | 403 | 404 | 409 | 422 | 429 | 500 | 502

export interface MlHttpErrorOptions {
  details?: unknown
  retryAfterSec?: number
  cause?: unknown
}

export class MlHttpError extends Error {
  readonly status: MlHttpStatus
  readonly code: string
  readonly details?: unknown
  readonly retryAfterSec?: number

  constructor(
    status: MlHttpStatus,
    code: string,
    message: string,
    options?: MlHttpErrorOptions,
  ) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined)
    this.name = 'MlHttpError'
    this.status = status
    this.code = code
    if (options?.details !== undefined) {
      this.details = options.details
    }
    if (options?.retryAfterSec !== undefined) {
      this.retryAfterSec = options.retryAfterSec
    }
  }
}

export function isMlHttpError(error: unknown): error is MlHttpError {
  return error instanceof MlHttpError
}
