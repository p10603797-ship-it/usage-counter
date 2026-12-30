import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, Timer } from 'claude-code'

import type { Usage } from '../types'
import { drawStrip } from './draw'
import { formatCost, formatTokens } from './format'
import { drawScene, hasCorner } from './scene'
import type { Room } from './scene'
import { findSeat } from './seat'
import type { Seat } from './seat'

const usage = atom({ plugin: 'usage-counter', key: 'usage' } as const, null, {
  shape: 'usage-1',
})

const TICK_MS = 5_000
const BUSY_EVERY_MS = 10_000
// Other chats add to the lifetime total while this one is idle.
const IDLE_EVERY_MS = 60_000
// The first scan on a computer reads every transcript it has.
const SCAN_TIMEOUT_MS = 10 * 60_000
const NEEDS_NODE = { problem: 'Usage needs Node.js 22.13+' }

const PLUGIN = 'usage-counter'
const SCENE = 'corner'
const LINE_COLUMNS = 60
// The message box ends a little short of the terminal's edge.
const INSET = 2

/** The totals in one line of text, for a terminal. */
const line = (now: Usage | null): string => {
  if (now === null) {
    return 'Counting usage...'
  }

  if ('problem' in now) {
    return now.problem
  }

  const [session, lifetime] = [now.session, now.lifetime].map(
    sum => `${formatTokens(sum.tokens)} ${formatCost(sum)}`,
  )

  return `Session ${session} | Lifetime ${lifetime} (API est.)`
}

const scan = async ($: EngineInterface): Promise<Usage> => {
  const script = `${$.plugin.root}/scripts/scan.mjs`
  const session = await $.session.id()

  try {
    const { exitCode, stdout, stderr } = await $.process.run(['node', script, session], {
      timeoutMs: SCAN_TIMEOUT_MS,
    })

    if (exitCode === 0) {
      return JSON.parse(stdout) as Usage
    }

    $.ui.log(`usage scan failed: ${stderr.trim().slice(0, 500)}`)

    // What an older Node.js says of the database it does not have.
    return stderr.includes('No such built-in module') ? NEEDS_NODE : { problem: 'Usage scan failed' }
  } catch (error) {
    $.ui.log(`usage scan did not run: ${String(error)}`)

    return NEEDS_NODE
  }
}

let timer: Timer | undefined
let isBusy = false
let isScanning = false
let lastScanAt = 0
// Scans to run at the next ticks, whatever the interval says.
let due = 1

const tick = async ($: EngineInterface) => {
  if (isScanning) {
    return
  }

  isScanning = true

  try {
    const now = await $.clock.now()
    const interval = isBusy ? BUSY_EVERY_MS : IDLE_EVERY_MS

    if (due === 0 && now - lastScanAt < interval) {
      return
    }

    due = Math.max(0, due - 1)
    lastScanAt = now
    const next = await scan($)
    // Totals a little out of date say more than an error does.
    await update($, usage, last =>
      'problem' in next && last !== null && !('problem' in last) ? last : next,
    )
  } catch (error) {
    // A reload of the mod ends its calls midway; the new copy scans again.
    $.ui.log(`usage counter: ${String(error)}`)
  } finally {
    isScanning = false
  }
}

/**
 * Gives the desktop app a scene to draw behind the chat: the only place of a mod's that reaches the chat's top left corner.
 * `glass: false` leaves the app's own panels as they are.
 */
const showScene = async ($: EngineInterface) => {
  try {
    if ((await $.session.surfaces()).includes('desktop')) {
      await $.theme.set({ backdrop: { scene: SCENE, glass: false } })
    }
  } catch (error) {
    $.ui.log(`usage counter scene: ${String(error)}`)
  }
}

// The size of the chat, as the app last gave it. It comes with a drawing, during which nothing may be saved.
let room: Room | null = null
// `null` until the app has said.
let seat: Seat | null = null
let isLooking = false

/** Finds out where the chat is now. The app tells nobody when a pane opens or moves, so this has to be asked. */
const look = async ($: EngineInterface) => {
  if (isLooking) {
    return
  }

  isLooking = true
  let next: Seat | null = null

  try {
    next = await findSeat($)
  } catch (error) {
    if (seat === null) {
      $.ui.log(`usage counter layout: ${String(error)}`)
    }
  } finally {
    isLooking = false
  }

  // Out of sight, or without an answer, it keeps the place it had.
  next ??= seat ?? 'shared'

  if (next !== seat) {
    seat = next
    $.ui.invalidate('ui.render')
  }
}

export const register: Register = on => {
  on('session.start', ($, e, next) => {
    // It fires again after /clear, which starts a new session's count.
    timer?.cancel()
    due = 1
    timer = $.clock.every(TICK_MS, () => {
      void tick($)

      // Only an app that has drawn the counter has a layout to ask for.
      if (seat !== null) {
        void look($)
      }
    })
    void tick($)
    void showScene($)

    return next(e)
  })

  on('session.state', ($, e, next) => {
    isBusy = e.status === 'busy'

    if (!isBusy) {
      // The last response may reach the transcript just after the turn ends.
      due = 2
    }

    return next(e)
  })

  on('ui.render', { component: 'Backdrop' }, async ($, e, next) => {
    if (e.surface !== 'desktop' || e.props.plugin !== PLUGIN || e.props.scene !== SCENE) {
      return next(e)
    }

    const { Svg } = $.ui.resolve(e)
    const { source, alt } = drawScene(await read($, usage), seat, room)

    return <Svg source={source} alt={alt} />
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.surface === 'desktop' && seat === null) {
      void look($)
    }

    if (e.surface !== 'desktop' || e.props.hasSurvey || seat === null || hasCorner(seat, room)) {
      return next(e)
    }

    const { Svg } = $.ui.resolve(e)
    const { source, alt, width, height } = drawStrip(await read($, usage))

    return <Svg source={source} alt={alt} width={width} height={height} />
  })

  on('ui.render', { component: 'BesidePrompt' }, async ($, e, next) => {
    const { floatColumns, floatRows, maxColumns } = e.props

    if (e.surface === 'desktop') {
      if (floatColumns > 0 && (floatColumns !== room?.floatColumns || maxColumns !== room.maxColumns)) {
        room = { floatColumns, maxColumns }
        $.ui.invalidate('ui.render')
        void look($)
      }

      return next(e)
    }

    if (e.surface !== 'terminal' || floatRows < 1 || floatColumns < LINE_COLUMNS) {
      return next(e)
    }

    const now = await read($, usage)
    const { Box, Text } = $.ui.resolve(e)

    return (
      <Box width={0} height={0}>
        <Box
          position="absolute"
          anchor="above"
          bottom={0}
          left={INSET - floatColumns}
          width={floatColumns - INSET}
          height={floatRows}
          flexDirection="column"
          alignItems="flex-start"
        >
          <Box backgroundColor="userMessageBackground" paddingX={1}>
            <Text wrap="truncate-end">{line(now)}</Text>
          </Box>
        </Box>
      </Box>
    )
  })
}
