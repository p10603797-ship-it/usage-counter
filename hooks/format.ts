import type { Sum } from '../types'

const UNITS = [
  { size: 1e12, suffix: 'T' },
  { size: 1e9, suffix: 'B' },
  { size: 1e6, suffix: 'M' },
  { size: 1e3, suffix: 'K' },
]

/** 1240000 is `1.24M`: three digits, which is as much as a glance takes in. */
export const formatTokens = (tokens: number): string => {
  // 999,950 rounds up to a whole million, so it is shown as one.
  const unit = UNITS.find(({ size }) => tokens >= size * 0.9995)

  if (unit === undefined) {
    return String(tokens)
  }

  const value = tokens / unit.size
  const decimals = value < 9.995 ? 2 : value < 99.95 ? 1 : 0

  return `${value.toFixed(decimals)}${unit.suffix}`
}

export const formatCost = ({ usd, unpriced }: Sum): string => {
  const amount = usd.toFixed(2).replace(/\B(?=(\d{3})+\.)/g, ',')

  // With a model of unknown price in the sum, the true cost is higher.
  return `${unpriced > 0 ? '≥' : ''}$${amount}`
}

/** The cost where there is no room for every digit: whole dollars from $100, and three digits from $10,000. */
export const shortCost = ({ usd, unpriced }: Sum): string => {
  const amount =
    usd < 99.995
      ? usd.toFixed(2)
      : usd < 9_999.5
        ? usd.toFixed(0).replace(/\B(?=(\d{3})+$)/g, ',')
        : formatTokens(usd)

  return `${unpriced > 0 ? '≥' : ''}$${amount}`
}
