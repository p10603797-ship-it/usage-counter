import type { Sum, Usage } from '../types'
import { formatCost, formatTokens, shortCost } from './format'

export type Drawing = { source: string; alt: string; width: number; height: number }

// The art is made of square pixels, each two screen pixels wide at 150% scaling. All other lengths are CSS pixels.
const PIXEL = 4 / 3
const COLUMNS = 22
const WIDTH = COLUMNS * PIXEL
const MIDDLE = WIDTH / 2

const FONT = "Bahnschrift,'Segoe UI',system-ui,sans-serif"
const NUMBER = 10
const LABEL = 7.5
const COIN = 16

const TOKENS_COLOR = '#ffffff'
const COST_COLOR = '#ffd257'
const LABEL_COLOR = '#a9b6cf'
const RULE_COLOR = '#2c3b58'

// The ForgeGUI chest, one letter to a pixel. Rows that only make it taller are left out.
const CHEST = [
  'bccccbhfbccccb',
  'ccccccaacccccc',
  'caaaaaaaaaaaac',
  'abbbdghgddbaba',
  ' abhgdedhgeaa ',
  'adgedfhgeedhfa',
  'afhfedfedhgedd',
  'geedhgdfgfedhf',
  'baaaaaaaaaaaab',
  'dbcccbhfbcccbc',
  'dbbbbafabbbbbc',
  'dbcccbfebcccbc',
  'baaaaaaaaaaaab',
]
const CHEST_COLUMNS = 14
const CHEST_COLORS = {
  a: '#39220a',
  b: '#6a3b12',
  c: '#a8601b',
  d: '#ce7a07',
  e: '#f19b07',
  f: '#fdce2b',
  g: '#fdeb60',
  h: '#fdfbc7',
}

const number = (value: number) => String(Math.round(value * 100) / 100)

const box = (x: number, y: number, width: number, height: number, color: string) =>
  `<path fill="${color}" d="M${number(x)} ${number(y)}h${number(width)}v${number(height)}h-${number(width)}z"/>`

const chest = Object.entries(CHEST_COLORS)
  .map(([letter, color]) => {
    const runs = CHEST.flatMap((row, y) =>
      [...row.matchAll(new RegExp(`${letter}+`, 'g'))].map(
        run => `M${run.index} ${y}h${run[0].length}v1h-${run[0].length}z`,
      ),
    )

    return `<path fill="${color}" d="${runs.join('')}"/>`
  })
  .join('')

const ray = (radius: number, sixteenth: number) => {
  const angle = (sixteenth * Math.PI) / 8

  return `${number(radius * Math.sin(angle))} ${number(-radius * Math.cos(angle))}`
}

// Every point of the star has a lit side and a dark one.
const starSide = (side: 1 | -1) =>
  Array.from({ length: 8 }, (_, i) => `M0 0L${ray(70, 2 * i)}L${ray(31, 2 * i + side)}z`).join('')

/** The ForgeGUI coin seen from the front, in a circle of radius 100. */
const coin =
  '<circle r="100" fill="#7a4a05"/><circle r="97" fill="url(#coin-ring)"/>' +
  '<circle r="76" fill="#6b2c06"/><circle r="73" fill="#b84a0a"/>' +
  `<path fill="#fff1a6" d="${starSide(-1)}"/><path fill="#e2a41f" d="${starSide(1)}"/>`

const gradients =
  '<linearGradient id="coin-ring" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#fff0a0"/>' +
  '<stop offset=".4" stop-color="#fdc52b"/><stop offset="1" stop-color="#c47d08"/></linearGradient>' +
  '<linearGradient id="frame-side" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#fdbc30"/>' +
  '<stop offset="1" stop-color="#fca41e"/></linearGradient>'

