/*
 * Happy Hare Console
 * Status capture
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The status capture: each update the subscription delivers is listed and kept as a step the playback
 *       controls can return to
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { captureRows } from './trace-rows.ts'
import { StatusLog } from './status-log.ts'
import { liveDuration } from './live-state.ts'
import type { LiveMemory } from './live-state.ts'
import type { StatusReplay } from './status-replay.ts'
import type { Store } from './store.ts'
import type { LiveScene, PrinterObjects } from './types.ts'

interface Page {
  capture(delta: PrinterObjects, time: number, initial: boolean, seq: number | null): void
  clear(): void
  timeline(): void
  show(seq: number | undefined, reveal: boolean): void
}
interface Parts {
  store: Store
  newReplay(): StatusReplay
  now(): number
  redraw(): void
}
type Rows = Parameters<typeof captureRows>[0]

// `page` shows it: `capture(delta, time, initial, seq)` lists an update, `clear()` empties the list, `timeline()` is
// told when the steps kept have changed and `show(seq, reveal)` which one is on screen. `newReplay()` makes an empty
// set of steps, `now()` is the animation clock and `redraw()` asks for another frame
export function createStatusView(page: Page, { store, newReplay, now, redraw }: Parts) {
  // The Live view opened on a capture already under way: the printer as last reported, with nothing to animate from
  // Gives back whether there is anything to show yet
  function showLatest() {
    store.replay.follow()
    renderTimeline()
    const state = store.liveLatest
    if (!state) return false
    store.liveTarget = store.liveFrom = store.displayed = state
    store.liveStart = store.liveMoved = now()
    store.liveDuration = 1
    store.liveSettled = true
    store.live = true
    store.paused = false
    store.session = 'subscription'
    redraw()
    return true
  }
  // Each update the capture panel lists is a step the playback controls can return to, kept after its rows have gone
  function record(
    delta: PrinterObjects,
    time: number,
    state: LiveScene | null,
    initial = false,
    memory: LiveMemory | null = store.liveState.memory(),
  ) {
    const listed = captureRows(delta as Rows).length > 0,
      seq = listed && state ? store.replay.record(state, time).seq : null
    store.statusLog.add(delta, time, seq, memory)
    if (!listed) return
    page.capture(delta, time, initial, seq)
    if (store.replay.count) store.statusLog.trim(store.replay.entries[0].seq)
    renderTimeline()
  }
  function clear() {
    page.clear()
    store.replay = newReplay()
    store.statusLog.clear()
    renderTimeline()
    redraw()
  }
  // A loaded capture is another session's: it must not run on into what the printer reports next
  function dropLoaded() {
    if (!store.offline || store.viewMode !== 'live') return
    page.clear()
    store.replay = newReplay()
    store.statusLog = new StatusLog()
    renderTimeline()
  }
  function renderTimeline() {
    page.timeline()
  }
  // Back to the printer. A jump shows it as it is now; a step played off the end carries on from what is on screen
  function follow(carryOn = false) {
    store.replay.follow()
    store.liveFrom = carryOn || !store.liveTarget ? store.displayed : store.liveTarget
    store.liveStart = now()
    store.liveSettled = false
    if (store.liveTarget) store.liveDuration = liveDuration(store.liveFrom, store.liveTarget)
    redraw()
  }
  // A step of the capture shown, from the timeline or from its row in the list
  const seek = (index: number) => {
    store.replay.seek(index)
    if (store.replay.following) follow()
    redraw()
  }
  // The step shown, on the slider and in the list: marked, and brought into view when it is not simply the latest
  function show() {
    const replay = store.replay
    page.show(replay.entries[replay.index]?.seq, !replay.following)
  }
  return { showLatest, record, clear, dropLoaded, renderTimeline, follow, seek, show }
}
