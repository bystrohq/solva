import { describe, expect, it } from 'vitest'
import {
  DEFAULT_FEE_TABLES,
  breakEvenPrice,
  computeNetBreakdown,
  roundPrice,
} from '@solva/shared'

describe('roundPrice', () => {
  it('redondea ARS y CLP hacia arriba al siguiente múltiplo de 100', () => {
    expect(roundPrice(12345, 'ARS')).toBe(12400)
    expect(roundPrice(12300, 'ARS')).toBe(12300)
    expect(roundPrice(1, 'ARS')).toBe(100)
    expect(roundPrice(5901, 'CLP')).toBe(6000)
    expect(roundPrice(5900, 'CLP')).toBe(5900)
  })

  it('redondea MXN a 2 decimales', () => {
    expect(roundPrice(149.994, 'MXN')).toBe(149.99)
    expect(roundPrice(149.996, 'MXN')).toBe(150)
    expect(roundPrice(100.5, 'MXN')).toBe(100.5)
  })

  it('devuelve 0 para valores no positivos o no finitos', () => {
    expect(roundPrice(0, 'ARS')).toBe(0)
    expect(roundPrice(-500, 'ARS')).toBe(0)
    expect(roundPrice(Number.NaN, 'MXN')).toBe(0)
    expect(roundPrice(Number.POSITIVE_INFINITY, 'CLP')).toBe(0)
  })
})

describe('computeNetBreakdown por sitio (MLA, MLM, MLC)', () => {
  it('calcula comisión, cuotas y envío exactos en MLA (ARS)', () => {
    const result = computeNetBreakdown({
      site: 'MLA',
      channel: 'ml',
      price: 320_000,
      size: 'large',
    })

    expect(result.currency).toBe('ARS')
    expect(result.channel).toBe('ml')
    expect(result.listPrice).toBe(320_000)
    // 13% commission (41600) + 6% installments (19200) + large shipping (12500) = 73300
    expect(result.totalFees).toBe(73_300)
    expect(result.netPerUnit).toBe(246_700)
    expect(result.fees).toHaveLength(3)
    expect(result.fees.find((f) => f.kind === 'commission')?.amount).toBe(41_600)
    expect(result.fees.find((f) => f.kind === 'installments')?.amount).toBe(19_200)
    expect(result.fees.find((f) => f.kind === 'shipping')?.amount).toBe(12_500)
    // breakEven = 12500 / (1 - 0.19) = 15432.09 -> ceil to 100 = 15500
    expect(result.breakEvenPrice).toBe(15_500)
  })

  it('calcula desglose exacto en MLM (MXN) incluyendo costBasis y marginPct', () => {
    const result = computeNetBreakdown({
      site: 'MLM',
      channel: 'ml',
      price: 2000,
      costBasis: 1000,
      size: 'medium',
      targetMarginPct: 0.25,
    })

    expect(result.currency).toBe('MXN')
    // 13.5% (270) + 5% (100) + medium shipping (150) = 520
    expect(result.totalFees).toBe(520)
    expect(result.netPerUnit).toBe(1480)
    expect(result.costBasis).toBe(1000)
    // (1480 - 1000) / 2000 = 0.24
    expect(result.marginPct).toBe(0.24)
    // breakEven = (1000 + 150) / (1 - 0.185) = 1411.0429 -> 1411.04
    expect(result.breakEvenPrice).toBe(1411.04)
    // recommended = (1000 * 1.25 + 150) / 0.815 = 1717.7914 -> 1717.79
    expect(result.recommendedPrice).toBe(1717.79)
  })

  it('calcula desglose exacto en MLC (CLP) con impuestos opcionales', () => {
    const result = computeNetBreakdown({
      site: 'MLC',
      channel: 'ml',
      price: 100_000,
      size: 'small',
      taxRate: 0.03,
    })

    expect(result.currency).toBe('CLP')
    // 13% (13000) + 4% (4000) + 3% tax (3000) + small shipping (3500) = 23500
    expect(result.totalFees).toBe(23_500)
    expect(result.netPerUnit).toBe(76_500)
    expect(result.fees.find((f) => f.kind === 'tax')?.amount).toBe(3_000)
    // breakEven = 3500 / (1 - 0.20) = 4375 -> ceil 100 = 4400
    expect(result.breakEvenPrice).toBe(4_400)
  })
})

describe('breakEvenPrice', () => {
  it('coincide con computeNetBreakdown para cada sitio y tamaño', () => {
    const mlaMedium = breakEvenPrice({ site: 'MLA', channel: 'ml', size: 'medium' })
    // 7800 / (1 - 0.19) = 9629.62 -> 9700
    expect(mlaMedium).toBe(9_700)

    const mlaWithCost = breakEvenPrice({
      site: 'MLA',
      channel: 'ml',
      size: 'large',
      costBasis: 100_000,
    })
    // (100000 + 12500) / 0.81 = 138888.88 -> 138900
    expect(mlaWithCost).toBe(138_900)

    const directNoCost = breakEvenPrice({ site: 'MLA', channel: 'fb' })
    expect(directNoCost).toBe(0)
  })
})

