/**
 * Límite de requests por IP para endpoints públicos que gastan dinero real
 * (LLM + búsqueda web). En Vercel cada instancia tiene su propia memoria, así
 * que esto frena abuso casual, no un ataque distribuido; para producción real
 * conviene un WAF/Upstash en el futuro.
 */
export interface RateLimiter {
  /** Registra un intento y dice si está permitido. */
  take(key: string): boolean
}

export interface RateLimiterOptions {
  windowMs: number
  max: number
  now?: () => number
}

export function createRateLimiter(options: RateLimiterOptions): RateLimiter {
  const now = options.now ?? (() => Date.now())
  const hits = new Map<string, number[]>()

  const prune = (key: string, cutoff: number): number[] => {
    const timestamps = hits.get(key) ?? []
    const fresh = timestamps.filter((at) => at > cutoff)
    if (fresh.length === 0) hits.delete(key)
    else hits.set(key, fresh)
    return fresh
  }

  return {
    take(key: string): boolean {
      const current = now()
      const cutoff = current - options.windowMs
      // Evita crecer sin límite si llegan muchas IPs distintas.
      if (hits.size > 5000) {
        for (const candidate of [...hits.keys()]) prune(candidate, cutoff)
      }
      const fresh = prune(key, cutoff)
      if (fresh.length >= options.max) return false
      fresh.push(current)
      hits.set(key, fresh)
      return true
    },
  }
}
