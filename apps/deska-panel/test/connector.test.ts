import { describe, expect, it, vi } from 'vitest'
import { createActionQueue, detectRuntime } from '../src/lib/actionQueue'
import type { DeskaInit } from '../src/lib/deska'

interface CounterState {
  count: number
  log: string[]
}

function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('createActionQueue', () => {
  it('waits for whenReady before running actions queued during boot', async () => {
    const ready = deferred<void>()
    let state: CounterState = { count: 0, log: [] }
    const responses: Array<{ callId: string; result: unknown }> = []

    const queue = createActionQueue<CounterState>({
      whenReady: ready.promise,
      getState: () => state,
      applyState: (next) => {
        state = next
      },
      execute: (call, current) => {
        if (call.action === 'read') return { next: null, result: { count: current.count } }
        return { next: null, result: { ok: false, error: 'invalid' } }
      },
      persist: async () => true,
      respond: async (callId, result) => {
        responses.push({ callId, result })
      },
    })

    const task = queue.enqueue({ callId: 'early-1', action: 'read', input: {} })

    // Hydrate persisted state before resolving whenReady
    await Promise.resolve()
    expect(responses).toHaveLength(0)

    state = { count: 42, log: ['hydrated'] }
    ready.resolve()
    await task

    expect(responses).toEqual([{ callId: 'early-1', result: { count: 42 } }])
  })

  it('awaits persist(next) strictly BEFORE calling agent.respond on writes', async () => {
    const persistGate = deferred<boolean>()
    const order: string[] = []
    let state: CounterState = { count: 1, log: [] }

    const queue = createActionQueue<CounterState>({
      whenReady: Promise.resolve(),
      getState: () => state,
      applyState: (next) => {
        order.push('applyState')
        state = next
      },
      execute: (_call, current) => ({
        next: { count: current.count + 1, log: [...current.log, 'inc'] },
        result: { ok: true, revision: 'inc-2' },
      }),
      persist: async () => {
        order.push('persist:start')
        const ok = await persistGate.promise
        order.push('persist:end')
        return ok
      },
      respond: async (callId, result) => {
        order.push(`respond:${callId}:${JSON.stringify(result)}`)
      },
    })

    const task = queue.enqueue({ callId: 'w-1', action: 'inc', input: {} })
    await vi.waitFor(() => expect(order).toEqual(['persist:start']))
    persistGate.resolve(true)
    await task

    expect(order).toEqual([
      'persist:start',
      'persist:end',
      'applyState',
      'respond:w-1:{"ok":true,"revision":"inc-2"}',
    ])
    expect(state.count).toBe(2)
  })

  it('awaits an async execute before persisting and responding', async () => {
    const order: string[] = []
    let state: CounterState = { count: 0, log: [] }
    const gate = deferred<void>()

    const queue = createActionQueue<CounterState>({
      whenReady: Promise.resolve(),
      getState: () => state,
      applyState: (next) => {
        order.push('applyState')
        state = next
      },
      execute: async (_call, current) => {
        order.push('execute:start')
        await gate.promise
        order.push('execute:end')
        return {
          next: { count: current.count + 1, log: ['async'] },
          result: { ok: true, revision: 'async-1' },
        }
      },
      persist: async () => {
        order.push('persist')
        return true
      },
      respond: async (callId, result) => {
        order.push(`respond:${callId}:${JSON.stringify(result)}`)
      },
    })

    const task = queue.enqueue({ callId: 'async-1', action: 'photo', input: {} })
    await Promise.resolve()
    await Promise.resolve()

    expect(order).toEqual(['execute:start'])
    gate.resolve()
    await task

    expect(order).toEqual([
      'execute:start',
      'execute:end',
      'persist',
      'applyState',
      'respond:async-1:{"ok":true,"revision":"async-1"}',
    ])
    expect(state.count).toBe(1)
  })

  it('returns { ok: false, error: "failed" } and does not mutate state if persist throws or returns false', async () => {
    let state: CounterState = { count: 10, log: [] }
    const responses: Array<{ callId: string; result: unknown }> = []

    const throwingQueue = createActionQueue<CounterState>({
      whenReady: Promise.resolve(),
      getState: () => state,
      applyState: (next) => {
        state = next
      },
      execute: (_call, current) => ({
        next: { count: current.count + 1, log: ['mutated'] },
        result: { ok: true, revision: 'rev-1' },
      }),
      persist: async () => {
        throw new Error('storage quota exceeded')
      },
      respond: async (callId, result) => {
        responses.push({ callId, result })
      },
    })

    await throwingQueue.enqueue({ callId: 'fail-throw', action: 'write', input: {} })
    expect(state.count).toBe(10)
    expect(responses).toEqual([
      { callId: 'fail-throw', result: { ok: false, error: 'failed' } },
    ])

    const falseQueue = createActionQueue<CounterState>({
      whenReady: Promise.resolve(),
      getState: () => state,
      applyState: (next) => {
        state = next
      },
      execute: (_call, current) => ({
        next: { count: current.count + 1, log: ['mutated'] },
        result: { ok: true, revision: 'rev-2' },
      }),
      persist: async () => false,
      respond: async (callId, result) => {
        responses.push({ callId, result })
      },
    })

    await falseQueue.enqueue({ callId: 'fail-false', action: 'write', input: {} })
    expect(state.count).toBe(10)
    expect(responses[1]).toEqual({
      callId: 'fail-false',
      result: { ok: false, error: 'failed' },
    })
  })

  it('serializes concurrent calls in strict FIFO order without invoking persist on reads', async () => {
    let state: CounterState = { count: 0, log: [] }
    const persistSpy = vi.fn(async (next: CounterState) => {
      await new Promise((r) => setTimeout(r, next.count === 1 ? 20 : 5))
      return true
    })
    const responded: Array<{ callId: string; result: unknown }> = []

    const queue = createActionQueue<CounterState>({
      whenReady: Promise.resolve(),
      getState: () => state,
      applyState: (next) => {
        state = next
      },
      execute: (call, current) => {
        if (call.action === 'read') {
          return { next: null, result: { count: current.count, log: [...current.log] } }
        }
        const label = String(call.input)
        return {
          next: { count: current.count + 1, log: [...current.log, label] },
          result: { ok: true, revision: `step-${current.count + 1}` },
        }
      },
      persist: persistSpy,
      respond: async (callId, result) => {
        responded.push({ callId, result })
      },
    })

    const p1 = queue.enqueue({ callId: 'c1', action: 'write', input: 'first' })
    const p2 = queue.enqueue({ callId: 'c2', action: 'write', input: 'second' })
    const p3 = queue.enqueue({ callId: 'c3', action: 'read', input: {} })
    await Promise.all([p1, p2, p3])

    expect(persistSpy).toHaveBeenCalledTimes(2)
    expect(responded).toEqual([
      { callId: 'c1', result: { ok: true, revision: 'step-1' } },
      { callId: 'c2', result: { ok: true, revision: 'step-2' } },
      { callId: 'c3', result: { count: 2, log: ['first', 'second'] } },
    ])
  })
})

