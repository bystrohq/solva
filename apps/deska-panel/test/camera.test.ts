import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  DetectionTracker,
  boxIoU,
  mapCameraError,
  mapVideoBoxToViewport,
  scaleFallbackPrice,
  type RawBox,
} from '../src/lib/camera'

describe('mapVideoBoxToViewport', () => {
  const box = { x: 0.2, y: 0.25, w: 0.4, h: 0.5 }

  it('returns raw percentages when video or viewport dimensions are 0', () => {
    expect(mapVideoBoxToViewport(box, 0, 720, 800, 600)).toEqual({
      left: 20,
      top: 25,
      width: 40,
      height: 50,
    })
    expect(mapVideoBoxToViewport(box, 1280, 720, 0, 600, 'cover', true)).toEqual({
      left: 40,
      top: 25,
      width: 40,
      height: 50,
    })
  })

  it('maps cover and contain projections accurately', () => {
    // 16:9 video (1600x900) inside 800x800 square viewport
    const cover = mapVideoBoxToViewport(
      { x: 0.25, y: 0.25, w: 0.5, h: 0.5 },
      1600,
      900,
      800,
      800,
      'cover',
      false,
    )
    expect(cover.top).toBeCloseTo(25, 4)
    expect(cover.height).toBeCloseTo(50, 4)
    expect(cover.width).toBeGreaterThan(50)

    const contain = mapVideoBoxToViewport(
      { x: 0.25, y: 0.25, w: 0.5, h: 0.5 },
      1600,
      900,
      800,
      800,
      'contain',
      false,
    )
    expect(contain.left).toBeCloseTo(25, 4)
    expect(contain.width).toBeCloseTo(50, 4)
    expect(contain.height).toBeLessThan(50)
  })

  it('flips horizontally when mirrored', () => {
    const normal = mapVideoBoxToViewport(
      { x: 0.1, y: 0.2, w: 0.3, h: 0.4 },
      1000,
      1000,
      500,
      500,
      'cover',
      false,
    )
    const mirrored = mapVideoBoxToViewport(
      { x: 0.1, y: 0.2, w: 0.3, h: 0.4 },
      1000,
      1000,
      500,
      500,
      'cover',
      true,
    )
    expect(normal.left).toBeCloseTo(10, 4)
    expect(mirrored.left).toBeCloseTo(60, 4)
    expect(mirrored.width).toBeCloseTo(30, 4)
  })
})

describe('boxIoU', () => {
  it('computes 1 for identical, 0 for disjoint, and exact partial overlap', () => {
    const a = { x: 0, y: 0, w: 0.5, h: 0.5 }
    const b = { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }
    const c = { x: 0.25, y: 0, w: 0.5, h: 0.5 }

    expect(boxIoU(a, a)).toBeCloseTo(1, 6)
    expect(boxIoU(a, b)).toBe(0)
    // intersection = 0.25 * 0.5 = 0.125; union = 0.25 + 0.25 - 0.125 = 0.375 => 1/3
    expect(boxIoU(a, c)).toBeCloseTo(1 / 3, 6)
  })
})

