/**
 * Live AI pipeline check (`pnpm --filter @solva/server ai:live -- <fotos...>`).
 *
 * Reads the repo-root `.env`, runs real room photos through Gemini vision + Sharp crops,
 * then prices each detected object with real web comparables (Tavily/SerpApi). Prints a
 * compact report so we can tune prompts/queries without the panel.
 *
 * Never prints API keys. Photos can be JPEG/PNG/WebP files on disk.
 */
import { readFile } from 'node:fs/promises'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { config as loadEnv } from 'dotenv'

loadEnv({ path: resolve(dirname(fileURLToPath(import.meta.url)), '../../../.env') })

const { parseEnv, getEffectiveLlmApiKey, getEffectiveSearchApiKey } = await import('../src/env.js')
const { createVisionService, createValuationService } = await import('../src/ai/index.js')
const { ServerStore } = await import('../src/store.js')

const config = parseEnv(process.env)
const hasLlm = Boolean(getEffectiveLlmApiKey(config))
const hasSearch = Boolean(getEffectiveSearchApiKey(config))

console.log(
  `[ai:live] LLM=${config.LLM_PROVIDER}/${config.LLM_MODEL} key=${hasLlm ? 'ok' : 'MISSING'} · ` +
    `search=${config.SEARCH_PROVIDER} key=${hasSearch ? 'ok' : 'MISSING'} · site=${config.ML_SITE_ID}`,
)

if (!hasLlm || !hasSearch) {
  console.error('[ai:live] Faltan LLM_API_KEY y/o SEARCH_API_KEY en el .env de la raíz.')
  process.exitCode = 1
} else {
  const files = process.argv.slice(2)
  if (files.length === 0) {
    console.error('[ai:live] Pasá al menos una foto: pnpm --filter @solva/server ai:live -- foto1.jpg')
    process.exitCode = 1
  } else {
    const cropsDir = await mkdtemp(join(tmpdir(), 'solva-ai-live-'))
    const effectiveConfig = { ...config, CROPS_DIR: cropsDir }
    const store = new ServerStore()
    const vision = createVisionService({ store, config: effectiveConfig })
    const valuation = createValuationService({ store, config: effectiveConfig })

    try {
      for (const file of files) {
        const buffer = await readFile(file)
        let scan: Awaited<ReturnType<typeof vision.scanRoom>>
        try {
          scan = await vision.scanRoom({
            imageBase64: buffer.toString('base64'),
            roomName: basename(file),
          })
        } catch (err) {
          const message = err instanceof Error ? err.message : 'error desconocido'
          console.log(`\n[ai:live] ${basename(file)} → scan falló: ${message}`)
          continue
        }

        console.log(`\n[ai:live] ${basename(file)} → ${scan.items.length} objetos`)
        for (const item of scan.items) {
          console.log(
            `  • ${item.name} | bbox=${item.bbox.x.toFixed(2)},${item.bbox.y.toFixed(2)} ` +
              `${item.bbox.w.toFixed(2)}x${item.bbox.h.toFixed(2)} | ${item.imageUrl}`,
          )
          if (item.description) console.log(`    ${item.description}`)
        }
        if (scan.warnings.length > 0) {
          console.log(`  warnings: ${scan.warnings.join(' · ')}`)
        }

        for (const item of scan.items.slice(0, 2)) {
          try {
            const evaluation = await valuation.evaluateItem(item, { size: 'medium' })
            const comps = evaluation.comps
              .slice(0, 3)
              .map((c) => `${c.price.toLocaleString('es-AR')} ${c.currency}`)
              .join(' / ')
            console.log(
              `  $ ${item.name}: sugerido=${evaluation.suggestedPrice.toLocaleString('es-AR')} ` +
                `rango=${evaluation.priceRange.low.toLocaleString('es-AR')}-${evaluation.priceRange.high.toLocaleString('es-AR')} ` +
                `comps=${evaluation.comparableCount}${comps ? ` (${comps})` : ''}`,
            )
            console.log(
              `    neto ML=${evaluation.net.netPerUnit.toLocaleString('es-AR')} ` +
                `${evaluation.currency} · mano a mano=${(evaluation.directNet?.netPerUnit ?? 0).toLocaleString('es-AR')} · ` +
                `canal=${evaluation.recommendedChannel ?? 'n/a'} · source=${evaluation.source}`,
            )
            if (evaluation.comparableCount < 3) {
              console.log('    ⚠ menos de 3 comparables reales')
            }
          } catch (err) {
            const message = err instanceof Error ? err.message : 'error desconocido'
            console.log(`  $ ${item.name}: tasación falló → ${message}`)
          }
        }
      }
    } finally {
      store.close()
    }
  }
}
