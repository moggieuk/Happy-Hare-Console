/*
 * Happy Hare Console
 * Playback control
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: What the playback controls do: where the view is in the recorded steps, whether it is playing them, and
 *       when it goes back to following the stream
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// `page.draw()` asks for a frame, `page.follow()` marks the step shown in the trace, `page.followStatus()` returns the
// status capture to the printer and `page.resetSpoolArrows()` forgets which way the spools were last turning.
import { interpolate } from './filament-motion.ts'
import { paceEject } from './playback-timing.ts'
import { toolchangeIndex } from './steps.ts'
import { historyEnd } from './telemetry-stream.ts'
import type { StatusReplay } from './status-replay.ts'
import type { Store } from './store.ts'
import type { ReplayEvent } from './types.ts'

type Control =
  | 'beginning'
  | 'previous'
  | 'next'
  | 'previous-toolchange'
  | 'next-toolchange'
  | 'play-previous'
  | 'play-step'
  | 'replay'
  | 'live'
interface Parts {
  now(): number
  page: {
    draw(): void
    follow(): void
    followStatus(): void
    resetSpoolArrows(): void
    ejectReach(gate: number): number | null
  }
}
export function createPlayback(store: Store, { now, page }: Parts) {
  const shown = () => {
    page.draw()
    page.follow()
  }
  const settled = (event: ReplayEvent | undefined) => event?.settled_state || event?.state || null

  function followLive() {
    store.pauseAfterStep = false
    store.nextStepAt = 0
    store.replayingHistory = false
    store.live = true
    store.paused = store.offline
    store.stopMotion()
    store.played = store.events.at(-1)?.seq || 0
    store.displayed = settled(store.events.at(-1))
    shown()
  }
  function seek(index: number) {
    store.pauseAfterStep = false
    store.nextStepAt = 0
    page.resetSpoolArrows()
    store.cursor = Math.max(0, Math.min(index, store.events.length - 1))
    if (!store.offline && store.cursor === store.events.length - 1) return followLive() // The end is the stream
    store.live = false
    store.paused = true
    store.replayingHistory = true
    store.stopMotion()
    shown()
  }
  function toolchange(direction: number) {
    const index = toolchangeIndex(store.events, store.currentIndex, direction)
    if (index >= 0) seek(index)
  }
  function start() {
    store.pauseAfterStep = store.holdAtEnd = false
    store.nextStepAt = 0
    if (!store.events.length) return
    if (!store.live) {
      const event = store.events[store.cursor]
      store.played = event.seq
      store.displayed = settled(event)
      store.playing = null
    }
    store.paused = false
    store.live = true
    shown()
  }
  function playPrevious() {
    const index = store.currentIndex
    const event = store.events[index]
    paceEject(event, page.ejectReach)
    store.playing = {
      event,
      start: now(),
      reverse: true,
      targetSeq: store.events[index - 1].seq,
      fraction: 1,
      selectionGrip: (store.live && store.displayed ? store.displayed : event.settled_state || event.state).mmu_gripped,
    }
    store.displayed = interpolate(event, 1)
    store.live = true
    store.paused = false
    store.pauseAfterStep = true
    store.replayingHistory = true
    store.sensorPulse = null
    shown()
  }
  function playStep() {
    start()
    store.pauseAfterStep = true
    page.draw()
  }
  // Play, or pause: a step under way is finished first
  function toggle() {
    if (store.live && !store.paused) {
      if (store.playing) store.pauseAfterStep = store.holdAtEnd = true
      else store.paused = true
      page.draw()
    } else start()
  }
  // The stream opens on the printer as it is now, however many batches its history arrives in
  function skipHistory() {
    if (store.historyUntil == null) return
    const { event, complete } = historyEnd(store.events, store.historyUntil)
    if (store.viewMode !== 'playback') {
      if (complete) store.historyUntil = null
      return
    }
    const following = store.live && !store.paused && !store.replayingHistory
    if (complete || !following) store.historyUntil = null
    if (!event || !following || event.seq <= store.played) return
    store.stopMotion()
    store.played = event.seq
    store.displayed = settled(event)
    shown()
  }
  // The page is seen again after being hidden: steps that arrived unseen are not played out, the stream is shown as
  // it is now. Only while following it: a step chosen, a pause and a loaded recording stay where they were left
  function catchUp() {
    if (store.viewMode !== 'playback' || store.offline || !store.live || store.paused) return
    if (store.replayingHistory || store.pauseAfterStep) return
    if (store.playing || (store.events.at(-1)?.seq ?? 0) > store.played) followLive()
  }
  // In the Live view the same controls work on the recorded status updates. Each is safe at either end of them
  const STATUS: Record<Control, (replay: StatusReplay) => void> = {
    beginning: (replay) => replay.seek(0),
    previous: (replay) => replay.seek(replay.index - 1),
    next: (replay) => replay.seek(replay.index + 1),
    'previous-toolchange': (replay) => {
      const index = replay.toolchange(-1)
      if (index >= 0) replay.seek(index)
    },
    'next-toolchange': (replay) => {
      const index = replay.toolchange(1)
      if (index >= 0) replay.seek(index)
    },
    'play-previous': (replay) => replay.play(now(), { reverse: true }),
    'play-step': (replay) => replay.play(now(), { once: true }),
    replay: (replay) =>
      replay.following || (replay.playing && !replay.playing.once) ? replay.pause() : replay.play(now()),
    live: () => page.followStatus(),
  }
  function status(control: Control) {
    STATUS[control](store.replay)
    if (store.replay.following && control !== 'live') page.followStatus() // Played off the end
    page.draw()
  }
  // What each control does in the Telemetry view
  const TELEMETRY: Record<Control, () => void> = {
    beginning: () => seek(0),
    previous: () => seek(store.currentIndex - 1),
    next: () => seek(store.currentIndex + 1),
    'previous-toolchange': () => toolchange(-1),
    'next-toolchange': () => toolchange(1),
    'play-previous': playPrevious,
    'play-step': playStep,
    replay: toggle,
    live: followLive,
  }
  const press = (control: Control) => (store.viewMode === 'live' ? status(control) : TELEMETRY[control]())
  return { seek, followLive, start, skipHistory, catchUp, press, controls: Object.keys(TELEMETRY) as Control[] }
}
