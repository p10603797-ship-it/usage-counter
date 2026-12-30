import { expect, mock, test } from 'claude-code/testing'

import { formatCost, formatTokens, shortCost } from './format'
import { drawScene } from './scene'

const TOTALS = {
  session: { tokens: 1_240_000, usd: 3.1789, unpriced: 0 },
  lifetime: { tokens: 486_000_000, usd: 1152.081, unpriced: 0 },
}

const cell = (surface: 'desktop' | 'terminal', maxColumns: number, floatColumns: number) =>
  ({
    plugin: 'usage-counter',
    surface,
    component: 'BesidePrompt',
    props: { maxColumns, floatRows: 14, floatColumns, isWorking: false, view: {} },
  }) as const

const BAND = {
  plugin: 'usage-counter',
  surface: 'desktop',
  component: 'AbovePrompt',
  props: {
    hasSurvey: false,
    isWorking: false,
    isCollapsed: false,
    maxRows: 12,
    bodyColumns: 62,
    scroll: { offset: 0, bodyRows: 1 },
    view: {},
  },
} as const

const answer = (exitCode: number, stdout: string, stderr = '') => ({
  value: { exitCode, stdout, stderr, isStdoutTruncated: false, isStderrTruncated: false },
})

const START = { cwd: '/', surface: 'desktop', isInteractive: true } as const

test('numbers are short enough to read at a glance', () => {
  expect(formatTokens(0)).toBe('0')
  expect(formatTokens(950)).toBe('950')
  expect(formatTokens(12_345)).toBe('12.3K')
  expect(formatTokens(999_950)).toBe('1.00M')
  expect(formatTokens(1_240_000)).toBe('1.24M')
  expect(formatTokens(486_000_000)).toBe('486M')
  expect(formatTokens(2_340_000_000)).toBe('2.34B')
  expect(formatCost({ tokens: 1, usd: 0, unpriced: 0 })).toBe('$0.00')
  expect(formatCost({ tokens: 1, usd: 1234567.891, unpriced: 0 })).toBe('$1,234,567.89')
  expect(formatCost({ tokens: 1, usd: 2.5, unpriced: 3 })).toBe('≥$2.50')
  expect(shortCost({ tokens: 1, usd: 99.99, unpriced: 0 })).toBe('$99.99')
  expect(shortCost({ tokens: 1, usd: 1152.081, unpriced: 0 })).toBe('$1,152')
  expect(shortCost({ tokens: 1, usd: 9999.7, unpriced: 0 })).toBe('$10.0K')
  expect(shortCost({ tokens: 1, usd: 58300, unpriced: 1 })).toBe('≥$58.3K')
})

const ALT = 'Session: 1.24M tokens, $3.18. Lifetime: 486M tokens, $1,152.08'

const EMPTY = '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
const WIDE = { floatColumns: 115, maxColumns: 10 }

