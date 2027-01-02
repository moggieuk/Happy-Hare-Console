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
import { streamLabel, streamMode } from './telemetry-stream.ts'
import { annotatedStep, toolchangeIndex } from './steps.ts'
import { stepHeading } from './trace-text.ts'
import { unitInfo, recordedUnitInfo, extruderTarget } from './unit-info.ts'
import { nozzleSize } from './purge.ts'
import { gateName } from './bypass.ts'
import { positionLabel } from './util.ts'
import { key, t } from './i18n.ts'
import { liveToolhead, pathShown } from './toolhead-map.ts'
import type { Move } from './toolhead-map.ts'
import { finite } from './util.ts'
import type { Store } from './store.ts'
import type { LiveScene, ReplayEvent, SceneState } from './types.ts'

// The step a view shows: in the Live view, the state on screen as a step of no recording
type Shown = Pick<ReplayEvent, 'state' | 'seq' | 'kind'> & Partial<ReplayEvent>
type Travel = { axis_minimum: number[]; axis_maximum: number[] }

// Klipper's time for the state drawn, for a countdown to a deadline it carries: now where the printer's present state
// is shown, else the moment of the recorded step, or of the last update folded into it
export function sceneClock(
  store: Pick<Store, 'connected' | 'liveState' | 'atLatest' | 'liveReceived'>,
  event: Partial<Pick<ReplayEvent, 'settled_state' | 'settled_time' | 'time'>> | null | undefined,
  now: number,
) {
  const connected = store.connected && finite(store.liveState.eventtime)
  return connected && store.atLatest
    ? { now: store.liveState.eventtime + now - store.liveReceived, running: true }
    : { now: (event?.settled_state ? event.settled_time : null) ?? event?.time ?? null, running: false }
}
// `overlay` is the idle sensor overlay where one applies, `spools` the Spoolman library and `now` the time in seconds
export function viewModel(
  store: Store,
  { overlay = null, spools = null, now }: { overlay?: SceneState | null; spools?: unknown; now: number },
) {
  const running =
    store.viewMode === 'playback' &&
    store.live &&
    !store.paused &&
    (store.playing || store.played < (store.events.at(-1) as ReplayEvent).seq)
  const index = store.currentIndex
  // A view is only made once there is a state to show
  const e = (
    store.viewMode === 'live'
      ? { state: store.displayed, seq: 0, kind: 'state' }
      : store.live
        ? store.playing?.event || store.events.find((e) => e.seq === store.played) || store.events.at(-1)
        : store.events[store.cursor]
  ) as Shown
  const s: LiveScene = overlay || (store.live && store.displayed ? store.displayed : e.settled_state || e.state),
    gate = s.gate >= 0 ? s.gate : 0
  const eventIndex = store.events.indexOf(e as ReplayEvent),
    eventsBehind = store.events.length - 1 - eventIndex
  // A move that has started is not drawn until its outcome arrives: say so, and which move it is
  const awaited = store.viewMode === 'live' ? null : [...(store.sourceReplay?.pending.values() || [])].at(-1)?.start
  const stream = {
    paused: store.paused,
    live: store.live,
    playing: Boolean(store.playing),
    behind: eventsBehind,
    offline: store.offline,
    awaiting: Boolean(awaited),
  }
  const modeLabel = streamLabel(stream)
  // Bookkeeping events must not clear the last animated movement's annotation.
  const annotatedEvent =
    store.viewMode === 'live' ? e : annotatedStep(store.events, e as ReplayEvent, !store.live || store.paused)
  const moveReason = stepHeading(streamMode(stream) === 'waiting' && awaited ? awaited : annotatedEvent)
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
    // A recording of telemetry does not carry it: the printer connected to is asked
    nozzleDiameter: store.offline
      ? s.nozzle_diameter
      : nozzleSize(store.liveState.objects.configfile?.settings?.[s.filament?.extruder]?.nozzle_diameter),
    clock: sceneClock(store, e, now),
    spools: store.offline ? null : spools,
    unitInfo:
      store.offline && store.viewMode === 'playback'
        ? recordedUnitInfo(store.sourceRecords[0] as Parameters<typeof recordedUnitInfo>[0], s.gate)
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
        ? t('Status.LiveView', { status: connected ? s.action || s.filament_pos_name : t('Status.Disconnected') })
        : t('Status.TelemetryPlayback', { mode: modeLabel }),
    // The event shown and what its step is of, in the printer's own words: drawn after the mode line, smaller, so
    // that the two keep to one line
    modeDetail:
      store.viewMode === 'live'
        ? ''
        : moveReason
          ? t('Status.PlaybackEventOf', { seq: annotatedEvent.seq, step: moveReason })
          : t('Status.PlaybackEvent', { seq: annotatedEvent.seq }),
    positionText: [gateName(s, gate), s.filament_pos_name || t('Status.UnknownState'), positionLabel(s)]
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
function statusControls(store: Pick<Store, 'replay' | 'offline'>, s: LiveScene, connected: boolean) {
  const replay = store.replay,
    status = connected || store.offline ? s.action || s.filament_pos_name : t('Status.Disconnected')
  const mode = replay.playing
    ? key('Status.StatusPlaying')
    : replay.following
      ? key('Status.StatusEnded')
      : key('Status.StatusPaused')
  return {
    running: !!replay.playing && !replay.playing.once,
    stepping: replay.stepping,
    index: replay.index,
    count: replay.count,
    pauseAfterStep: false,
    previousToolchange: replay.toolchange(-1) >= 0,
    nextToolchange: replay.toolchange(1) >= 0,
    timelineValue: replay.index,
    modeText:
      replay.following && !store.offline
        ? t('Status.LiveView', { status })
        : t(mode, {
            seq: replay.entries[replay.applying]?.seq ?? 0,
            last: replay.entries.at(-1)?.seq ?? 0,
            status,
          }),
  }
}
// The macros' variables as a recording's state holds them, by macro
function recordedMacros(state: Pick<SceneState, 'configuration'> | null | undefined) {
  const macros: Record<string, Record<string, unknown>> = {}
  for (const [key, value] of Object.entries(state?.configuration?.macros || {})) {
    const [, name, variable] = key.split(':')
    ;(macros[name] ||= {})[variable] = value
  }
  return macros
}
interface ToolheadSource {
  limits: { min: number[]; max: number[] }
  origin: number[]
  macros: Record<string, Record<string, unknown>>
  path: Move[]
  head: number[] | null
  operation?: string
  active?: boolean
  note?: string
}
// What the panel draws: the printer as its status has it in the Live view, the recording's moves in the Telemetry view
export function toolheadSource(
  store: Pick<Store, 'offline' | 'liveState' | 'viewMode' | 'sourceReplay' | 'playing'>,
  view: { event?: Shown; state?: SceneState; atLatest?: boolean },
  trail: { path: Move[] },
): ToolheadSource | null {
  const status = store.offline ? null : liveToolhead(store.liveState.objects)
  if (store.viewMode === 'live') return status && { ...status, path: trail.path }
  const travel = (store.sourceReplay?.facts?.printer as { toolhead?: Travel } | undefined)?.toolhead
  // A Happy Hare that records no toolhead moves still has its plate, positions and toolhead from status
  if (!travel) return status && { ...status, path: [], note: t('Toolhead.NotRecorded') }
  const playing = store.playing?.event === view.event
  const shown = pathShown(view.event, store.sourceReplay.moves, playing ? (store.playing?.fraction ?? 0) : 1)
  // Caught up with an idle printer, the toolhead is where status has it rather than at the end of the last recorded move
  const head =
    view.atLatest && status?.head && !status.active && !store.sourceReplay.pending.size ? status.head : shown.head
  return {
    limits: { min: travel.axis_minimum, max: travel.axis_maximum },
    origin: shown.path.at(-1)?.origin || status?.origin || [0, 0, 0],
    macros: recordedMacros(view.state),
    path: shown.path,
    head,
    note: store.sourceReplay.moves.length ? '' : store.offline ? t('Toolhead.NoMoves') : '',
  }
}
