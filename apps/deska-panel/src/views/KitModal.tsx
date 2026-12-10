import { Copy, Download, MessageCircle, ShieldCheck, Users } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Button, Chip, CropImage, Modal } from '../components/ui'
import { money } from '../lib/format'
import { downloadCrop } from '../lib/media'
import { priceOf } from '../lib/model'
import { useStore } from '../lib/store'

export default function KitModal() {
  const { state, commands } = useStore()
  const item = state.snapshot.items.find((candidate) => candidate.id === state.kitItemId) ?? null
  const [copied, setCopied] = useState<string | null>(null)

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(null), 1800)
    return () => clearTimeout(timer)
  }, [copied])

  const kit = useMemo(() => {
    if (!item) return null
    const currency = state.snapshot.evaluation?.currency ?? 'ARS'
    const price = priceOf(item, state.evaluations) || item.price || 0
    const condition = item.condition === 'new' ? 'nuevo' : 'usado, en muy buen estado'
    const title = `${item.name}${item.brand ? ` · ${item.brand}` : ''}`
    const lines = [
      `${item.name}${item.brand ? ` (${item.brand})` : ''}.`,
      item.notes ? `${item.notes}` : '',
      `Estado: ${condition}.`,
      `Precio: ${money(price, currency)}. Se puede ver y retirar en Palermo.`,
      'Respondo por acá. Acepto transferencia.',
    ].filter(Boolean)
    const description = lines.join('\n')
    const whatsapp = `${title}\n\n${description}\n\n¿Te interesa?`
    return { title, description, whatsapp, price, currency }
  }, [item, state.evaluations, state.snapshot.evaluation?.currency])

  if (!item || !kit) return null

  const copy = (text: string, key: string) => {
    void commands.copy(text, key).then(() => setCopied(key))
  }

  return (
    <Modal
      open
      onClose={commands.closeKit}
      title="Kit para vender mano a mano"
      subtitle="Copiá, pegá en Facebook Marketplace o WhatsApp y listo. Sin comisión ni envío."
      width="max-w-[620px]"
      footer={
        <>
          <Button
            variant="secondary"
            onClick={() => {
              if (!state.photo || !item.bbox) {
                void commands.copy(`${kit.title}\n\n${kit.description}`, 'Kit')
                return
              }
              void downloadCrop(
                state.photo,
                item.bbox,
                `${item.name.replace(/[^\w]+/g, '-').toLowerCase()}.jpg`,
              ).then((ok) =>
                commands.toast(ok ? 'ok' : 'bad', ok ? 'Recorte descargado.' : 'No pude recortar la foto.'),
              )
            }}
          >
            <Download className="size-3.5" /> Descargar recorte
          </Button>
          <Button variant="primary" onClick={() => copy(kit.whatsapp, 'Kit completo')}>
            <Copy className="size-3.5" /> {copied === 'Kit completo' ? 'Copiado' : 'Copiar todo'}
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-[150px_1fr]">
        <div>
          <div className="overflow-hidden rounded-[12px] border border-line bg-paper-2">
            {state.photo ? (
              <CropImage photo={state.photo} bbox={item.bbox} mode="square" className="w-full" />
            ) : (
              <div className="grid aspect-square w-full place-items-center text-[10px] text-muted">
                Sin foto
              </div>
            )}
          </div>
          <p className="mt-1 text-[9.5px] leading-snug text-faint">
            Recorte real de tu foto. No es una imagen generada.
          </p>
          <div className="mt-2 flex flex-col gap-1">
            <Chip tone="good" icon={Users}>
              Facebook Marketplace
            </Chip>
            <Chip tone="good" icon={MessageCircle}>
              WhatsApp
            </Chip>
            <Chip tone="neutral" icon={ShieldCheck}>
              0% comisión
            </Chip>
          </div>
        </div>

        <div className="space-y-2">
          <div className="rounded-[11px] border border-line bg-card p-2.5">
            <div className="flex items-center gap-2">
              <span className="label">Título</span>
              <button
                type="button"
                onClick={() => copy(kit.title, 'Título')}
                className="ml-auto text-[10px] font-semibold text-muted underline decoration-dotted hover:text-ink"
              >
                {copied === 'Título' ? 'Copiado' : 'Copiar'}
              </button>
            </div>
            <p className="mt-1 text-[12px] font-semibold leading-snug">{kit.title}</p>
          </div>

          <div className="rounded-[11px] border border-line bg-card p-2.5">
            <div className="flex items-center gap-2">
              <span className="label">Precio</span>
              <button
                type="button"
                onClick={() => copy(String(kit.price), 'Precio')}
                className="ml-auto text-[10px] font-semibold text-muted underline decoration-dotted hover:text-ink"
              >
                {copied === 'Precio' ? 'Copiado' : 'Copiar'}
              </button>
            </div>
            <p className="display num mt-0.5 text-[24px] leading-none">{money(kit.price, kit.currency)}</p>
            <p className="mt-1 text-[9.5px] text-muted">
              Precio de venta directa. En ML sería más caro para cubrir comisiones.
            </p>
          </div>

          <div className="rounded-[11px] border border-line bg-card p-2.5">
            <div className="flex items-center gap-2">
              <span className="label">Descripción</span>
              <button
                type="button"
                onClick={() => copy(kit.description, 'Descripción')}
                className="ml-auto text-[10px] font-semibold text-muted underline decoration-dotted hover:text-ink"
              >
                {copied === 'Descripción' ? 'Copiado' : 'Copiar'}
              </button>
            </div>
            <pre className="mt-1 whitespace-pre-wrap font-sans text-[11px] leading-snug text-ink">
              {kit.description}
            </pre>
          </div>
        </div>
      </div>
    </Modal>
  )
}
