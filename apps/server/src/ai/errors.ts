/**
 * Typed HTTP errors for AI, vision, crops, valuation and negotiation services.
 *
 * La implementación vive en `@solva/ai` para que server, cloud y tests compartan la
 * misma clase (importante para `instanceof` al cruzar módulos).
 */
export { AiHttpError, isAiHttpError, type AiHttpStatus } from '@solva/ai'
