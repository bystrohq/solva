import { Loader2, Plug, RefreshCw, Unplug } from 'lucide-react'
import type { CloudHealthResponse, CloudMe, MlConnectionStatus } from '@solva/shared'
import { Button, Card, Chip, cx } from '../../components/ui'
import { relativeTime } from '../../lib/format'
import { tokenHealthLabel } from './helpers'
import type { AccountBusy } from './useAccountState'

export interface MlConnectionCardProps {
  me: CloudMe | null
  ml: MlConnectionStatus | null
  health: CloudHealthResponse | null
  busy: AccountBusy
  onConnect: () => void
  onSync: () => void
  onDisconnect: () => void
}

export function MlConnectionCard({
  me,
  ml,
  health,
  busy,
  onConnect,
  onSync,
  onDisconnect,
}: MlConnectionCardProps) {
  const isMember = me?.tenant.role === 'member'
  const canManageConnection = me !== null && !isMember && me.tenant.role === 'owner'
  const ownerRestricted = me !== null && (isMember || me.tenant.role !== 'owner')

  return (
    <Card className="space-y-3 p-4">
      <div className="flex items-start gap-3">
        <span
          className={cx(
            'grid size-10 shrink-0 place-items-center rounded-full',
            ml?.connected ? 'bg-good-soft text-good' : 'bg-paper-2 text-muted',
          )}
        >
          <Plug className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold">Mercado Libre</p>
          <p className="text-[13px] leading-snug text-muted">
            {ml?.connected
              ? `${ml.nickname ?? 'Cuenta conectada'} · ${ml.siteId} · ${tokenHealthLabel(ml.tokenHealth)}`
              : 'Conectá tu cuenta para traer tus publicaciones y preguntas reales.'}
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <Chip tone={ml?.connected ? 'good' : 'neutral'}>
              {ml?.connected ? 'Conectada' : 'Sin conectar'}
            </Chip>
            {ml?.lastSyncAt ? (
              <Chip tone="neutral">Sincronizada {relativeTime(ml.lastSyncAt)}</Chip>
            ) : null}
            {health ? <Chip tone="neutral">Servidor activo</Chip> : null}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button
          variant="primary"
          onClick={onConnect}
          disabled={!canManageConnection || busy === 'connect' || busy === 'disconnect'}
        >
          {busy === 'connect' ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Plug className="size-4" />
          )}
          {ml?.connected ? 'Reconectar' : 'Conectar Mercado Libre'}
        </Button>
        {ml?.connected ? (
          <Button onClick={onSync} disabled={busy === 'sync' || busy === 'disconnect'}>
            {busy === 'sync' ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <RefreshCw className="size-4" />
            )}
            Sincronizar
          </Button>
        ) : null}
        {ml?.connected ? (
          <Button
            variant="ghost"
            onClick={onDisconnect}
            disabled={!canManageConnection || busy === 'disconnect' || busy === 'connect'}
          >
            {busy === 'disconnect' ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Unplug className="size-4" />
            )}
            Desconectar
          </Button>
        ) : null}
      </div>

      {ownerRestricted ? (
        <p className="rounded-xl bg-paper-2 px-3 py-2 text-[13px] leading-snug text-muted">
          Tenés acceso como miembro de este espacio. Solo la persona titular puede conectar o
          desconectar la cuenta de Mercado Libre.
        </p>
      ) : null}
    </Card>
  )
}
