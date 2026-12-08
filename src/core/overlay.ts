/*
 * Happy Hare Console
 * Near-live overlay
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Near-live: show the sensor readings status reports on top of the recorded state while nothing moves
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// While the console follows the telemetry stream and nothing is moving, sensors can change without any event (a
// toggle, a filament inserted by hand). Status already reports them, so those readings are shown until the next event
// carries the same values.
import { qualifySensors } from './live-config.ts'
import type { Store } from './store.ts'
import type { TelemetryReplay } from './telemetry.ts'

// Only when the scene would otherwise show the live end of the stream, at rest.
export const overlayAllowed = ({
  viewMode,
  offline,
  live,
  paused,
  playing,
  caughtUp,
  pendingMoves,
}: {
  viewMode: string
  offline?: boolean
  live?: boolean
  paused?: boolean
  playing?: unknown
  caughtUp?: boolean
  pendingMoves: number
}) => viewMode === 'playback' && !offline && live && !paused && !playing && caughtUp && pendingMoves === 0

// The replay's current scene with the reported sensor readings applied, and those `switched` on or off from this
// page, {name: enabled}. The replay's own facts are left exactly as they were.
export function overlaySnapshot(
  replay: Pick<TelemetryReplay, 'facts' | 'snapshot'>,
  sensors: Record<string, boolean | null> | null | undefined,
  switched: Record<string, boolean> = {},
) {
  const mmu = replay.facts?.printer?.mmu,
    machine = replay.facts?.printer?.mmu_machine
  if (!mmu || !machine || !sensors) return null
  const reported = qualifySensors(
    sensors,
    mmu.unit,
    mmu.gate,
    machine.units[mmu.unit]?.buffer?.name,
    machine.units[mmu.unit]?.toolhead?.name,
  )
  const recorded = mmu.sensors
  mmu.sensors = { ...recorded }
  for (const [name, reading] of Object.entries(reported))
    if (recorded[name])
      mmu.sensors[name] = { ...recorded[name], triggered: reading.triggered, enabled: reading.enabled }
  // Status reports only the selected gate's sensors: one switched on or off from here is shown as it was left
  for (const [name, enabled] of Object.entries(switched))
    if (recorded[name]) mmu.sensors[name] = { ...mmu.sensors[name], enabled, ...(enabled ? {} : { triggered: null }) }
  try {
    return replay.snapshot()
  } finally {
    mmu.sensors = recorded
  }
}

// What was switched from this page holds until the stream's next record, which says how every sensor is
export function sensorsSwitched(store: Pick<Store, 'sourceReplay' | 'sensorsSwitched'>) {
  const at = `${store.sourceReplay.session}:${store.sourceReplay.sequence}`
  if (store.sensorsSwitched.at !== at) store.sensorsSwitched = { at, sensors: {} }
  return store.sensorsSwitched
}
// The overlay for the frame about to be drawn, or null where the recorded state stands as it is
export function idleOverlay(store: Store) {
  const last = store.events.at(-1)
  if (
    !store.statusSensors ||
    !last ||
    !overlayAllowed({
      viewMode: store.viewMode,
      offline: store.offline,
      live: store.live,
      paused: store.paused,
      playing: store.playing,
      caughtUp: store.played >= last.seq,
      pendingMoves: store.sourceReplay.pending.size,
    })
  )
    return null
  const switched = sensorsSwitched(store)
  const key = `${switched.at}:${JSON.stringify(store.statusSensors)}:${JSON.stringify(switched.sensors)}`
  if (store.overlayCache.key !== key)
    store.overlayCache = { key, state: overlaySnapshot(store.sourceReplay, store.statusSensors, switched.sensors) }
  return store.overlayCache.state
}
