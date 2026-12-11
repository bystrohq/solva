import type { Context } from 'hono'

export type ErrorStatus = 400 | 401 | 403 | 404 | 409 | 413 | 422 | 429 | 500 | 501 | 502 | 503

export class CloudHttpError extends Error {
  readonly status: ErrorStatus
  readonly code: string
  readonly details?: unknown

  constructor(status: ErrorStatus, code: string, message: string, details?: unknown) {
    super(message)
    this.name = 'CloudHttpError'
    this.status = status
    this.code = code
    if (details !== undefined) this.details = details
  }
}

export function apiError(
  c: Context,
  status: ErrorStatus,
  code: string,
  message: string,
  details?: unknown,
) {
  return c.json(
    { error: { code, message, ...(details === undefined ? {} : { details }) } },
    status,
  )
}

export function isCloudHttpError(error: unknown): error is CloudHttpError {
  return error instanceof CloudHttpError
}
