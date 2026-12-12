import { AlertCircle, CheckCircle2, Info } from 'lucide-react'
import { createElement, type ReactElement } from 'react'
import type { BuyerQuestion } from '@solva/shared'
import { cx } from '../../components/ui'
import { mlPermalink } from '../../lib/api'
import { CloudApiError } from '../../lib/cloud'
import { plural } from '../../lib/format'

export { mlPermalink, plural }

export type BannerTone = 'good' | 'bad' | 'info'

export interface BannerProps {
  tone: BannerTone
  title: string
  body?: string
  onClose?: () => void
}

export function Banner({ tone, title, body, onClose }: BannerProps): ReactElement {
  const Icon = tone === 'good' ? CheckCircle2 : tone === 'info' ? Info : AlertCircle
  const toneClass =
    tone === 'good'
      ? 'bg-good-soft text-good'
      : tone === 'info'
        ? 'bg-info-soft text-info'
        : 'bg-bad-soft text-bad'

  return createElement(
    'div',
    {
      role: tone === 'bad' ? 'alert' : 'status',
      className: cx(
        'flex items-start gap-2 rounded-2xl px-3.5 py-3 text-[14px] leading-snug',
        toneClass,
      ),
    },
    createElement(Icon, { className: 'mt-0.5 size-4 shrink-0' }),
    createElement(
      'div',
      { className: 'min-w-0 flex-1' },
      createElement('p', { className: 'font-semibold' }, title),
      body ? createElement('p', { className: 'mt-0.5 opacity-90' }, body) : null,
    ),
    onClose
      ? createElement(
          'button',
          {
            type: 'button',
            onClick: onClose,
            className:
              'rounded-full px-2 py-0.5 text-[13px] font-semibold text-muted transition-colors hover:bg-paper-2 hover:text-ink',
            'aria-label': 'Cerrar aviso',
          },
          'Cerrar',
        )
      : null,
  )
}

const KNOWN_CODE_MESSAGES: Record<string, string> = {
  contact_leak:
    'La respuesta incluye un teléfono, correo, red social o enlace externo. Mercado Libre puede sancionar tu cuenta, así que no se envió.',
  timeout: 'La solicitud tardó demasiado. Probá de nuevo.',
  offline:
    'No pudimos conectar con el servidor de Solva. Revisá tu conexión e intentá de nuevo.',
  ml_account_in_use:
    'Esa cuenta de Mercado Libre ya está vinculada a otro espacio de Solva.',
  unsupported_ml_site:
    'Por ahora Solva funciona con cuentas de Mercado Libre de Argentina, México y Chile.',
  forbidden: 'Solo la persona titular del espacio puede hacer esta acción.',
  publish_in_progress:
    'Esta publicación ya se está enviando a Mercado Libre. Esperá unos segundos.',
  question_expired:
    'Esta pregunta ya no admite respuesta en Mercado Libre porque venció o cerró la publicación.',
  already_answered: 'Esta pregunta ya fue respondida en Mercado Libre.',
  reply_sync_failed:
    'La respuesta se envió a Mercado Libre, pero faltó actualizar el estado en Solva. Tocá Sincronizar antes de reintentar.',
  ml_refresh_conflict:
    'Estábamos renovando tu sesión de Mercado Libre al mismo tiempo. Probá de nuevo en unos segundos.',
  ml_token_expired:
    'Tu autorización de Mercado Libre venció. Volvé a conectar tu cuenta.',
  ml_rate_limited:
    'Mercado Libre limitó las consultas por unos instantes. Esperá unos segundos y probá de nuevo.',
  ml_not_connected: 'Conectá tu cuenta de Mercado Libre primero.',
  ml_not_configured:
    'La conexión con Mercado Libre todavía no está habilitada en este servidor.',
  cloud_not_configured: 'La cuenta online no está disponible en este sitio.',
  no_session: 'Tu sesión venció. Volvé a entrar con un enlace por correo.',
  unauthorized: 'Tu sesión venció. Volvé a entrar con un enlace por correo.',
}

export function errorMessage(error: unknown): string {
  if (error instanceof CloudApiError) {
    return KNOWN_CODE_MESSAGES[error.code] ?? error.message
  }
  if (error instanceof Error) return error.message
  return 'Ocurrió un problema inesperado. Probá de nuevo.'
}

export function mlReasonMessage(reason: string | null): string {
  if (!reason) {
    return 'No pudimos conectar tu cuenta de Mercado Libre. Probá de nuevo.'
  }
  switch (reason) {
    case 'access_denied':
      return 'Cancelaste la autorización en Mercado Libre. Podés intentarlo cuando quieras.'
    case 'invalid_state':
      return 'El enlace de autorización venció. Volvé a tocar Conectar Mercado Libre.'
    case 'ml_token_exchange':
      return 'Mercado Libre rechazó el código de autorización. Probá conectar de nuevo.'
    default:
      return (
        KNOWN_CODE_MESSAGES[reason] ??
        'No pudimos conectar tu cuenta de Mercado Libre. Probá de nuevo.'
      )
  }
}

export function tokenHealthLabel(health: 'ok' | 'expiring' | 'expired' | 'missing'): string {
  switch (health) {
    case 'ok':
      return 'sesión vigente'
    case 'expiring':
      return 'renovación próxima'
    case 'expired':
      return 'sesión vencida'
    default:
      return 'sin conectar'
  }
}

export function questionStatusLabel(status: BuyerQuestion['status']): string {
  switch (status) {
    case 'pending':
      return 'Pendiente'
    case 'drafted':
      return 'Borrador'
    case 'answered':
      return 'Respondida'
    case 'blocked':
      return 'Bloqueada'
    default:
      return 'Vencida'
  }
}
