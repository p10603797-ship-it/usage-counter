// List prices in US dollars per million tokens, from
// https://platform.claude.com/docs/en/about-claude/pricing (read 2026-12-30).
// Cache writes are 1.25x the input price for 5 minutes and 2x for 1 hour.
const PRICES = {
  'fable-5-2': { input: 8, cacheRead: 0.2, output: 40, hasFast: true },
  'mythos-5-2': { input: 8, cacheRead: 0.2, output: 40, hasFast: true },
  'fable-5-1': { input: 10, cacheRead: 0.25, output: 50 },
  'mythos-5-1': { input: 10, cacheRead: 0.25, output: 50 },
  'fable-5': { input: 10, cacheRead: 1, output: 50 },
  'mythos-5': { input: 10, cacheRead: 1, output: 50 },
  'opus-5-6': { input: 4, cacheRead: 0.2, output: 20, hasFast: true },
  'opus-5-5': { input: 4, cacheRead: 0.2, output: 20, hasFast: true },
  'opus-5': { input: 5, cacheRead: 0.5, output: 25, hasFast: true },
  'opus-4-8': { input: 5, cacheRead: 0.5, output: 25 },
  'opus-4-7': { input: 5, cacheRead: 0.5, output: 25 },
  'opus-4-6': { input: 5, cacheRead: 0.5, output: 25 },
  'opus-4-5': { input: 5, cacheRead: 0.5, output: 25 },
  'opus-4-1': { input: 15, cacheRead: 1.5, output: 75 },
  'opus-4': { input: 15, cacheRead: 1.5, output: 75 },
  'sonnet-5-6': { input: 2, cacheRead: 0.1, output: 10 },
  'sonnet-5-5': { input: 2, cacheRead: 0.1, output: 10 },
  'sonnet-5': { input: 2, cacheRead: 0.2, output: 10 },
  'sonnet-4-6': { input: 3, cacheRead: 0.3, output: 15 },
  'sonnet-4-5': { input: 3, cacheRead: 0.3, output: 15 },
  'sonnet-4': { input: 3, cacheRead: 0.3, output: 15 },
  'haiku-5-5': {
    input: 0.1,
    cacheRead: 0.01,
    output: 0.5,
    // A prompt over 100,000 tokens pays these for the whole request.
    long: { input: 0.5, cacheRead: 0.05, output: 2.5 },
  },
  'haiku-4-5': { input: 1, cacheRead: 0.1, output: 5 },
}

const LONG_PROMPT = 100_000
const WEB_SEARCH = 10 / 1000

// 'us.anthropic.claude-opus-4-5-20251101-v1:0' and 'claude-opus-4-5[1m]' are
// both 'opus-4-5'. A model that is not in the table has no price, never a guess.
const familyOf = model =>
  /claude-([a-z]+-\d+(?:-\d{1,2})?)(?![\d])/.exec(model)?.[1]

/** What one response cost at list price, or null for a model with no known price. */
export const priceOf = row => {
  const price = PRICES[familyOf(row.model)]

  if (price === undefined) {
    return null
  }

  const prompt = row.input + row.cacheRead + row.write5m + row.write1h
  const rate = price.long && prompt > LONG_PROMPT ? price.long : price
  const tokens =
    row.input * rate.input +
    row.write5m * rate.input * 1.25 +
    row.write1h * rate.input * 2 +
    row.cacheRead * rate.cacheRead +
    row.output * rate.output
  const speed = row.isFast && price.hasFast ? 2 : 1
  const region = row.isUsOnly ? 1.1 : 1

  return (tokens * speed * region) / 1e6 + row.webSearches * WEB_SEARCH
}