/** The ForgeGUI panel in its own pixels and colors, as large as the counter needs. */
const frame = (columns: number, rows: number) => {
  const both = (x: number, y: number, width: number, height: number, color: string) =>
    box(x, y, width, height, color) + box(columns - x - width, y, width, height, color)
  // The corners are cut in two steps. `out` widens the shape, for the dark line around it.
  const shape = (out: number) => {
    const [right, bottom] = [columns + out, rows + out]

    return (
      `M${2 - out} ${-out}H${right - 2}V${1 - out}H${right - 1}V${2 - out}H${right}` +
      `V${bottom - 2}H${right - 1}V${bottom - 1}H${right - 2}V${bottom}H${2 - out}` +
      `V${bottom - 1}H${1 - out}V${bottom - 2}H${-out}V${2 - out}H${1 - out}V${1 - out}H${2 - out}z`
    )
  }

  return (
    `<path fill="#120c04" d="${shape(0.5)}"/><path fill="#141f32" d="${shape(0)}"/>` +
    box(2, 0, columns - 4, 1, '#fef591') +
    both(1, 1, 1, 1, '#fac83e') +
    both(2, 1, 1, 1, '#fdc737') +
    both(0, 2, 1, 1, '#fcc23a') +
    both(1, 2, 1, 1, '#fdc433') +
    both(0, 3, 1, rows - 6, 'url(#frame-side)') +
    both(0, rows - 3, 1, 1, '#fca41e') +
    both(1, rows - 3, 1, 1, '#fdaa22') +
    both(2, rows - 3, 1, 1, '#0b0f20') +
    both(1, rows - 2, 1, 1, '#f78d16') +
    both(2, rows - 2, 1, 1, '#fca821') +
    box(3, rows - 2, columns - 6, 1, '#0a0d1c') +
    box(2, rows - 1, columns - 4, 1, '#fb8c13')
  )
}

// A picture cannot measure its own text, so it is laid out by these rough widths, in parts of the font's size.
const WIDTHS: Record<string, number> = { '.': 0.19, ',': 0.19, $: 0.51, '≥': 0.55, M: 0.67 }

const widthOf = (text: string) =>
  [...text].reduce((sum, letter) => sum + (WIDTHS[letter] ?? (/\d/.test(letter) ? 0.47 : 0.54)), 0)

// Only Windows has Bahnschrift. These are its exact widths: each text says how wide it is in that font, and any other
// font is squeezed to the same width.
const LETTERS: Record<string, number> = {
  0: 0.466, 1: 0.301, 2: 0.459, 3: 0.463, 4: 0.5, 5: 0.476, 6: 0.45, 7: 0.442, 8: 0.487, 9: 0.45,
  '.': 0.198, ',': 0.198, $: 0.486, '+': 0.428, '≥': 0.549, ' ': 0.235, K: 0.542, M: 0.667, B: 0.533, T: 0.471,
  S: 0.506, L: 0.471, U: 0.516, N: 0.573, a: 0.47, c: 0.438, d: 0.471, e: 0.464, f: 0.283, g: 0.471,
  i: 0.225, j: 0.238, l: 0.26, m: 0.742, n: 0.488, o: 0.462, s: 0.423, t: 0.294,
}

const write = (text: string, x: number, y: number, size: number, color: string) => {
  const length = [...text].reduce((sum, letter) => sum + size * (LETTERS[letter] ?? 0.5), 0)

  return (
    `<text x="${number(x)}" y="${number(y)}" font-size="${number(size)}" fill="${color}" ` +
    `textLength="${number(length)}" lengthAdjust="spacingAndGlyphs">${escape(text)}</text>`
  )
}

const place = (art: string, x: number, y: number, scale: number) =>
  `<g transform="translate(${number(x)} ${number(y)}) scale(${number(scale)})">${art}</g>`

const escape = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const toPixel = (y: number) => Math.ceil(y / PIXEL - 0.001) * PIXEL

/** Puts one thing under another, and keeps count of how far down it has come. */
const stack = () => {
  let y = PIXEL + 2
  let source = ''

  return {
    gap: (height: number) => {
      y += height
    },
    text: (text: string, size: number, color: string) => {
      const fitted = Math.min(size, (WIDTH - 2 * PIXEL - 1.4) / widthOf(text))
      // Smaller words stay in the middle of the same line, so nothing moves as a number grows.
      const base = y + size * 0.72 - (size - fitted) * 0.36
      source += write(text, MIDDLE, base, fitted, color)
      y += size * 0.74
    },
    coin: () => {
      source += `<g transform="translate(${number(MIDDLE)} ${number(y + COIN / 2)}) scale(${COIN / 200})">${coin}</g>`
      y += COIN
    },
    chest: () => {
      const top = toPixel(y)
      const left = ((COLUMNS - CHEST_COLUMNS) / 2) * PIXEL
      source +=
        `<g shape-rendering="crispEdges" transform="translate(${left.toFixed(4)} ${top.toFixed(4)}) ` +
        `scale(${PIXEL.toFixed(5)})">${chest}</g>`
      y = top + CHEST.length * PIXEL
    },
    rule: () => {
      const top = toPixel(y)
      source += `<g shape-rendering="crispEdges">${box(3 * PIXEL, top, WIDTH - 6 * PIXEL, PIXEL / 2, RULE_COLOR)}</g>`
      y = top + PIXEL / 2
    },
    end: () => ({ source, rows: Math.ceil(y / PIXEL) + 2 }),
  }
}

