import type { Usage } from '../types'
import { draw } from './draw'
import type { Seat } from './seat'

/** How wide the chat is, and how much of that is free at the message box's right, in the app's columns. */
export type Room = { floatColumns: number; maxColumns: number }

// One column of the app's own font, and the lanes it keeps for a scroll bar at both sides. CSS pixels.
const COLUMN = 8.411
const LANES = 20
// The list of the session's steps, where the app docks it inside the chat. The columns leave it out.
const RAIL = 320
// How far the sidebar can be dragged.
const SIDEBAR = { least: 200, most: 420 }

const LEFT = 4
// Just under the title bar.
const TOP = 54

/** Whether the counter fits beside the text: the chat has as much room at its left as at its right. */
export const hasCorner = (seat: Seat | null, room: Room | null) =>
  room !== null && room.maxColumns >= 1 && (seat === 'alone' || seat === 'sidebar')

/** Where the chat starts in the scene, which is as wide as the window and runs under the sidebar. */
const chatLeft = (seat: Seat, { floatColumns }: Room) => {
  if (seat === 'alone') {
    return '0px'
  }

  // What the chat leaves of the window: the sidebar, and the docked list if there is one. No sidebar is as wide as both.
  const rest = `(100vw - ${Math.floor(floatColumns * COLUMN + LANES)}px)`
  const rail = `clamp(0px,(${rest} - ${SIDEBAR.most + 20}px)*999,${RAIL}px)`

  return `clamp(${SIDEBAR.least}px,${rest} - ${rail},${SIDEBAR.most}px)`
}

/** The counter in the chat's top left corner, or an empty scene where it has no room. */
export const drawScene = (usage: Usage | null, seat: Seat | null, room: Room | null) => {
  const { source, alt } = draw(usage)
  const open = '<svg xmlns="http://www.w3.org/2000/svg">'

  if (seat === null || room === null || !hasCorner(seat, room)) {
    return { source: `${open}</svg>`, alt }
  }

  const x = `round(down,${chatLeft(seat, room)} + ${LEFT}px,2px)`

  return {
    source: `${open}<style>#counter{transform:translate(${x},${TOP}px)}</style><g id="counter">${source}</g></svg>`,
    alt,
  }
}
