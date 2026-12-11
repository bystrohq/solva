import { Check, ShieldAlert, Wand2 } from 'lucide-react'
import type { BuyerQuestion, Currency, NegotiationPolicy, RoomItem } from '@vendetodo/shared'
import type { Comparison } from '../lib/compare'
import { STAGE_META } from '../lib/constants'
import { money, relativeTime } from '../lib/format'
import type { Stage } from '../lib/model'
import { BLOCK_LABEL, QUESTION_STATUS, type CounterOffer } from './InboxShared'
import { ZoomableThumb } from './PhotoViewer'
import { Button, Chip, Dot, cx } from './ui'

export interface InboxItemContext {
  item: RoomItem
  price: number
  comparison: Comparison
  stage: Stage
}

export function InboxConversation({
  question,
  context,
  policy,
  offers,
  currency,
  editorText,
  suggesting,
  onUseText,
  onSuggest,
  onOpenItem,
  now,
}: {
  question: BuyerQuestion
  context: InboxItemContext | null
  policy: NegotiationPolicy | null
  offers: CounterOffer[]
  currency: Currency
  editorText: string
  suggesting: boolean
  onUseText: (text: string) => void
  onSuggest: () => void
  onOpenItem: (itemId: string) => void
  now: number
}) {
  const status = QUESTION_STATUS[question.status]
  const open = question.status !== 'answered' && question.status !== 'expired'
  const floor = policy?.floorPrice ?? 0
  const floorAbovePrice = context !== null && context.price > 0 && floor > context.price
  const draftLoaded = question.draft !== undefined && question.draft === editorText

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2.5 px-3 pb-1 pt-3">
        <ZoomableThumb item={context?.item} />
        <div className="min-w-0 flex-1">
          {context ? (
            <button
              type="button"
              onClick={() => onOpenItem(context.item.id)}
              title="Ver en el Cuarto"
              className="display block max-w-full truncate text-left text-[15px] leading-tight hover:underline"
            >
              {context.item.name}
            </button>
          ) : (
            <span className="display block text-[15px] leading-tight">Objeto quitado</span>
          )}
          <span className="block truncate text-[11px] text-muted">
            {question.asker ?? 'Comprador'} · {relativeTime(question.receivedAt, now)}
          </span>
        </div>
        <Chip tone={status.tone}>{status.label}</Chip>
      </div>

      <div className="scroll-y min-h-0 flex-1 space-y-2 px-3 py-1.5">
        {context ? (
          <dl className="grid grid-cols-4 gap-1.5">
            <ContextCell label="Precio">
              {context.price > 0 ? money(context.price, currency) : 'Sin precio'}
            </ContextCell>
            <ContextCell label="Neto ML" highlight={context.comparison.winner === 'ml'}>
              {context.price > 0 ? money(context.comparison.ml.pocket, currency) : '—'}
            </ContextCell>
            <ContextCell label="Mano a mano" highlight={context.comparison.winner === 'direct'}>
              {context.price > 0 ? money(context.comparison.direct.pocket, currency) : '—'}
            </ContextCell>
            <ContextCell label="Etapa">
              <span className="inline-flex items-center gap-1">
                <Dot className={STAGE_META[context.stage].dot} />
                {STAGE_META[context.stage].short}
              </span>
            </ContextCell>
          </dl>
        ) : null}

        <div className="mr-10 w-fit max-w-full rounded-[18px] rounded-tl-[6px] bg-paper-2 px-3.5 py-2.5 text-[13px] leading-snug">
          {question.text}
        </div>

        {question.status === 'answered' && question.answer ? (
          <div className="rise ml-auto w-fit max-w-[88%] rounded-[18px] rounded-tr-[6px] bg-good-soft px-3.5 py-2.5">
            <p className="text-[12.5px] leading-snug">{question.answer}</p>
            <p className="mt-1 flex items-center justify-end gap-1 text-[10.5px] font-semibold text-good">
              <Check className="size-3" strokeWidth={3} />
              Respondida
              {question.answeredAt ? ` ${relativeTime(question.answeredAt, now)}` : ''}
            </p>
          </div>
        ) : null}

        {question.status === 'blocked' ? (
          <p className="pop flex items-start gap-1.5 rounded-xl bg-bad-soft px-3 py-2 text-[12px] leading-snug text-bad">
            <ShieldAlert className="mt-px size-3.5 shrink-0" />
            <span>
              No se envió
              {question.blockReasons.length > 0
                ? `: incluía ${question.blockReasons.map((reason) => BLOCK_LABEL[reason]).join(', ')}`
                : ''}
              . Corregí el texto y probá de nuevo.
            </span>
          </p>
        ) : null}

        {open ? (
          <div className="rounded-xl bg-accent-soft px-3 py-2">
            <div className="flex items-center gap-2">
              <span className="text-[12px] font-semibold">Borrador sugerido</span>
              <Button
                size="sm"
                variant="quiet"
                className="ml-auto bg-card!"
                disabled={suggesting}
                onClick={onSuggest}
              >
                <Wand2 className="size-3" />
                {suggesting ? 'Pensando…' : question.draft ? 'Otra versión' : 'Sugerir respuesta'}
              </Button>
            </div>
            {question.draft ? (
              <>
                <p className="mt-1.5 text-[12.5px] leading-snug">{question.draft}</p>
                {draftLoaded ? (
                  <p className="mt-1.5 text-[11px] text-muted">Ya está en el editor.</p>
                ) : (
                  <button
                    type="button"
                    onClick={() => onUseText(question.draft ?? '')}
                    className="mt-1.5 text-[12px] font-semibold underline decoration-2 underline-offset-2"
                  >
                    Usar este borrador
                  </button>
                )}
              </>
            ) : (
              <p className="mt-1 text-[12px] leading-snug text-muted">
                Pedí una sugerencia o escribí abajo.
              </p>
            )}
          </div>
        ) : null}

        {open && offers.length > 0 ? (
          <div>
            <div className="flex items-baseline gap-2">
              <span className="text-[12px] font-semibold">Contraofertas</span>
              <span className="num ml-auto text-[11px] text-muted">
                {floor > 0 ? `Tu piso: ${money(floor, currency)}` : 'Sin piso definido'}
              </span>
            </div>
            <div className="mt-1.5 grid grid-cols-3 gap-1.5">
              {offers.map((offer) => (
                <button
                  key={offer.id}
                  type="button"
                  onClick={() => onUseText(offer.text)}
                  title="Escribe la contraoferta en el editor, sin enviarla"
                  className={cx(
                    'rounded-2xl px-3 py-2 text-left transition-[background-color,transform] duration-150 active:scale-[0.97]',
                    offer.belowFloor
                      ? 'bg-bad-soft'
                      : 'bg-paper-2 hover:bg-[color-mix(in_srgb,var(--vt-paper-2)_82%,var(--vt-ink))]',
                  )}
                >
                  <span className="block text-[11px] font-medium text-muted">{offer.label}</span>
                  <span className="display num block text-[14px] leading-tight">
                    {money(offer.price, currency)}
                  </span>
                  {offer.belowFloor ? (
                    <span className="block text-[10.5px] font-semibold text-bad">Bajo tu piso</span>
                  ) : null}
                </button>
              ))}
            </div>
            {floorAbovePrice ? (
              <p className="mt-1.5 text-[11px] leading-snug text-bad">
                Tu piso es más alto que el precio. Revisalo antes de ofrecer descuento.
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  )
}

function ContextCell({
  label,
  highlight,
  children,
}: {
  label: string
  highlight?: boolean
  children: React.ReactNode
}) {
  return (
    <div className={cx('min-w-0 rounded-lg px-2.5 py-1.5', highlight ? 'bg-accent-soft' : 'bg-paper')}>
      <dt className="truncate text-[10.5px] font-medium text-muted">{label}</dt>
      <dd className="num m-0 truncate text-[12.5px] font-semibold">{children}</dd>
    </div>
  )
}
