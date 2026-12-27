import type { Usage } from './learning'

export type Rates = { input: number; output: number; currency: '¥' | '$' }
export function estimate(rates: Rates | undefined, usage: Usage[], calls: number) {
  if (!rates || !usage.length || ![rates.input, rates.output].every((n) => Number.isFinite(n) && n >= 0))
    return
  let value = 0,
    complete = 0
  for (const row of usage) {
    if (row.input === undefined || row.output === undefined) continue
    value += (row.input * rates.input + row.output * rates.output) / 1000000
    complete++
  }
  if (!complete || !Number.isFinite(value)) return
  return { amount: value, currency: rates.currency, partial: complete !== calls }
}
export function price(value: NonNullable<ReturnType<typeof estimate>>) {
  return (
    (value.partial ? '已报告部分约 ' : '约 ') +
    value.currency +
    (value.amount > 0 && value.amount < 0.0001 ? '<0.0001' : value.amount.toFixed(4))
  )
}
