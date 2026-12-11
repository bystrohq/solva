import { describe, expect, it } from 'vitest'
import { MlApiClient, MlApiError } from '../src/ml/client.js'

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

describe('MlApiClient.getItems', () => {
  it('pide el detalle ítem por ítem y saltea los borrados', async () => {
    const calls: string[] = []
    const client = new MlApiClient({
      fetchFn: async (input) => {
        calls.push(input)
        const id = input.split('/').pop() ?? ''
        if (id === 'MLA2') return json({ message: 'not found' }, 404)
        return json({
          id,
          title: `Publicación ${id}`,
          price: 120000,
          currency_id: 'ARS',
          status: 'active',
        })
      },
    })

    const items = await client.getItems('token', ['MLA1', 'MLA2', 'MLA3'])

    expect(calls).toEqual([
      'https://api.mercadolibre.com/items/MLA1',
      'https://api.mercadolibre.com/items/MLA2',
      'https://api.mercadolibre.com/items/MLA3',
    ])
    expect(items.map((item) => item.id)).toEqual(['MLA1', 'MLA3'])
  })

  it('propaga el 403 para que el sync explique el bloqueo de ML', async () => {
    const client = new MlApiClient({
      fetchFn: async () => json({ message: 'blocked', error: 'ResourceDeprecated' }, 403),
    })

    await expect(client.getItems('token', ['MLA1'])).rejects.toBeInstanceOf(MlApiError)
  })
})
