/**
 * Typed HTTP errors shared by every AI surface (server local and cloud).
 *
 * Exported from `@solva/ai` so `instanceof` keeps working when a module from the
 * package throws and the app catches it (or vice versa).
 */
export type AiHttpStatus = 400 | 404 | 409 | 413 | 422 | 500 | 502 | 503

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
