import type { EngineInterface } from 'claude-code'

/**
 * How the chat sits in its window. `alone` has the window to itself, `sidebar` shares it with the sidebar only. `shared`
 * is any other: a split, a side panel, two windows at once, or an app that does not say.
 */
export type Seat = 'alone' | 'sidebar' | 'shared'

type Window = { hidden?: boolean; sidebar_collapsed?: boolean; panes?: { is_this_session?: boolean }[] }
type Windows = { main_window?: Window; popout_windows?: { windows?: Window[] } }
type Panels = { open_panes?: unknown[]; panes_hidden?: boolean }

// Declared with `function`: the engine follows `$` past an import into no other kind.
async function ask<Answer>($: EngineInterface, tool: string): Promise<Answer> {
  const { text } = (await $.tool.call({ tool } as never)) as { text?: string }

  return JSON.parse(text ?? '') as Answer
}

/** Asks the app where this chat is on screen; `null` while it is nowhere. */
export async function findSeat($: EngineInterface): Promise<Seat | null> {
  const { main_window: main, popout_windows: popouts } = await ask<Windows>($, 'mcp__ccd_window__get_window_layout')
  const places = [main, ...(popouts?.windows ?? [])].filter(
    place => !place?.hidden && place?.panes?.some(pane => pane.is_this_session),
  )

  if (places.length === 0) {
    return null
  }

  // Both places show one drawing, so it cannot suit the two; and in a split only one pane may draw behind its chat.
  if (places.length > 1 || places[0]?.panes?.length !== 1) {
    return 'shared'
  }

  const { open_panes: panels, panes_hidden: isHidden } = await ask<Panels>($, 'mcp__ccd_view__get_layout')

  if (panels === undefined || (panels.length > 0 && !isHidden)) {
    return 'shared'
  }

  // A floating window's scene starts beside its sidebar, the main window's runs under it.
  return places[0] === main && !main?.sidebar_collapsed ? 'sidebar' : 'alone'
}
