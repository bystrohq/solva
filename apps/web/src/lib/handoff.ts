import QRCode from 'qrcode'
import { API_BASE } from './api'
import { CLOUD_API_BASE } from './cloud'

export interface HandoffSession {
  token: string
  endpointBase: string
  qrDataUrl: string
  mobileUrl: string
}

function resolveHandoffEndpoints(): { endpointBase: string; apiParam?: string }[] {
  const candidates: { endpointBase: string; apiParam?: string }[] = []
  if (CLOUD_API_BASE) {
    candidates.push({ endpointBase: `${CLOUD_API_BASE}/handoff`, apiParam: `${CLOUD_API_BASE}/handoff` })
  }
  candidates.push({ endpointBase: `${API_BASE}/api/handoff`, apiParam: `${API_BASE}/api/handoff` })
  return candidates
}

function buildMobileUrl(token: string, apiParam?: string): string {
  const origin =
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1' ||
    !window.location.protocol.startsWith('http')
      ? 'https://app-solva.vercel.app'
      : window.location.origin
  const url = new URL(origin)
  url.searchParams.set('handoff', token)
  if (apiParam && !apiParam.includes('localhost') && !apiParam.includes('127.0.0.1')) {
    url.searchParams.set('handoffApi', apiParam)
  }
  return url.toString()
}

export async function createHandoffSession(signal?: AbortSignal): Promise<HandoffSession | null> {
  for (const candidate of resolveHandoffEndpoints()) {
    try {
      const response = await fetch(candidate.endpointBase, {
        method: 'POST',
        signal,
      })
      if (!response.ok) continue
      const data = (await response.json()) as { token?: string }
      if (!data.token) continue
      const mobileUrl = buildMobileUrl(data.token, candidate.apiParam)
      const qrDataUrl = await QRCode.toDataURL(mobileUrl, {
        width: 240,
        margin: 1,
        color: { dark: '#141310', light: '#ffffff' },
      })
      return {
        token: data.token,
        endpointBase: candidate.endpointBase,
        qrDataUrl,
        mobileUrl,
      }
    } catch {
      /* sin red o servidor apagado: probamos el siguiente candidato */
    }
  }
  return null
}

export async function pollHandoffPhoto(
  session: HandoffSession,
  signal?: AbortSignal,
): Promise<File | null> {
  try {
    const response = await fetch(`${session.endpointBase}/${session.token}`, { signal })
    if (!response.ok) return null
    const data = (await response.json()) as {
      status?: 'waiting' | 'ready'
      imageBase64?: string
      mimeType?: string
    }
    if (data.status !== 'ready' || !data.imageBase64) return null
    const binary = atob(data.imageBase64)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i)
    }
    const mimeType = data.mimeType || 'image/jpeg'
    const ext = mimeType.includes('png') ? 'png' : mimeType.includes('webp') ? 'webp' : 'jpg'
    return new File([bytes], `foto-celu.${ext}`, { type: mimeType })
  } catch {
    return null
  }
}

export function resolvePhoneUploadUrl(token: string, handoffApiParam: string | null): string {
  if (handoffApiParam) {
    return `${handoffApiParam.replace(/\/+$/, '')}/${token}`
  }
  if (CLOUD_API_BASE) {
    return `${CLOUD_API_BASE}/handoff/${token}`
  }
  return `${API_BASE}/api/handoff/${token}`
}
