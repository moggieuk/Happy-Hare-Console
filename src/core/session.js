/*
 * Happy Hare Console
 * Printer session
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: A session with a connected printer: its one status subscription, the updates that arrive on it, and the
 *       view they are shown in
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// What the page does with each is handed in:
//   status(delta, time, state, initial)   a subscription's first status
//   leaving()                    the view is about to change
//   viewChanged(mode, streaming) it has, and nothing has been asked of the source yet
//   showStreamStatus()           the event stream is about to be shown
//   showLatest(), showStream()   the view changed to is already being fed
//   identify()                   the source is not known yet
import { streamKept } from './telemetry-stream.js'
import { liveDuration, liveSteady, liveTransition, gateChanged, liveMmuFields, homedSensor } from './live-state.js'
import { liveMachine } from './live-config.js'
import { unitObjectFields } from './unit-info.js'
import { GATE_MENU_OBJECTS } from './gate-menu.js'
import { captureConfig } from './status-log.js'

const TOOLHEAD_OBJECTS = {
  toolhead: ['position', 'axis_minimum', 'axis_maximum'],
  gcode_move: ['position', 'gcode_position'],
  motion_report: ['live_position'],
}
const TOOLHEAD_MACRO_FIELDS = [
  'park_toolchange',
  'park_runout',
  'park_pause',
  'park_cancel',
  'park_complete',
  'pre_unload_position',
  'post_form_tip_position',
  'pre_load_position',
  'min_toolchange_z',
  'pin_loc_xy',
  'pin_loc_compressed_xy',
  'pin_park_dist',
  'cutting_axis',
  'safe_margin_xy',
  'purge_x',
  'y_offset',
  'brush_start',
  'brush_width',
  'brush_y_offset',
  'brush_clearance_x',
  'enable_shaker',
  'shaker_pos_x',
  'tray_top',
  'purge_start',
  'brush_top',
  'shaker_arm_z',
  'saved_xyz',
  'saved_pos',
  'next_xy',
  'next_pos',
  'toolchange_z',
]

const liveMotors = (from, next, distance) => ({
  gear: (from?.motors.gear || 0) + (next.mmu_gripped || next.synced ? distance : 0),
  extruder: (from?.motors.extruder || 0) + (next.synced || next.filament_pos >= 6 ? distance : 0),
})
// How far the motors have turned by `next`: filament moved at the same gate is taken to have been driven
export function motorsFrom(from, next) {
  const sameGate = from?.unit === next.unit && from?.gate === next.gate && next.gate >= 0
  return liveMotors(from, next, sameGate ? next.tips[next.gate] - from.tips[next.gate] : 0)
}

export function createSession(store, { rpc, stream, now, page }) {
  // The unit footers read the machine's units and their heaters and climate sensors, in either connected mode
  async function unitObjectsWanted(available) {
    const menu = Object.fromEntries(Object.entries(GATE_MENU_OBJECTS).filter(([name]) => available.includes(name)))
    if (!available.includes('mmu_machine')) return menu
    const machine = (await rpc('printer.objects.query', { objects: { mmu_machine: null } })).status.mmu_machine
    return { ...menu, ...unitObjectFields(machine, available) }
  }
  function acceptUnitObjects(status) {
    for (const [name, fields] of Object.entries(status || {}))
      store.unitObjects[name] = { ...store.unitObjects[name], ...fields }
    store.unitObjectsChanged?.()
  }
  // One status subscription serves both views: a connection has only one, and each request replaces the last
  async function subscribe() {
    const generation = ++store.subscriptionGeneration
    const stale = () => generation !== store.subscriptionGeneration // Replaced while a reply was awaited
    store.liveSubscribed = false // Status capture starts from the subscription's first status
    const { objects } = await rpc('printer.objects.list')
    if (stale()) return
    // Startup configuration and calibration come from Klipper itself; later edits arrive in mmu.config_changes.
    const startup = (
      await rpc('printer.objects.query', { objects: { configfile: ['settings'], save_variables: ['variables'] } })
    ).status
    if (stale()) return
    const config = liveMachine(startup)
    const references = new Set(
      Object.values(config?.units || {}).flatMap((u) => [u.extruder.name, ...(u.heaters || [])]),
    )
    const wanted = Object.fromEntries(
      objects
        .filter(
          (n) =>
            references.has(n) ||
            n === 'mmu' ||
            n === 'save_variables' ||
            /^mmu_(encoder|buffer|extruder|toolhead|espooler) /.test(n) ||
            /:filament_proportional$/.test(n) ||
            /^(extruder\d*|heater_generic .+|gcode_macro .+)$/.test(n),
        )
        .map((n) => [
          n,
          n.startsWith('gcode_macro ')
            ? [
                'blade_pos',
                'cutter_before_extruder',
                'cooling_tube_position',
                'cooling_tube_length',
                'retracted_length',
                'pushback_length',
                'retract_length',
                ...TOOLHEAD_MACRO_FIELDS,
              ]
            : /^extruder\d*$/.test(n)
              ? ['target', 'temperature']
              : /^heater_generic .+$/.test(n)
                ? ['target']
                : null,
        ]),
    )
    wanted.save_variables = ['variables']
    // Klipper's own account of the toolhead, for the Toolhead movement panel
    for (const [name, fields] of Object.entries(TOOLHEAD_OBJECTS)) if (objects.includes(name)) wanted[name] = fields
    Object.assign(wanted, await unitObjectsWanted(objects))
    if (stale()) return
    // Everything else in mmu, so Status capture shows every change
    wanted.mmu = liveMmuFields((await rpc('printer.objects.query', { objects: { mmu: null } })).status.mmu)
    if (stale()) return
    const initial = await rpc('printer.objects.subscribe', { objects: wanted })
    if (stale()) return
    store.liveSubscribed = true
    acceptUnitObjects(initial.status)
    store.liveState.seed({ configfile: startup.configfile })
    if (!store.offline) {
      store.statusLog.config = captureConfig(startup)
      page.status(initial.status, initial.eventtime, advance(initial.status, initial.eventtime), true)
    }
  }
  // The subscription, then the event stream where the Telemetry view is shown
  async function startView() {
    const generation = store.viewGeneration
    await subscribe()
    if (generation === store.viewGeneration && store.viewMode === 'playback') await startStream()
  }
  function advance(delta, time) {
    const previous = store.liveLatest,
      next = store.liveState.accept(delta, time)
    if (!next) return
    store.liveReceived = performance.now() / 1000
    if (store.viewMode !== 'live') next.motors = motorsFrom(previous, next)
    return (store.liveLatest = next)
  }
  // The update the Live view moves to next, from what is on screen now. Gives back the one it replaces
  function present(next) {
    const previous = store.liveTarget
    const homed = homedSensor(previous, next)
    if (homed) store.sensorPulse = { ...homed, start: now() }
    // Updates that arrive while the rack is sliding to this gate must not restart the slide
    // nor one that arrives while a gate's eject or preload is playing
    const playing = liveTransition(store.liveFrom, previous),
      still = playing && liveTransition(store.liveFrom, next)
    const sliding =
      Boolean(previous) &&
      !store.liveSettled &&
      (liveSteady(previous, next) ||
        (gateChanged(store.liveFrom, previous) && previous.gate === next.gate && previous.unit === next.unit) ||
        (Boolean(still) && still.gate === playing.gate && still.kind === playing.kind))
    if (!sliding) store.liveFrom = store.displayed
    next.motors = motorsFrom(store.liveFrom, next)
    store.liveTarget = next
    if (sliding && liveTransition(store.liveFrom, next)) store.liveDuration = liveDuration(store.liveFrom, next) // A gate change joining it plays after
    if (!sliding) {
      const present = now()
      store.liveDuration = liveDuration(store.liveFrom, next, present - (store.liveMoved ?? present))
      store.liveStart = store.liveMoved = present
      store.liveSettled = false
    }
    store.live = true
    store.paused = false
    store.playing = null
    store.session = 'subscription'
    return previous
  }
  async function startStream() {
    if (store.viewMode !== 'playback' || store.offline) return
    page.showStreamStatus()
    // The status subscription's clock is the stream's: what was recorded before now is history
    store.historyUntil = Number.isFinite(store.liveState.eventtime) ? store.liveState.eventtime : null
    store.historyPending = false
    await stream.start()
  }
  async function changeView(mode) {
    const generation = ++store.viewGeneration
    // The status subscription and what it has captured carry over from one view to the other
    const kept = store.liveSubscribed && !store.offline
    // So does an open event stream and what it has delivered
    const streaming = streamKept({ subscribed: kept, active: stream.active })
    if (!streaming) await stream.stop()
    if (generation !== store.viewGeneration) return // A later change of view has taken over
    if (!kept) store.subscriptionGeneration++
    page.leaving()
    store.viewMode = mode
    store.offline = false
    store.displayed = null
    store.stopMotion()
    if (!streaming) {
      store.clearTelemetry()
      store.historyPending = false
    }
    store.liveTarget = null
    store.liveFrom = null
    if (!kept) store.resetStatus()
    store.live = true
    store.paused = false
    store.replayingHistory = false
    page.viewChanged(mode, streaming)
    if (!store.socketOpen || generation !== store.viewGeneration) return
    // A reconnect while a recording was loaded left the connection unidentified.
    if (!store.setup) return page.identify()
    if (!kept) await startView()
    else if (mode === 'live') page.showLatest()
    else if (streaming) page.showStream()
    else await startStream()
  }
  // The view a newly identified source opens in: the event stream where there is one, unless a view was chosen
  function begin() {
    return !store.modeChosen && store.telemetryAvailable ? changeView('playback') : startView()
  }
  return { acceptUnitObjects, advance, present, subscribe, startView, startStream, changeView, begin }
}