describe('DetectionTracker', () => {
  const makeRaw = (overrides: Partial<RawBox> = {}): RawBox => ({
    rawClass: 'chair',
    label: 'Silla',
    score: 0.8,
    size: 'large',
    fallbackPriceArs: 85_000,
    bbox: { x: 0.2, y: 0.2, w: 0.4, h: 0.4, label: 'silla', confidence: 0.8 },
    ...overrides,
  })

  it('smooths coordinates with EMA, honors grace period, and locks at 450 ms', () => {
    const tracker = new DetectionTracker()
    const t0 = 1_000
    const first = tracker.update([makeRaw()], t0)
    expect(first).toHaveLength(1)
    expect(first[0]?.locked).toBe(false)
    const id = first[0]!.id

    // EMA smoothing with matching box at t0 + 200ms
    const second = tracker.update(
      [
        makeRaw({
          bbox: { x: 0.3, y: 0.2, w: 0.4, h: 0.4, label: 'silla', confidence: 0.9 },
          score: 0.9,
        }),
      ],
      t0 + 200,
    )
    expect(second[0]?.id).toBe(id)
    expect(second[0]?.bbox.x).toBeCloseTo(0.24, 2)
    expect(second[0]?.locked).toBe(false)

    // Still unlocked at 449 ms, locked at 450 ms
    const beforeLock = tracker.update([makeRaw()], t0 + 449)
    expect(beforeLock[0]?.locked).toBe(false)

    const atLock = tracker.update([makeRaw()], t0 + 450)
    expect(atLock[0]?.locked).toBe(true)

    // Grace period keeps missing detection up to 450 ms from lastSeenAt
    const withinGrace = tracker.update([], t0 + 450 + 450)
    expect(withinGrace).toHaveLength(1)

    const afterGrace = tracker.update([], t0 + 450 + 451)
    expect(afterGrace).toHaveLength(0)
  })

  it('always enforces x + w <= 1 and y + h <= 1 after rounding', () => {
    const tracker = new DetectionTracker()
    const edgeCases: Array<{ x: number; y: number; w: number; h: number }> = [
      { x: 0.665, y: 0.665, w: 0.335, h: 0.335 },
      { x: 0.99, y: 0.98, w: 0.1, h: 0.1 },
      { x: 0.755, y: 0.855, w: 0.245, h: 0.145 },
    ]

    for (const [idx, coords] of edgeCases.entries()) {
      tracker.reset()
      const first = tracker.update(
        [makeRaw({ bbox: { ...coords, label: 'silla', confidence: 0.8 } })],
        1000 + idx * 1000,
      )
      expect(first[0]!.bbox.x + first[0]!.bbox.w).toBeLessThanOrEqual(1)
      expect(first[0]!.bbox.y + first[0]!.bbox.h).toBeLessThanOrEqual(1)

      const smoothed = tracker.update(
        [makeRaw({ bbox: { ...coords, label: 'silla', confidence: 0.85 } })],
        1100 + idx * 1000,
      )
      expect(smoothed[0]!.bbox.x + smoothed[0]!.bbox.w).toBeLessThanOrEqual(1)
      expect(smoothed[0]!.bbox.y + smoothed[0]!.bbox.h).toBeLessThanOrEqual(1)
    }
  })
})

describe('scaleFallbackPrice', () => {
  it('scales fallback ARS prices per country site with floors', () => {
    expect(scaleFallbackPrice(85_000, 'MLA')).toBe(85_000)
    expect(scaleFallbackPrice(100_000, 'MLM')).toBe(1_800)
    expect(scaleFallbackPrice(100_000, 'MLC')).toBe(85_000)
    expect(scaleFallbackPrice(100, 'MLA')).toBe(5_000)
    expect(scaleFallbackPrice(100, 'MLM')).toBe(100)
  })
})

describe('mapCameraError', () => {
  it('maps OverconstrainedError, AbortError, NotAllowedError, and SecurityError in Spanish', () => {
    const overconstrained = mapCameraError(new DOMException('bad constraint', 'OverconstrainedError'))
    expect(overconstrained.status).toBe('error')
    expect(overconstrained.message.toLowerCase()).toContain('cámara')

    const abort = mapCameraError(new DOMException('aborted', 'AbortError'))
    expect(abort.status).toBe('error')
    expect(abort.message.toLowerCase()).toContain('interrumpió')

    const denied = mapCameraError(new DOMException('denied', 'NotAllowedError'))
    expect(denied.status).toBe('denied')

    const security = mapCameraError(new DOMException('blocked', 'SecurityError'))
    expect(security.status).toBe('unavailable')
  })
})

describe('camera.ts byte-for-byte parity between deska-panel and web', () => {
  it('keeps apps/deska-panel/src/lib/camera.ts and apps/web/src/lib/camera.ts identical', () => {
    const panelCameraPath = fileURLToPath(new URL('../src/lib/camera.ts', import.meta.url))
    const webCameraPath = fileURLToPath(
      new URL('../../web/src/lib/camera.ts', import.meta.url),
    )
    const panelBytes = readFileSync(panelCameraPath)
    const webBytes = readFileSync(webCameraPath)
    expect(webBytes.equals(panelBytes)).toBe(true)
  })
})
