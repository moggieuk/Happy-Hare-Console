/*
 * Happy Hare Console
 * Telemetry source
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The telemetry the view is drawn from: records as the stream delivers them, kept for saving and replayed
 *       into steps
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// `page.changed()` is told whenever records arrive, `page.sessionChanged()` when a new capture replaces the one shown,
// `page.draw()` and `page.render()` when the steps have changed.
import { TelemetryReplay } from './telemetry.ts'
import { visibleSteps } from './steps.ts'
import { savedUnits } from './unit-info.ts'
import type { Store } from './store.ts'
import type { TelemetryRecord } from './types.ts'

interface Parts {
  followLive(): void
  page: { changed(): void; sessionChanged(): void; draw(): void; render(): void }
}
type Units = TelemetryRecord['console_units']
export function createSource(store: Store, { followLive, page }: Parts) {
  // The units the Console knows of the printer
  const known = () => savedUnits(store.unitObjects.mmu_machine as Parameters<typeof savedUnits>[0]) as Units | null
  function update(records: TelemetryRecord[], reset = false) {
    const selectedSeq = store.events[store.currentIndex]?.seq
    const newSession = reset || records.some((r) => r.event === 'session')
    if (newSession) {
      store.sourceReplay = new TelemetryReplay()
      store.sourceRecords = []
    }
    // A session from the printer is given the units the Console knows of it, as a saved recording is
    const units = store.offline ? null : known()
    if (units)
      records = records.map((r) => (r.event === 'session' && !r.console_units ? { ...r, console_units: units } : r))
    store.sourceReplay.accept(records)
    store.sourceRecords.push(...records)
    page.changed()
    if (!records.length) return
    const replay = store.sourceReplay
    store.rawEvents = replay.events
    store.events = visibleSteps(store.rawEvents)
    if (store.viewMode !== 'playback') return // Collected behind the Live view, which draws from the status alone
    if (newSession) {
      if (store.session !== replay.session) page.sessionChanged()
      store.session = replay.session
      store.live = true
      store.paused = false
      store.replayingHistory = false
      store.pauseAfterStep = false
      store.cursor = 0
      store.stopMotion()
      store.played = store.events.at(-1)?.seq || 0
      store.displayed = store.events.at(-1)?.settled_state || store.events.at(-1)?.state || null
    } else {
      store.cursor = Math.max(
        0,
        store.events.findIndex((e) => e.seq === selectedSeq),
      )
      const playing = store.playing
      if (playing) playing.event = store.events.find((e) => e.seq === playing.event.seq) || playing.event
      else if (store.live) {
        const current = store.events.find((e) => e.seq === store.played)
        if (current) store.displayed = current.settled_state || current.state
        else if (store.played > (store.events.at(-1)?.seq ?? 0)) followLive()
      }
    }
    page.draw()
    page.render()
  }
  // The records as saved, with the units the Console knows of the printer in the first
  function saved() {
    const records = store.sourceRecords
    const units = records[0]?.console_units || known()
    return (
      records.map((r, i) => JSON.stringify(i === 0 && units ? { ...r, console_units: units } : r)).join('\n') + '\n'
    )
  }
  return { update, saved }
}
