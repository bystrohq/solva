import { ExternalLink, Package, RefreshCw } from 'lucide-react'
import type { CountrySite, Currency, RoomItem } from '@solva/shared'
import { Button, Card, Chip, EmptyState, SectionTitle, cx } from '../../components/ui'
import { STATUS_LABEL } from '../../lib/constants'
import { money } from '../../lib/format'
import { mlPermalink } from './helpers'

export interface ItemsSectionProps {
  items: RoomItem[]
  mlConnected: boolean
  currency: Currency
  site: CountrySite
  refreshing: boolean
  onRefresh: () => void
}

export function ItemsSection({
  items,
  mlConnected,
  currency,
  site,
  refreshing,
  onRefresh,
}: ItemsSectionProps) {
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center gap-2 px-4 pb-2 pt-3.5">
        <SectionTitle icon={Package} title="Tus publicaciones" hint={`${items.length}`} />
        <Button
          size="sm"
          variant="ghost"
          className="ml-auto"
          onClick={onRefresh}
          disabled={refreshing}
          aria-label="Actualizar publicaciones"
        >
          <RefreshCw className={cx('size-4', refreshing && 'animate-spin')} />
        </Button>
      </div>
      {items.length === 0 ? (
        <EmptyState
          icon={Package}
          title={mlConnected ? 'Todavía no trajimos publicaciones' : 'Conectá Mercado Libre'}
          body={
            mlConnected
              ? 'Tocá Sincronizar para leer tus publicaciones activas y pausadas.'
              : 'Cuando conectes tu cuenta, acá van a aparecer tus publicaciones reales.'
          }
        />
      ) : (
        <ul className="divide-y divide-line/60">
          {items.map((item) => (
            <ItemRow key={item.id} item={item} currency={currency} site={site} />
          ))}
        </ul>
      )}
    </Card>
  )
}

export function ItemRow({
  item,
  currency,
  site,
}: {
  item: RoomItem
  currency: Currency
  site: CountrySite
}) {
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      {item.imageUrl ? (
        <img
          src={item.imageUrl}
          alt=""
          className="size-11 shrink-0 rounded-xl object-cover"
          loading="lazy"
        />
      ) : (
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-paper-2 text-faint">
          <Package className="size-4" />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate text-[14px] font-semibold">{item.name}</p>
        <p className="mt-0.5 truncate text-[13px] text-muted">
          {item.price !== undefined ? money(item.price, currency) : 'Sin precio'} ·{' '}
          {STATUS_LABEL[item.status]}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {item.mlItemId ? (
          <a
            href={item.mlPermalink ?? mlPermalink(item.mlItemId, site)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-8 items-center gap-1 rounded-full bg-paper-2 px-2.5 text-[13px] font-semibold text-ink transition-colors hover:bg-raise"
          >
            Ver en ML
            <ExternalLink className="size-3.5" />
          </a>
        ) : (
          <Chip tone="neutral">{STATUS_LABEL[item.status]}</Chip>
        )}
      </div>
    </li>
  )
}
