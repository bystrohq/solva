import QRCode from 'qrcode'
import { API_BASE } from './api'

export interface HandoffSession {
  token: string
  endpointBase: string
  qrDataUrl: string
  mobileUrl: string
}

export async function createHandoffSession(signal?: AbortSignal): Promise<HandoffSession | null> {
  const endpointBase = `${API_BASE}/api/handoff`
  try {
    const response = await fetch(endpointBase, {
      method: 'POST',
      signal,
    })
    if (!response.ok) return null
    const data = (await response.json()) as { token?: string }
    if (!data.token) return null
    const url = new URL('https://app-solva.vercel.app')
    url.searchParams.set('handoff', data.token)
    if (!API_BASE.includes('localhost') && !API_BASE.includes('127.0.0.1')) {
      url.searchParams.set('handoffApi', endpointBase)
    }
    const mobileUrl = url.toString()
    const qrDataUrl = await QRCode.toDataURL(mobileUrl, {
      width: 220,
      margin: 1,
      color: { dark: '#141310', light: '#ffffff' },
    })
    return {
      token: data.token,
      endpointBase,
      qrDataUrl,
      mobileUrl,
    }
  } catch {
    /* En panel empaquetado sin red, Deska bloquea fetch: degradamos sin QR. */
    return null
  }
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