// The dark line around the frame lies outside its own size.
const EDGE = PIXEL / 2

const framed = (columns: number, rows: number, content: string, anchor: 'start' | 'middle') =>
  `<defs>${gradients}</defs>` +
  `<g shape-rendering="crispEdges" transform="scale(${PIXEL.toFixed(5)})">${frame(columns, rows)}</g>` +
  `<g font-family="${FONT}" font-stretch="75%" font-weight="600" text-anchor="${anchor}">${content}</g>`

const describe = (usage: Usage | null) => {
  if (usage === null) {
    return 'Counting usage'
  }

  if ('problem' in usage) {
    return usage.problem
  }

  const { session, lifetime } = usage

  return (
    `Session: ${formatTokens(session.tokens)} tokens, ${formatCost(session)}. ` +
    `Lifetime: ${formatTokens(lifetime.tokens)} tokens, ${formatCost(lifetime)}`
  )
}

/** The counter: a coin over this session's figures, and a chest over those of every session. */
export const draw = (usage: Usage | null): Drawing => {
  const page = stack()

  if (usage !== null && 'problem' in usage) {
    page.coin()

    for (const word of usage.problem.split(' ')) {
      page.gap(3)
      page.text(word, 8.5, '#ffd98a')
    }

    page.gap(1)
  } else {
    const figures = (label: string, sum: Sum | undefined) => {
      page.gap(2)
      page.text(label, LABEL, LABEL_COLOR)
      page.gap(2.4)
      page.text(sum ? formatTokens(sum.tokens) : '...', NUMBER, TOKENS_COLOR)
      page.gap(2.8)
      page.text(sum ? shortCost(sum) : '...', NUMBER, COST_COLOR)
    }

    page.coin()
    figures('Session', usage?.session)
    page.gap(3)
    page.rule()
    page.gap(2.4)
    page.chest()
    figures('Lifetime', usage?.lifetime)
    page.gap(2)
  }

  const { source, rows } = page.end()

  return {
    source: framed(COLUMNS, rows, source, 'middle'),
    alt: describe(usage),
    width: WIDTH,
    height: rows * PIXEL,
  }
}

const STRIP_ROWS = 15
// The frame is thicker at the bottom, so the middle of the room inside it is a little above its own.
const STRIP_MIDDLE = ((STRIP_ROWS - 1) / 2) * PIXEL
const STRIP_ICON = 13
// How far a label reaches, with the space after it. `widthOf` is for figures, and too wide for small letters.
const LABEL_REACH = 32

/** The same figures side by side, for a chat with no room at its left. */
export const drawStrip = (usage: Usage | null): Drawing => {
  let x = 2 * PIXEL + 2
  let content = ''

  const text = (words: string, size: number, color: string) => {
    content += write(words, x, STRIP_MIDDLE + size * 0.36, size, color)
    x += size * widthOf(words)
  }
  const icon = (art: string, left: number, top: number, scale: number) => {
    content += place(art, x + left, STRIP_MIDDLE + top, scale)
    x += STRIP_ICON + 4
  }
  const figures = (label: string, sum: Sum | undefined) => {
    const start = x
    text(label, 9, LABEL_COLOR)
    x = start + LABEL_REACH
    text(sum ? formatTokens(sum.tokens) : '...', 11, TOKENS_COLOR)
    x += 4.5
    text(sum ? shortCost(sum) : '...', 11, COST_COLOR)
  }

  icon(coin, STRIP_ICON / 2, 0, STRIP_ICON / 200)

  if (usage !== null && 'problem' in usage) {
    text(usage.problem, 10.5, '#ffd98a')
  } else {
    figures('Session', usage?.session)
    x += 6
    content += box(x, STRIP_MIDDLE - 5.5, PIXEL / 2, 11, RULE_COLOR)
    x += 6
    icon(chest, -0.5, -STRIP_ICON / 2, 1)
    figures('Lifetime', usage?.lifetime)
  }

  const columns = Math.ceil((x + 2) / PIXEL) + 2
  const [width, height] = [columns * PIXEL + 2 * EDGE, STRIP_ROWS * PIXEL + 2 * EDGE]

  return {
    source:
      `<svg xmlns="http://www.w3.org/2000/svg" width="${number(width)}" height="${number(height)}">` +
      `<g transform="translate(${number(EDGE)} ${number(EDGE)})">${framed(columns, STRIP_ROWS, content, 'start')}</g></svg>`,
    alt: describe(usage),
    width,
    height,
  }
}