test('the corner shows all four totals as plain vector art, where it has room', () => {
  const { source, alt } = drawScene(TOTALS, 'alone', WIDE)
  const words = [...source.matchAll(/<text[^>]*>([^<]*)</g)].map(match => match[1])
  expect(words).toEqual(['Session', '1.24M', '$3.18', 'Lifetime', '486M', '$1,152'])
  expect(alt).toBe(ALT)
  // Each text says how wide it is, for a computer without the font.
  expect(source.match(/<text[^>]* textLength="[\d.]+"/g)).toHaveLength(words.length)
  expect(source).toMatch(/translate\(round\(down,0px \+ 4px,2px\),54px\)/)

  const beside = drawScene(TOTALS, 'sidebar', WIDE).source
  // 115 columns and the scroll bar's lanes are 987 px of the window.
  expect(beside).toMatch(/clamp\(200px,\(100vw - 987px\)/)

  for (const drawing of [source, beside]) {
    // What the app refuses in a scene.
    expect(/<image|data:|base64|&#|<!--|\\|[^\x20-\x7e]/.test(drawing)).toBe(false)
  }

  expect(drawScene(TOTALS, 'shared', WIDE).source).toBe(EMPTY)
  expect(drawScene(TOTALS, 'alone', { floatColumns: 70, maxColumns: 0 }).source).toBe(EMPTY)
  expect(drawScene(TOTALS, null, WIDE).source).toBe(EMPTY)
  expect(drawScene(TOTALS, 'alone', null).source).toBe(EMPTY)
})

const HERE = { index: 0, col: 0, row: 0, kind: 'session', is_this_session: true }
const OTHER = { index: 1, col: 1, row: 0, kind: 'session' }
const BACKDROP = {
  plugin: 'usage-counter',
  surface: 'desktop',
  component: 'Backdrop',
  requestId: 'backdrop',
  props: { scene: 'corner', plugin: 'usage-counter', glass: false },
} as const

test('each chat shows either the corner or the strip, whichever its window has room for', async ($, on) => {
  const clock = mock.clock(on)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 'abc' }))
  on('session.surfaces', () => ({ value: ['desktop'] }))
  on('ui.log', () => ({ value: undefined }))
  const themes: unknown[] = []
  on('theme.set', (_, e) => {
    themes.push(e)

    return { value: { isDrawn: true, requestId: 'backdrop' } }
  })
  on('process.run', () => answer(0, JSON.stringify(TOTALS)))

  let windows: unknown = 'not known here'
  let panels: unknown = { views: [{ placement: 'main' }], open_panes: [] }
  on('tool.call', (_, e) => {
    const reply = String(e.tool).endsWith('get_window_layout') ? windows : panels
    const text = typeof reply === 'string' ? reply : JSON.stringify(reply)

    return { result: [{ type: 'text', text }], text }
  })

  await $.session.start(START)
  await clock.advance(1)
  expect(themes).toHaveLength(1)

  const shown = async () => {
    await clock.advance(5_000)
    await clock.advance(1)
    const scene = await $.ui.mount(BACKDROP)
    const band = await $.ui.mount(BAND)
    const source = String((await scene.find({ type: 'Svg' }))?.props.source)
    const strip = await band.find({ type: 'Svg' })
    await band.unmount()
    await scene.unmount()

    if (strip !== undefined) {
      expect(strip.props).toMatchObject({ alt: ALT })
    }

    const place = source === EMPTY ? 'none' : source.includes('100vw') ? 'beside the sidebar' : 'at the edge'

    return `${place}, ${strip === undefined ? 'no strip' : 'strip'}`
  }
  const main = (panes: unknown[], more = {}) => ({ main_window: { tab: 'code', panes, ...more }, popout_windows: { windows: [] } })

  const wide = await $.ui.mount(cell('desktop', 10, 115))
  // An app that does not say how it is laid out.
  expect(await shown()).toBe('none, strip')

  windows = main([HERE], { sidebar_collapsed: true })
  expect(await shown()).toBe('at the edge, no strip')
  windows = main([HERE], { sidebar_collapsed: false })
  expect(await shown()).toBe('beside the sidebar, no strip')
  // Neither a failed question nor being out of sight moves it.
  windows = 'not now'
  expect(await shown()).toBe('beside the sidebar, no strip')
  windows = main([OTHER])
  expect(await shown()).toBe('beside the sidebar, no strip')

  // Split: side by side, one over the other, and from the pane that is not the first.
  windows = main([HERE, OTHER], { sidebar_collapsed: true })
  expect(await shown()).toBe('none, strip')
  windows = main([HERE, { ...OTHER, col: 0, row: 1 }], { sidebar_collapsed: true })
  expect(await shown()).toBe('none, strip')
  windows = main([{ ...OTHER, index: 0, col: 0 }, { ...HERE, index: 1, col: 1 }], { sidebar_collapsed: true })
  expect(await shown()).toBe('none, strip')

  // A window of its own, while the main one is out of sight.
  const floating = { sidebar_collapsed: false, panes: [HERE] }
  windows = { main_window: { hidden: true, panes: [HERE] }, popout_windows: { windows: [floating] } }
  expect(await shown()).toBe('at the edge, no strip')
  windows = { main_window: { panes: [HERE] }, popout_windows: { windows: [floating] } }
  expect(await shown()).toBe('none, strip')

  windows = main([HERE], { sidebar_collapsed: true })
  panels = { views: [{ placement: 'main' }], open_panes: ['preview'] }
  expect(await shown()).toBe('none, strip')
  panels = { views: [{ placement: 'main' }], open_panes: ['preview'], panes_hidden: true }
  expect(await shown()).toBe('at the edge, no strip')
  await wide.unmount()

  const narrow = await $.ui.mount(cell('desktop', 0, 70))
  expect(await shown()).toBe('none, strip')
  await narrow.unmount()
})

test('a terminal gets one line of text', async ($, on) => {
  const clock = mock.clock(on)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 'abc' }))
  on('process.run', () => answer(0, JSON.stringify(TOTALS)))
  await $.session.start(START)
  await clock.advance(1)
  const terminal = await $.ui.mount(cell('terminal', 60, 180))
  expect((await terminal.find({ type: 'Text' }))?.text).toBe(
    'Session 1.24M $3.18 | Lifetime 486M $1,152.08 (API est.)',
  )
  await terminal.unmount()
})

test('it scans often while a turn runs, seldom while idle, and twice as a turn ends', async ($, on) => {
  const clock = mock.clock(on)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.state', (_, e) => ({ status: e.status }))
  on('session.id', () => ({ value: 'abc' }))
  let scans = 0
  on('process.run', () => {
    scans += 1

    return answer(0, JSON.stringify(TOTALS))
  })
  const during = async (ms: number) => {
    const before = scans

    for (let passed = 0; passed < ms; passed += 5_000) {
      await clock.advance(5_000)
    }

    return scans - before
  }

  await $.session.start(START)
  await clock.advance(1)
  expect(scans).toBe(1)
  expect(await during(55_000)).toBe(0)
  expect(await during(5_000)).toBe(1)
  await $.session.state({ status: 'busy' })
  expect(await during(60_000)).toBe(6)
  await $.session.state({ status: 'idle' })
  expect(await during(10_000)).toBe(2)
  expect(await during(50_000)).toBe(0)
})

test('a scan that fails says so, but never replaces totals already shown', async ($, on) => {
  const clock = mock.clock(on)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 'abc' }))
  on('ui.log', () => ({ value: undefined }))
  let result = answer(1, '', 'broken')
  on('process.run', () => result)

  await $.session.start(START)
  await clock.advance(1)
  const ui = await $.ui.mount(cell('terminal', 60, 180))
  expect((await ui.find({ type: 'Text' }))?.text).toBe('Usage scan failed')

  result = answer(1, '', 'Error [ERR_UNKNOWN_BUILTIN_MODULE]: No such built-in module: node:sqlite')
  await clock.advance(60_000)
  expect((await ui.find({ type: 'Text' }))?.text).toBe('Usage needs Node.js 22.13+')

  result = answer(0, JSON.stringify(TOTALS))
  await clock.advance(60_000)
  expect((await ui.find({ type: 'Text', text: /^Session/ }))?.text).toMatch(/1\.24M/)

  result = answer(1, '', 'broken')
  await clock.advance(60_000)
  expect((await ui.find({ type: 'Text', text: /^Session/ }))?.text).toMatch(/1\.24M/)
  await ui.unmount()
})