describe('ítems baratos en ML vs canales directos (fb / wa)', () => {
  it('muestra neto NEGATIVO en un ítem de $8.000 ARS con envío obligatorio en ML vs 0% de costos en FB/WA', () => {
    const ml = computeNetBreakdown({
      site: 'MLA',
      channel: 'ml',
      price: 8_000,
      size: 'medium',
    })
    const fb = computeNetBreakdown({
      site: 'MLA',
      channel: 'fb',
      price: 8_000,
      size: 'medium',
    })
    const wa = computeNetBreakdown({
      site: 'MLA',
      channel: 'wa',
      price: 8_000,
      size: 'medium',
    })

    // ML: 13% (1040) + 6% (480) + medium shipping (7800) = 9320 -> net = -1320
    expect(ml.totalFees).toBe(9_320)
    expect(ml.netPerUnit).toBe(-1_320)
    expect(ml.netPerUnit).toBeLessThan(0)
    expect(ml.breakEvenPrice).toBeGreaterThan(8_000)

    // FB & WA: 0% fees, 100% net retained
    expect(fb.totalFees).toBe(0)
    expect(fb.fees).toEqual([])
    expect(fb.netPerUnit).toBe(8_000)

    expect(wa.totalFees).toBe(0)
    expect(wa.fees).toEqual([])
    expect(wa.netPerUnit).toBe(8_000)
  })

  it('muestra erosión severa o pérdida en un ítem de $12.000 ARS en ML frente a FB/WA', () => {
    const mlMedium = computeNetBreakdown({
      site: 'MLA',
      channel: 'ml',
      price: 12_000,
      size: 'medium',
    })
    const mlLarge = computeNetBreakdown({
      site: 'MLA',
      channel: 'ml',
      price: 12_000,
      size: 'large',
    })
    const directFb = computeNetBreakdown({
      site: 'MLA',
      channel: 'fb',
      price: 12_000,
      size: 'large',
    })

    // Medium: 1560 + 720 + 7800 = 10080 -> net = 1920 (84% erosion)
    expect(mlMedium.totalFees).toBe(10_080)
    expect(mlMedium.netPerUnit).toBe(1_920)
    expect(mlMedium.totalFees / mlMedium.listPrice).toBeGreaterThan(0.8)

    // Large: 1560 + 720 + 12500 = 14780 -> net = -2780 (negative)
    expect(mlLarge.totalFees).toBe(14_780)
    expect(mlLarge.netPerUnit).toBe(-2_780)
    expect(mlLarge.netPerUnit).toBeLessThan(0)

    // Direct channel keeps all $12.000
    expect(directFb.totalFees).toBe(0)
    expect(directFb.netPerUnit).toBe(12_000)
    expect(DEFAULT_FEE_TABLES.MLA.direct.feeRate).toBe(0)
  })
})

describe('computeNetBreakdown con mlOverrides reales de Mercado Libre', () => {
  it('usa comisión exacta, cargo fijo, cero cuotas en gold_special y envío 0 a cargo del comprador', () => {
    const result = computeNetBreakdown({
      site: 'MLA',
      channel: 'ml',
      price: 100_000,
      costBasis: 50_000,
      size: 'medium',
      mlOverrides: {
        commissionRate: 0.135,
        commissionAmount: 13_500,
        fixedFee: 1_000,
        installmentsRate: 0,
        installmentsAmount: 0,
        shippingCost: 0,
        commissionLabel: 'Comisión Mercado Libre Clásica (gold_special) (13.5%)',
        shippingLabel: 'Envío Mercado Envíos (a cargo del comprador)',
        notes: 'Costos reales confirmados con Mercado Libre (listing_prices + shipping_preferences).',
      },
    })

    // 13500 commission + 1000 fixed + 0 installments + 0 shipping = 14500
    expect(result.totalFees).toBe(14_500)
    expect(result.netPerUnit).toBe(85_500)
    expect(result.fees).toHaveLength(2)
    expect(result.fees.find((f) => f.kind === 'commission')).toMatchObject({
      amount: 13_500,
      label: 'Comisión Mercado Libre Clásica (gold_special) (13.5%)',
    })
    expect(result.fees.find((f) => f.kind === 'fixed')?.amount).toBe(1_000)
    expect(result.fees.find((f) => f.kind === 'installments')).toBeUndefined()
    expect(result.fees.find((f) => f.kind === 'shipping')).toBeUndefined()
    expect(result.notes).toContain('Costos reales confirmados con Mercado Libre')

    // breakEven = (50000 + 1000) / (1 - 0.135) = 58959.53 -> ceil to 100 = 59000
    expect(result.breakEvenPrice).toBe(59_000)
    // recommended = (50000 * 1.25 + 1000) / 0.865 = 73410.40 -> ceil to 100 = 73500
    expect(result.recommendedPrice).toBe(73_500)
  })

  it('aplica financing_add_on_fee en gold_pro e ignora mlOverrides en canales directos', () => {
    const mlPro = computeNetBreakdown({
      site: 'MLM',
      channel: 'ml',
      price: 2_000,
      size: 'small',
      mlOverrides: {
        commissionRate: 0.14,
        commissionAmount: 280,
        fixedFee: 25,
        installmentsRate: 0.045,
        installmentsAmount: 90,
        shippingCost: 90,
      },
    })

    // 280 + 25 + 90 + 90 = 485
    expect(mlPro.totalFees).toBe(485)
    expect(mlPro.netPerUnit).toBe(1_515)
    expect(mlPro.fees.find((f) => f.kind === 'installments')?.amount).toBe(90)
    expect(mlPro.fees.find((f) => f.kind === 'shipping')?.amount).toBe(90)

    const directFb = computeNetBreakdown({
      site: 'MLM',
      channel: 'fb',
      price: 2_000,
      mlOverrides: {
        commissionAmount: 500,
        fixedFee: 100,
        shippingCost: 200,
      },
    })

    expect(directFb.totalFees).toBe(0)
    expect(directFb.netPerUnit).toBe(2_000)
  })
})
