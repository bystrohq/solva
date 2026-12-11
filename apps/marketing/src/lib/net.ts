/**
 * La misma fórmula de neto que usan el panel y el servidor (`computeNetBreakdown`
 * del contrato). La landing no tiene números propios: los calcula.
 */
import {
  computeNetBreakdown,
  currencyForSite,
  formatMoney,
  getFeeTable,
  type ItemSize,
} from '@vendetodo/shared/fees'

export { computeNetBreakdown, getFeeTable }
export type { ItemSize }
export type CountrySite = Parameters<typeof getFeeTable>[0]
export type Currency = ReturnType<typeof currencyForSite>
export type NetBreakdown = ReturnType<typeof computeNetBreakdown>

/** Montos redondeados a la unidad, como los muestra el panel. */
export function money(amount: number, currency: Currency): string {
  return formatMoney(Math.round(amount), currency)
}

export function percent(fraction: number): string {
  return `${Math.round(fraction * 100)} %`
}

/** Fecha de revisión de la tabla de tarifas, para la nota al pie. */
export function feesReviewedAt(site: CountrySite): string {
  const [year, month, day] = getFeeTable(site).reviewedAt.split('-')
  return `${day}/${month}/${year}`
}

/** Etiqueta corta de cada costo; el contrato trae la larga con el porcentaje. */
export const FEE_SHORT_LABEL: Record<string, string> = {
  commission: 'Comisión',
  fixed: 'Cargo fijo',
  shipping: 'Envío',
  installments: 'Cuotas',
  tax: 'Impuestos',
}
