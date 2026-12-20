/*
 * Happy Hare Console
 * Scene model
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The main view as data: one scene state worked out into the drawing its Vue components render
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// It reads nothing from the page and changes nothing in it; the caller passes what to draw (view) and how (settings).
import { rackIdleReturn, rackReturnsFor } from '../../core/scene-geometry.ts'
import { spoolFill } from './context.ts'
import type { Frame, Hooks, Memory, Settings, View } from './context.ts'
import { pathLayout } from './path.ts'
import { branchParks } from './parks.ts'
import { pathSensors } from './sensors.ts'
import { gateScales } from './scales.ts'
import { selectedTip } from './tip.ts'
import { rack } from './rack.ts'
import { tips } from './tips.ts'
import { syncIndicators, gears } from './indicators.ts'
import { references, parking } from './references.ts'
import { sensorMarkers } from './markers.ts'
import { devices } from './devices.ts'
import { nozzle, purge } from './nozzle.ts'
import { cutters } from './cutters.ts'
import { scaleMarks } from './scale-marks.ts'
import { advanceSpools, updateSpoolMotion } from './spools.ts'

const rackScrollStep = 300
// Each part reads what the parts before it worked out, and adds its own
const extend = <A extends object, B extends object>(context: A, more: B): A & B => Object.assign(context, more)

export function createSceneModel(hooks: Hooks) {
  const m: Memory = {
    hooks,
    view: null,
    settings: { reducedMotion: false } as Settings,
    spoolAngles: new Map(),
    spoolArrowVisibility: new Map(),
    spoolDirections: new Map(),
    spoolLastFrame: null,
    spoolSession: null,
    spoolScan: null,
    spoolRenderers: new Map(),
    renderedSpoolState: null,
    rackGate: null,
    rackManualShift: 0,
    rackTween: null,
    bowdenDetached: false,
    rackShift: null,
    rackSlideStart: null,
    rackSlideHidden: false,
    rackSliding: false,
    lastActivity: performance.now(),
    lastTip: null,
    ejectReach: null,
    moveHold: null,
    gearSpacingTween: null,
    withdrawal: null,
    viewBox: '0 0 850 710',
  }
  function render(view: View, settings: Settings) {
    m.view = view
    m.settings = settings
    const { viewMode, offline, live, paused, playing, played, events, sensorPulse, event: e, state: s } = view
    const frame: Frame = { view, viewMode, offline, live, paused, playing, played, events, sensorPulse, e, s }
    const laid = extend(frame, pathLayout(m, frame))
    const parked = extend(laid, branchParks(m, laid))
    const sensed = extend(parked, pathSensors(parked))
    const scaled = extend(sensed, gateScales(sensed))
    const tipped = extend(scaled, selectedTip(m, scaled))
    const racked = extend(tipped, rack(m, tipped))
    const shaped = extend(racked, tips(racked))
    const c = extend(shaped, syncIndicators(shaped))
    const { s: state, gate, mmuOffset } = c
    const sensors = sensorMarkers(m, c).sensorDrawing
    return {
      viewBox: m.viewBox,
      rackFade: c.rackFade,
      // Hidden, the MMU side is cut off from the cover's top upwards
      reach: { cut: 195 + c.bowdenReach * (320 + mmuOffset), mmuOffset, enclosurePaths: c.enclosurePaths },
      path: c.pathDrawing,
      filament: {
        dash: c.filamentDash,
        opacity: c.fullTipOpacity * (state.gate_eject?.gate === gate ? 1 - state.gate_eject.fade : 1),
        hidden: c.slidingRack || (spoolFill(state, gate) === 0 && !c.withdrawing),
      },
      branches: c.branches,
      rack: c.rackDrawing,
      sync: c.syncDrawing,
      references: references(c).referenceDrawing,
      sensors,
      gears: gears(m, c).gearDrawing,
      devices: devices(m, c, sensors).deviceDrawing,
      parking: parking(c).parkingDrawing,
      nozzle: nozzle(c).nozzleDrawing,
      purge: purge(c).purgeDrawing,
      cutters: cutters(c).cutterDrawing,
      // Debug (temporary)
      scaleMarks: scaleMarks(m, c).scaleMarkDrawing,
      warnings: c.constrained.warnings,
      unitSensors: c.unitSensors,
    }
  }
  return {
    render,
    advanceSpools: (now: number, playing: Parameters<typeof advanceSpools>[2]) => advanceSpools(m, now, playing),
    updateSpoolMotion: () => updateSpoolMotion(m),
    // Any pointer, key or tooltip use counts as activity; a rack left scrolled by hand eases back to the selected gate
    active() {
      m.lastActivity = performance.now()
    },
    returnRackWhenIdle() {
      if (hooks.rackHeld()) m.lastActivity = performance.now() // A tooltip or menu is open over the scrolled rack
      if (rackIdleReturn(m.rackManualShift, performance.now() - m.lastActivity)) {
        m.rackManualShift = 0
        hooks.requestFrame()
      }
    },
    returnRackFor(script: string) {
      if (m.rackManualShift !== 0 && rackReturnsFor(script)) {
        m.rackManualShift = 0
        hooks.requestFrame()
      }
    },
    // The edge arrows scroll the rack by hand, towards the side given
    scrollRack(side: number) {
      m.rackManualShift += -side * rackScrollStep
      m.lastActivity = performance.now()
      hooks.requestFrame()
    },
    // Straight back to the selected gate, as the idle timer would bring it
    resetRack() {
      if (m.rackManualShift === 0) return
      m.rackManualShift = 0
      hooks.requestFrame()
    },
    resetSpoolArrows: () => m.spoolArrowVisibility.clear(),
    ejectReach: (gate: number) => m.ejectReach?.(gate) ?? null,
    spoolRenderers: m.spoolRenderers,
  }
}

export type SceneModel = ReturnType<typeof createSceneModel>
export type Drawing = ReturnType<SceneModel['render']>
