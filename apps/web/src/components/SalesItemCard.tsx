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
import type { PanelCommands, Stage } from '../lib/model'
import { ZoomableThumb } from './PhotoViewer'
import { Button, Dot, IconButton, cx } from './ui'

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
  listingUrl,
  canOpenLinks,
  publishing,
  delisting,
  isNew,
  commands,
}: SalesRow & {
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
    <li
      className={cx(
        'flex items-center gap-3 rounded-2xl px-2 py-2 transition-colors duration-150 hover:bg-paper/70',
        isNew && 'rise',
      )}
    >
      <ZoomableThumb item={item} size="md" />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <button
            type="button"
            title="Ver en el Cuarto"
            onClick={() => {
              commands.selectItem(item.id)
              commands.setTab('room')
            }}
            className="min-w-0 truncate text-left text-[15px] font-semibold hover:underline"
          >
            {item.name}
          </button>
          <span className="display num ml-auto shrink-0 text-[16px]">
            {price > 0 ? money(price, currency) : 'Sin precio'}
          </span>
        </div>

        <div className="mt-0.5 flex h-8 items-center gap-2">
          {confirmingSale ? (
            <>
              <span className="pop mr-auto truncate text-[14px] font-semibold">¿Se vendió?</span>
              <Button
                size="sm"
                variant="primary"
                autoFocus
                disabled={busy}
                className="h-8!"
                onClick={() => {
                  setConfirmingSale(false)
                  void commands.markSold(item.id)
                }}
              >
                Sí, se vendió
              </Button>
              <Button size="sm" variant="ghost" className="h-8!" onClick={() => setConfirmingSale(false)}>
                Cancelar
              </Button>
            </>
          ) : (
            <>
              {openQuestion && !finished ? (
                <button
                  type="button"
                  title={`“${openQuestion.text}”`}
                  aria-label={`Responder: ${openQuestion.text}`}
                  onClick={() => {
                    commands.selectItem(item.id)
                    commands.setTab('inbox')
                  }}
                  className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full bg-bad-soft px-2 text-[13px] font-semibold text-bad transition-transform duration-150 active:scale-95"
                >
                  <MessageSquare className="size-3.5" /> Responder
                </button>
              ) : (
                <span className={cx('inline-flex shrink-0 items-center gap-1.5 text-[13px] font-medium', meta.tone)}>
                  <Dot className={meta.dot} />
                  {meta.label}
                </span>
              )}

              {price > 0 && !finished ? (
                <span
                  title={comparison.headline}
                  className="num hidden min-w-0 truncate text-[13px] text-muted min-[560px]:inline"
                >
                  {comparison.winner === 'ml' ? 'ML' : 'Mano a mano'}{' '}
                  <strong className="font-semibold text-ink">
                    {money(
                      comparison.winner === 'ml' ? comparison.ml.pocket : comparison.direct.pocket,
                      currency,
                    )}
                  </strong>
                </span>
              ) : null}

              <span className="ml-auto flex shrink-0 items-center gap-0.5">
                {publishLabel ? (
                  <Button
                    size="sm"
                    variant="primary"
                    className="h-8!"
                    disabled={busy || price <= 0}
                    title={price <= 0 ? 'Poné un precio en el Cuarto primero' : undefined}
                    onClick={() => void commands.publish(item.id)}
                  >
                    {stage === 'pausado' ? <Play className="size-3.5" /> : <Store className="size-3.5" />}
                    {publishing ? 'Publicando…' : publishLabel}
                  </Button>
                ) : null}
                {!finished && canMarkSold ? (
                  <IconButton
                    label="Marcar vendido"
                    disabled={busy}
                    className="size-8!"
                    onClick={() => setConfirmingSale(true)}
                  >
                    <CircleDollarSign className="size-4" />
                  </IconButton>
                ) : null}
                {!finished ? (
                  <IconButton label="Kit FB/WA" className="size-8!" onClick={() => commands.openKit(item.id)}>
                    <Share2 className="size-4" />
                  </IconButton>
                ) : null}
                {group === 'live' ? (
                  <IconButton
                    label={delisting ? 'Pausando…' : 'Pausar'}
                    disabled={busy}
                    className="size-8!"
                    onClick={() => void commands.delist(item.id, 'pause')}
                  >
                    <Pause className="size-4" />
                  </IconButton>
                ) : null}
                {listingUrl ? (
                  canOpenLinks ? (
                    <a
                      href={listingUrl}
                      target="_blank"
                      rel="noreferrer"
                      aria-label="Ver en ML"
                      title="Ver en ML"
                      className="grid size-8 place-items-center rounded-full text-muted transition-colors hover:bg-paper-2 hover:text-ink"
                    >
                      <ArrowUpRight className="size-4" />
                    </a>
                  ) : (
                    <IconButton
                      label="Copiar link de ML"
                      className="size-8!"
                      onClick={() => void commands.copy(listingUrl, 'Link')}
                    >
                      <Copy className="size-4" />
                    </IconButton>
                  )
                ) : null}
              </span>
            </>
          )}
        </div>
      </div>
    </li>
  )
})
