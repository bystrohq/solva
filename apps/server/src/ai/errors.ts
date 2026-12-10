/**
 * Typed HTTP errors for AI, vision, crops, valuation and negotiation services.
 */
export type AiHttpStatus = 400 | 404 | 409 | 413 | 422 | 500 | 502

export class AiHttpError extends Error {
  readonly status: AiHttpStatus
  readonly code: string
  readonly details?: unknown

  constructor(status: AiHttpStatus, code: string, message: string, details?: unknown) {
    super(message)
    this.name = 'AiHttpError'
    this.status = status
    this.code = code
    if (details !== undefined) {
      this.details = details
    }
  }
}

export function isAiHttpError(err: unknown): err is AiHttpError {
  return err instanceof AiHttpError
}
