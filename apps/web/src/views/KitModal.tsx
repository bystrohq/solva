import { detectAllContactLeaks, getFeeTable, roundPrice, type RoomItem } from '@solva/shared'
import { Check, Copy, Download, MessageCircle, Package, ShieldCheck, Store, Users } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Button, CropImage, Modal, Segmented } from '../components/ui'
import { money } from '../lib/format'
import { downloadCrop } from '../lib/media'
import { comparisonFor, useStore } from '../lib/store'

type Network = 'facebook' | 'whatsapp'

const NETWORKS: { value: Network; label: string; icon: typeof Users }[] = [
  { value: 'facebook', label: 'Facebook Marketplace', icon: Users },
  { value: 'whatsapp', label: 'WhatsApp', icon: MessageCircle },
]

interface Listing {
  title: string
  description: string
}

interface Kit {
  listings: Record<Network, Listing>
  /** Campos escritos por la persona que quedaron afuera por traer datos de contacto. */
  omitted: string[]
}

function buildKit(item: RoomItem): Kit {
  const omitted: string[] = []
  const clean = (text: string | undefined, field: string): string => {
    const value = text?.trim() ?? ''
    if (!value) return ''
    if (detectAllContactLeaks(value).length === 0) return value
    omitted.push(field)
    return ''
  }

  let name = clean(item.name, 'el nombre') || 'Artículo en venta'
  let brand = clean(item.brand, 'la marca')
  let notes = clean(item.notes, 'las notas')

  const compose = (): Record<Network, Listing> => {
    const full = brand && !name.toLowerCase().includes(brand.toLowerCase())
      ? `${name} ${brand}`
      : name
    const state = item.condition === 'new' ? 'Nuevo, sin uso.' : 'Usado.'
    return {
      facebook: {
        title: full,
        description: [
          `Vendo ${full}.`,
          '',
          `Estado: ${state}`,
          ...(notes ? [notes] : []),
          '',
          'Se puede ver antes de comprar.',
          'Coordinamos entrega y forma de pago por mensaje.',
        ].join('\n'),
      },
      whatsapp: {
        title: full,
        description: [state, ...(notes ? [notes] : []), '¿Te interesa? Respondeme por acá.'].join(
          '\n',
        ),
      },
    }
  }

  let listings = compose()
  // Dos campos inocentes pueden formar un teléfono al quedar juntos.
  const combined = Object.values(listings)
    .map((listing) => `${listing.title}\n${listing.description}`)
    .some((text) => detectAllContactLeaks(text).length > 0)
  if (combined) {
    omitted.push('algunos datos del objeto')
    name = 'Artículo en venta'
    brand = ''
    notes = ''
    listings = compose()
  }
  return { listings, omitted }
}

export default function KitModal() {
  const { state } = useStore()
  const item = state.snapshot.items.find((candidate) => candidate.id === state.kitItemId)
  return item ? <KitSheet key={item.id} item={item} /> : null
}