describe('detectRuntime', () => {
  const baseInit: DeskaInit = {
    panel: { id: 'solva-room', name: 'Solva', version: '0.1.1', dev: true },
    place: 'panel',
    theme: { mode: 'light', tokens: {} },
    visibility: { visible: true, idle: false },
    permissions: [],
    declined: [],
    locale: 'es-AR',
    frames: { panel: 1, extras: 0 },
  }

  it('returns browser whenever mock bridge is active', () => {
    expect(
      detectRuntime(
        true,
        { ...baseInit, place: 'connector', permissions: ['agent'] },
        { protocol: 'deska:', hostname: 'solva-room' },
      ),
    ).toBe('browser')
  })

  it('returns deska for connector place or agent permission even on localhost', () => {
    expect(
      detectRuntime(
        false,
        { ...baseInit, place: 'connector' },
        { protocol: 'http:', hostname: 'localhost' },
      ),
    ).toBe('deska')

    expect(
      detectRuntime(
        false,
        { ...baseInit, place: 'panel', permissions: ['agent', 'notify'] },
        { protocol: 'http:', hostname: 'localhost' },
      ),
    ).toBe('deska')
  })

  it('returns deska for non-localhost origins or null location', () => {
    expect(
      detectRuntime(false, baseInit, { protocol: 'deska:', hostname: 'solva-room' }),
    ).toBe('deska')
    expect(detectRuntime(false, baseInit, { protocol: 'file:', hostname: '' })).toBe('deska')
    expect(detectRuntime(false, baseInit, null)).toBe('deska')
  })

  it('returns local for localhost / 127.0.0.1 even if init is null (no false degradation to deska)', () => {
    expect(detectRuntime(false, null, { protocol: 'http:', hostname: 'localhost' })).toBe('local')
    expect(detectRuntime(false, baseInit, { protocol: 'http:', hostname: '127.0.0.1' })).toBe(
      'local',
    )
    expect(detectRuntime(false, baseInit, { protocol: 'https:', hostname: 'localhost' })).toBe(
      'local',
    )
  })
})
