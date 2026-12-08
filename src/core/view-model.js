/*
 * Happy Hare Console
 * Frame view model
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Everything one frame draws from, worked out from the store: the scene, the controls, the readout and the
 *       toolhead chart all take it
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// Nothing here touches the page or writes to the store.
import { streamLabel, WAITING } from './telemetry-stream.ts'
import { annotatedStep, toolchangeIndex } from './steps.ts'
import { stepHeading } from './trace-text.ts'
import { unitInfo, recordedUnitInfo, extruderTarget } from './unit-info.ts'
import { gateName } from './bypass.ts'
import { positionLabel } from './util.ts'
import { liveToolhead, pathShown } from './toolhead-map.ts'

// Klipper's time for the state drawn, for a countdown to a deadline it carries: now where the printer's present state
// is shown, else the moment of the recorded step, or of the last update folded into it
export function sceneClock(store, event, now) {
  const connected = store.connected && Number.isFinite(store.liveState.eventtime)
  return connected && store.atLatest
    ? { now: store.liveState.eventtime + now - store.liveReceived, running: true }
    : { now: (event?.settled_state ? event.settled_time : null) ?? event?.time ?? null, running: false }
}
// `overlay` is the idle sensor overlay where one applies, `spools` the Spoolman library and `now` the time in seconds
export function viewModel(store, { overlay = null, spools = null, now }) {
  const running =
    store.viewMode === 'playback' &&
    store.live &&
    !store.paused &&
    (store.playing || store.played < store.events.at(-1).seq)
  const index = store.currentIndex
  const e =
    store.viewMode === 'live'
      ? { state: store.displayed, seq: 0, kind: 'state' }
      : store.live
        ? store.playing?.event || store.events.find((e) => e.seq === store.played) || store.events.at(-1)
        : store.events[store.cursor]
  const s = overlay || (store.live && store.displayed ? store.displayed : e.settled_state || e.state),
    gate = s.gate >= 0 ? s.gate : 0
  const eventIndex = store.events.indexOf(e),
    eventsBehind = store.events.length - 1 - eventIndex
  // A move that has started is not drawn until its outcome arrives: say so, and which move it is
  const awaited = store.viewMode === 'live' ? null : [...(store.sourceReplay?.pending.values() || [])].at(-1)?.start
  const modeLabel = streamLabel({
    paused: store.paused,
    live: store.live,
    playing: Boolean(store.playing),
    behind: eventsBehind,
    offline: store.offline,
    awaiting: Boolean(awaited),
  })
  // Bookkeeping events must not clear the last animated movement's annotation.
  const annotatedEvent = store.viewMode === 'live' ? e : annotatedStep(store.events, e, !store.live || store.paused)
  const moveReason = stepHeading(modeLabel === WAITING ? awaited : annotatedEvent)
  const connected = store.socketOpen
  return {
    viewMode: store.viewMode,
    offline: store.offline,
    live: store.live,
    paused: store.paused,
    playing: store.playing,
    played: store.played,
    events: store.viewMode === 'live' ? [] : store.events,
    sensorPulse: store.sensorPulse,
    event: e,
    state: s,
    extruderTarget: store.offline ? null : extruderTarget(store.unitObjects, s.filament?.extruder),
    clock: sceneClock(store, e, now),
    spools: store.offline ? null : spools,
    unitInfo:
      store.offline && store.viewMode === 'playback'
        ? recordedUnitInfo(store.sourceRecords[0], s.gate)
        : unitInfo(store.unitObjects, s.gate),
    homing: store.viewMode === 'live' && !store.replay.following ? s.homing : store.liveTarget?.homing,
    simulator: store.simulator,
    connected: store.identified,
    running,
    index,
    count: store.events.length,
    pauseAfterStep: store.pauseAfterStep,
    previousToolchange: toolchangeIndex(store.events, index, -1) >= 0,
    nextToolchange: toolchangeIndex(store.events, index, 1) >= 0,
    modeText:
      store.viewMode === 'live'
        ? `Live view · ${connected ? s.action || s.filament_pos_name : 'Disconnected'}`
        : `Telemetry playback · ${modeLabel} · event ${annotatedEvent.seq}` + (moveReason ? ` · ${moveReason}` : ''),
    positionText: [gateName(s, gate), s.filament_pos_name || 'Unknown state', positionLabel(s)]
      .filter(Boolean)
      .join(' · '),
    timelineValue: store.live ? eventIndex : store.cursor,
    atLatest: store.atLatest,
    // Following the stream with nothing left to play
    caughtUp: store.live && !store.paused && !store.playing && eventsBehind === 0,
    ...(store.viewMode === 'live' ? statusControls(store, s, connected) : {}),
  }
}
// The same controls replay the status updates the capture panel lists
function statusControls(store, s, connected) {
  const replay = store.replay,
    what = connected || store.offline ? s.action || s.filament_pos_name : 'Disconnected'
  const mode = replay.playing ? 'Playing' : replay.following ? 'End of recording ·' : 'Paused at'
  return {
    running: Boolean(replay.playing) && !replay.playing.once,
    stepping: replay.stepping,
    index: replay.index,
    count: replay.count,
    pauseAfterStep: false,
    previousToolchange: replay.toolchange(-1) >= 0,
    nextToolchange: replay.toolchange(1) >= 0,
    timelineValue: replay.index,
    modeText:
      replay.following && !store.offline
        ? `Live view · ${what}`
        : `Status playback · ${mode} update ${replay.entries[replay.applying]?.seq ?? 0} of ${replay.entries.at(-1)?.seq ?? 0} · ${what}`,
  }
}
// The macros' variables as a recording's state holds them, by macro
function recordedMacros(state) {
  const macros = {}
  for (const [key, value] of Object.entries(state?.configuration?.macros || {})) {
    const [, name, variable] = key.split(':')
    ;(macros[name] ||= {})[variable] = value
  }
  return macros
}
// What the panel draws: the printer as its status has it in the Live view, the recording's moves in the Telemetry view
export function toolheadSource(store, view, trail) {
  const status = store.offline ? null : liveToolhead(store.liveState.objects)
  if (store.viewMode === 'live') return status && { ...status, path: trail.path }
  const travel = store.sourceReplay?.facts?.printer?.toolhead
  // A Happy Hare that records no toolhead moves still has its plate, positions and toolhead from status
  if (!travel) return status && { ...status, path: [], note: 'This Happy Hare does not record toolhead moves' }
  const playing = store.playing?.event === view.event
  const shown = pathShown(view.event, store.sourceReplay.moves, playing ? (store.playing.fraction ?? 0) : 1)
  // Caught up with an idle printer, the toolhead is where status has it rather than at the end of the last recorded move
  const head =
    view.atLatest && status?.head && !status.active && !store.sourceReplay.pending.size ? status.head : shown.head
  return {
    limits: { min: travel.axis_minimum, max: travel.axis_maximum },
    origin: shown.path.at(-1)?.origin || status?.origin || [0, 0, 0],
    macros: recordedMacros(view.state),
    path: shown.path,
    head,
    note: store.sourceReplay.moves.length ? '' : store.offline ? 'This recording has no toolhead moves' : '',
  }
}
