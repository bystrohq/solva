/**
 * Solva — Contrato compartido v1 (congelado).
 *
 * Todo lo que el panel y el servidor necesitan para entenderse vive acá.
 * `pnpm --filter @solva/shared build` genera `dist/` (ESM + .d.ts).
 */
export * from './schemas.js'
export * from './fees.js'
export * from './events.js'
export * from './deska-actions.js'
export * from './demo.js'
export * from './cloud.js'
export * from './anti-ban.js'
export * from './pii.js'

/** Versión del contrato expuesta en `/health` y en el handshake SSE. */
export const CONTRACT_VERSION = '1.0.0'

export const API_PREFIX = '/api' as const
export const DEFAULT_PORT = 3456 as const
export const DEFAULT_SITE = 'MLA' as const
