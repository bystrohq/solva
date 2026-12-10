/**
 * Estado de demo del panel. El contenido vive en `packages/shared` para que el
 * panel y el servidor usen el mismo snapshot (una sola fuente de verdad).
 */
export { createDemoSnapshot as createSeedState } from '@vendetodo/shared'
