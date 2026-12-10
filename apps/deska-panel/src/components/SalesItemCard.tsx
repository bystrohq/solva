import {
  ArrowUpRight,
  CircleDollarSign,
  Copy,
  MessageSquare,
  Pause,
  Play,
  Share2,
  Store,
} from 'lucide-react'
import { memo, useState } from 'react'
import type { BuyerQuestion, RoomItem } from '@vendetodo/shared'
import type { Comparison } from '../lib/compare'
import { STAGE_META } from '../lib/constants'
import { money } from '../lib/format'
import type { PanelCommands, PhotoState, Stage } from '../lib/model'
import { Button, Chip, Dot, ItemThumb, cx } from './ui'

export type SalesGroup = 'preparing' | 'live' | 'closed'

export interface SalesRow {
  item: RoomItem
  stage: Stage
  group: SalesGroup
  price: number
  comparison: Comparison
  openQuestion: BuyerQuestion | null
}

export const SalesItemCard = memo(function SalesItemCard({
  item,
  stage,
  group,
  price,
  comparison,
  openQuestion,
  photo,
  listingUrl,
  canOpenLinks,
  publishing,
  delisting,
  isNew,
  commands,
}: SalesRow & {
  photo: PhotoState | null
  listingUrl: string | undefined
  /** El panel cargado como carpeta no puede abrir pestañas: se copia el link. */
  canOpenLinks: boolean
  publishing: boolean
  delisting: boolean
  isNew: boolean
  commands: PanelCommands
}) {
  const [confirmingSale, setConfirmingSale] = useState(false)
  const meta = STAGE_META[stage]
  const currency = comparison.currency
  const sold = stage === 'vendido'
  const finished = sold || stage === 'despublicado'
  const canMarkSold =
    item.status === 'published' || item.status === 'publishing' || Boolean(item.mlItemId)
  const publishLabel =
    stage === 'pausado'
      ? 'Reactivar'
      : stage === 'error'
        ? 'Reintentar'
        : group === 'preparing'
          ? 'Publicar'
          : null
  const busy = publishing || delisting

  return (
    <li className={cx('flex gap-2.5 px-3 py-2.5', isNew && 'rise')}>
      <ItemThumb photo={photo} bbox={item.bbox} size="md" alt={item.name} />
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <button
              type="button"
              title="Ver en el Cuarto"
              onClick={() => {
                commands.selectItem(item.id)
                commands.setTab('room')
              }}
              className="block max-w-full truncate text-left text-[12.5px] font-semibold hover:underline"
            >
              {item.name}
            </button>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <span className={cx('inline-flex items-center gap-1 text-[10px] font-semibold', meta.tone)}>
                <Dot className={meta.dot} />
                {meta.label}
              </span>
              {!finished && price > 0 ? (
                <Chip tone="accent" title={comparison.headline}>
                  {comparison.winner === 'ml' ? 'Conviene ML' : 'Conviene mano a mano'}
                </Chip>
              ) : null}
            </div>
          </div>
          <div className="shrink-0 text-right">
            <div className="display num text-[17px] leading-none">
              {price > 0 ? money(price, currency) : 'Sin precio'}
            </div>
            {price > 0 ? (
              <div className="num mt-1 text-[10px] text-muted">
                Neto ML <strong className="font-semibold text-ink">{money(comparison.ml.pocket, currency)}</strong>
                <span className="mx-1 text-faint">·</span>
                En mano <strong className="font-semibold text-ink">{money(comparison.direct.pocket, currency)}</strong>
              </div>
            ) : null}
          </div>
        </div>

        {openQuestion && !finished ? (
          <button
            type="button"
            onClick={() => {
              commands.selectItem(item.id)
              commands.setTab('inbox')
            }}
            className="mt-1.5 flex w-full items-center gap-1.5 rounded-[8px] border border-bad/25 bg-bad-soft px-2 py-1 text-left text-[10.5px] text-bad"
          >
            <MessageSquare className="size-3 shrink-0" />
            <span className="min-w-0 flex-1 truncate">“{openQuestion.text}”</span>
            <span className="shrink-0 font-semibold">Responder</span>
          </button>
        ) : null}

        {!finished || listingUrl ? (
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            {confirmingSale ? (
              <>
                <span className="text-[11px] font-semibold">¿Confirmás la venta?</span>
                <Button
                  size="sm"
                  variant="primary"
                  autoFocus
                  disabled={busy}
                  onClick={() => {
                    setConfirmingSale(false)
                    void commands.markSold(item.id)
                  }}
                >
                  Sí, se vendió
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirmingSale(false)}>
                  Cancelar
                </Button>
              </>
            ) : (
              <>
                {publishLabel ? (
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={busy || price <= 0}
                    title={price <= 0 ? 'Poné un precio en el Cuarto primero' : undefined}
                    onClick={() => void commands.publish(item.id)}
                  >
                    {stage === 'pausado' ? <Play className="size-3" /> : <Store className="size-3" />}
                    {publishing ? 'Publicando…' : publishLabel}
                  </Button>
                ) : null}
                {!finished ? (
                  <>
                    <Button size="sm" variant="quiet" onClick={() => commands.openKit(item.id)}>
                      <Share2 className="size-3" /> Kit FB/WA
                    </Button>
                    {canMarkSold ? (
                      <Button
                        size="sm"
                        variant="quiet"
                        disabled={busy}
                        onClick={() => setConfirmingSale(true)}
                      >
                        <CircleDollarSign className="size-3" /> Marcar vendido
                      </Button>
                    ) : null}
                  </>
                ) : null}
                {group === 'live' ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => void commands.delist(item.id, 'pause')}
                  >
                    <Pause className="size-3" /> {delisting ? 'Un momento…' : 'Pausar'}
                  </Button>
                ) : null}
              </>
            )}
            {listingUrl ? (
              canOpenLinks ? (
                <a
                  href={listingUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="ml-auto inline-flex h-7 items-center gap-1 text-[11px] font-semibold underline decoration-accent decoration-2 underline-offset-4"
                >
                  Ver en ML <ArrowUpRight className="size-3" />
                </a>
              ) : (
                <Button
                  size="sm"
                  variant="ghost"
                  className="ml-auto"
                  onClick={() => void commands.copy(listingUrl, 'Link')}
                >
                  <Copy className="size-3" /> Copiar link de ML
                </Button>
              )
            ) : null}
          </div>
        ) : null}
      </div>
    </li>
  )
})