function KitSheet({ item }: { item: RoomItem }) {
  const { state, commands } = useStore()
  const [network, setNetwork] = useState<Network>('facebook')
  const [copied, setCopied] = useState<string | null>(null)
  const kit = useMemo(() => buildKit(item), [item])
  const comparison = comparisonFor(state, item)
  const { price, currency, direct, ml, winner } = comparison
  const listing = kit.listings[network]
  const priceText = price > 0 ? money(price, currency) : ''

  const everything =
    network === 'facebook'
      ? [listing.title, priceText && `Precio: ${priceText}`, '', listing.description]
          .filter((line, index) => index !== 1 || line)
          .join('\n')
      : [`*${listing.title}*${priceText ? ` a ${priceText}` : ''}`, listing.description].join('\n')

  // Precio que habría que pedir en ML para que quede lo mismo que mano a mano.
  const table = getFeeTable(state.snapshot.ml.siteId)
  const rate = table.ml.commissionRate + table.ml.installmentsRate + table.ml.taxRate
  const fixed = ml.totalFees - price * rate
  const mlPrice =
    price > 0 ? roundPrice((direct.pocket + fixed + ml.extra) / (1 - rate), currency) : 0

  const canPublish =
    winner === 'ml' &&
    price > 0 &&
    item.status !== 'published' &&
    item.status !== 'publishing' &&
    item.status !== 'sold'

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(null), 1800)
    return () => clearTimeout(timer)
  }, [copied])

  const copy = (text: string, key: string, label: string) => {
    void commands.copy(text, label).then(() => setCopied(key))
  }

  const download = () => {
    const onPhoto = state.photoItemIds.includes(item.id)
    if (!state.photo || !item.bbox || !onPhoto) return
    const box = item.bbox
    const slug = item.name
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .toLowerCase()
    downloadCrop(state.photo, box, `${slug || 'objeto'}.jpg`)
      .catch(() => false)
      .then((ok) =>
        commands.toast(ok ? 'ok' : 'bad', ok ? 'Recorte descargado.' : 'No pude recortar la foto.'),
      )
  }

  return (
    <Modal
      open
      onClose={commands.closeKit}
      title="Tu aviso, listo para pegar"
      subtitle="Sin comisión ni envío."
      width="max-w-[660px]"
      footer={
        <>
          {canPublish ? (
            <Button
              variant="ghost"
              className="mr-auto"
              onClick={() => {
                commands.closeKit()
                void commands.publish(item.id)
              }}
            >
              <Store className="size-4" /> Publicar en Mercado Libre
            </Button>
          ) : null}
          <Button
            variant="secondary"
            onClick={download}
            disabled={!state.photo || !item.bbox || !state.photoItemIds.includes(item.id)}
          >
            <Download className="size-4" /> Descargar recorte
          </Button>
          <Button variant="primary" onClick={() => copy(everything, 'all', 'Aviso completo')}>
            {copied === 'all' ? <Check className="size-4" /> : <Copy className="size-4" />}
            {copied === 'all' ? 'Copiado' : 'Copiar todo'}
          </Button>
        </>
      }
    >
      <Segmented value={network} options={NETWORKS} onChange={setNetwork} size="md" />

      <div className="mt-3 grid gap-3 min-[560px]:grid-cols-[190px_1fr]">
        <div>
          <div className="overflow-hidden rounded-2xl bg-paper-2">
            {state.photo && item.bbox && state.photoItemIds.includes(item.id) ? (
              <CropImage
                photo={state.photo}
                bbox={item.bbox}
                mode="square"
                alt={`Recorte de ${item.name}`}
                className="w-full"
              />
            ) : (
              <div className="grid aspect-square w-full place-items-center text-faint">
                <Package className="size-9" strokeWidth={1.5} />
              </div>
            )}
          </div>
          {!state.photo ? (
            <p className="mt-1.5 text-[13px] leading-snug text-muted">
              Subí una foto para tener el recorte.
            </p>
          ) : null}

          <div className="mt-3">
            <Row
              label="Precio"
              copied={copied === 'price'}
              onCopy={price > 0 ? () => copy(priceText, 'price', 'Precio') : undefined}
            />
            <p className="display num mt-0.5 text-[30px] leading-none">
              {priceText || 'Sin precio'}
            </p>
            <p className="mt-1.5 text-[13px] leading-snug text-muted">
              {price > 0
                ? `Igualarlo en ML: ${money(mlPrice, currency)}`
                : 'Ponele un precio antes de publicar.'}
            </p>
          </div>
        </div>

        <div className="min-w-0 space-y-2">
          <div className="rounded-2xl bg-paper p-3">
            <Row
              label="Título"
              copied={copied === 'title'}
              onCopy={() => copy(listing.title, 'title', 'Título')}
            />
            <p className="display mt-1 text-[19px] leading-snug">{listing.title}</p>
          </div>

          <div className="rounded-2xl bg-paper p-3">
            <Row
              label={network === 'facebook' ? 'Descripción' : 'Mensaje corto'}
              copied={copied === 'description'}
              onCopy={() => copy(listing.description, 'description', 'Texto')}
            />
            <p className="mt-1 whitespace-pre-wrap break-words text-[14px] leading-relaxed">
              {listing.description}
            </p>
          </div>

          <p className="flex items-start gap-1.5 text-[13px] leading-snug text-muted">
            <ShieldCheck className="mt-px size-4 shrink-0 text-good" />
            {kit.omitted.length > 0
              ? `Dejamos afuera ${kit.omitted.join(
                  ' y ',
                )}: parecen incluir contacto.`
              : 'Sin teléfonos, correos ni enlaces.'}
          </p>
        </div>
      </div>
    </Modal>
  )
}

function Row({ label, copied, onCopy }: { label: string; copied: boolean; onCopy?: () => void }) {
  return (
    <div className="flex items-center gap-2">
      <span className="label">{label}</span>
      {onCopy ? (
        <button
          type="button"
          onClick={onCopy}
          aria-label={`Copiar ${label.toLowerCase()}`}
          className="ml-auto inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[13px] font-semibold text-muted transition-colors hover:bg-paper-2 hover:text-ink"
        >
          {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
          {copied ? 'Copiado' : 'Copiar'}
        </button>
      ) : null}
    </div>
  )
}
