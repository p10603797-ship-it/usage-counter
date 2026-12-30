/** `unpriced` counts the responses whose model has no known price. */
export type Sum = { tokens: number; usd: number; unpriced: number }

export type Usage = { session: Sum; lifetime: Sum } | { problem: string }

declare module 'claude-code' {
  interface PluginState {
    'usage-counter': { usage: Shaped<Usage | null> }
  }
}
