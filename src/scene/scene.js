/*
 * Happy Hare Console
 * Scene
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The main view: draws one scene state into the host <svg>
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// It reads nothing from the page outside the host and changes nothing outside it; the caller passes what to draw
// (view) and how (settings).
import { SpoolRenderer, spoolWindingRadius, espoolerActive, translucent } from './spool.js'
import {
  SCENE_WIDTH,
  BUFFER_CENTER_X,
  BOWDEN_EXIT_X as EXIT,
  TD1_TOP,
  EXTRUDER_X as E,
  gateSelectionLit,
  branchFade,
  parkedTipShown,
  rackIdleReturn,
  rackReturnsFor,
  bufferFade,
  tweenTo,
  syncIndicatorSide,
  rackGrid,
  bowdenAttachment,
  sceneLayout,
  gearAngle,
} from '../core/scene-geometry.ts'
import {
  exitReference,
  mergedDevicePositions,
  sharedParkReach,
  SHARED_PARK_ROOM,
  parkedSpan,
  clearLabelY,
  dimensionFollowsTip,
  filamentAbsent,
  sceneLinksActive,
  directFeedDistance,
  parkedAnchor,
  parkingDimensions,
  parkingSpanEnd,
  encoderParkOffset,
  separatedPark,
  sensorParkReach,
  preloadReach,
  switchFilamentDistance,
  encoderFilamentDistance,
  toolheadReferences,
  coolingTubeMeasurements,
  dimensionParameter,
  lastEncoderReading,
  encoderReference,
  gateDevicePositions,
} from '../core/parking.js'
import {
  spoolTooltip,
  excessFilamentLabel,
  bowdenLengthLabel,
  bowdenProgressLabel,
  retractionLabel,
} from '../core/trace-text.js'
import {
  coneSeat,
  offcutSpan,
  pastHomeDistance,
  bladeDrawnPosition,
  heldByGateSensors,
  syncForDisplay,
  constrainFilament,
  homingTarget,
  bladeStroke,
  fragmentTipShape,
  movingTip,
  visualTip,
  withdrawTip,
  drawnStart,
} from '../core/filament-motion.js'
import { purgeOutletColor, purgeCoils, purgeStrandLength, meltColor } from '../core/purge.ts'
import { footerFit, footerTooltip, CLIMATE } from '../core/unit-info.js'
import { escape, short as sensorName, DEFAULT_COLOR, round1, clamp01, dimensionArrow, spanArrow } from '../core/util.ts'
import { renderBuffer } from './buffer-view.js'
import { measurePath } from '../core/path-measure.ts'
import { parkedAt, preloadPark } from '../core/scene-state.ts'
import { gateToolLabel } from '../core/ttg-map.js'
import { unitLogo, ICONS } from '../core/unit-icons.ts'
import { isBypass, BYPASS_UNIT } from '../core/bypass.ts'
import { td1Scanner, td1Markup, td1Label } from './td1.js'
import { readerStatus, pendingSpool, readerMarkup, readerWidth, READER_PULSE_MS } from './nfc-reader.js'

// A gate with no filament and no known weight has had its spool taken away: Happy Hare clears both on an eject
export function spoolFill(state, gate) {
  return state.spool_percentages?.[gate] ?? (state.gate_status?.[gate] === 0 ? 0 : 100)
}

const $ = (id) => document.getElementById(id)
export function createScene(host, { now: animationNow, requestFrame: draw, rackHeld, rackMoved }) {
  let view = {},
    settings = {}
  const spoolAngles = new Map(),
    spoolArrowVisibility = new Map(),
    spoolDirections = new Map()
  let spoolLastFrame = null,
    spoolSession = null,
    spoolScan = null
  const SCAN_TURN = 70,
    SCAN_PULSE_MS = 900 // Degrees a second a scanned spool turns without an espooler, and its tag's ring period
  const spoolRenderers = new Map()
  let renderedSpoolState = null
  function spoolMotion(index, operation) {
    const active = espoolerActive(operation)
    const visibility = spoolArrowVisibility.get(index) ?? (active ? 1 : 0)
    return {
      rotation: spoolAngles.get(index) || 0,
      pulse: spoolScan?.gate === index ? spoolScan.phase : null,
      arrowOpacity: visibility * visibility * (3 - 2 * visibility),
      direction: active ? operation.direction : spoolDirections.get(index),
    }
  }
  function updateSpoolMotion() {
    for (const [index, renderer] of spoolRenderers)
      renderer.updateMotion(spoolMotion(index, renderedSpoolState?.espoolers?.[index]))
  }
  // Spool rotation and arrow fades advance every frame, whether or not the scene is redrawn.
  function advanceSpools(now, { espoolers, running, session, scan, backward = false }) {
    if (spoolSession !== session) {
      spoolAngles.clear()
      spoolLastFrame = null
      spoolArrowVisibility.clear()
      spoolDirections.clear()
      spoolSession = session
    }
    let spoolFading = false
    const fadeStep = spoolLastFrame === null ? 0 : Math.min(100, now - spoolLastFrame) / 450
    for (const [gate, operation] of Object.entries(espoolers || {})) {
      const index = Number(gate),
        active = espoolerActive(operation)
      if (active) spoolDirections.set(index, operation.direction)
      const target = active ? 1 : 0,
        previous = spoolArrowVisibility.get(index) ?? (running ? 0 : target)
      const next = previous + Math.sign(target - previous) * Math.min(Math.abs(target - previous), fadeStep)
      spoolArrowVisibility.set(index, next)
      spoolFading ||= next !== previous
    }
    let spoolRotating = false
    if (running && spoolLastFrame !== null) {
      const seconds = (Math.min(100, now - spoolLastFrame) / 1000) * (backward ? -1 : 1) // A step played backward unwinds what it did
      for (const [gate, operation] of Object.entries(espoolers || {})) {
        if (!espoolerActive(operation)) continue
        const speed = (40 + 100 * Math.min(1, operation.output_power)) * (operation.direction === 'rewind' ? -1 : 1)
        spoolAngles.set(Number(gate), ((spoolAngles.get(Number(gate)) || 0) + seconds * speed) % 360)
        spoolRotating = true
      }
      // A scan jogs the filament, so the spool turns with it even where nothing drives the spool: as an espooler
      // would, assisting a forward move and rewinding a retract
      if (scan && !espoolerActive(espoolers?.[scan.gate])) {
        spoolAngles.set(
          scan.gate,
          ((spoolAngles.get(scan.gate) || 0) + seconds * SCAN_TURN * (scan.reverse ? -1 : 1)) % 360,
        )
        spoolRotating = true
      }
    }
    const scanned = Boolean(spoolScan)
    const reduced = settings.reducedMotion
    spoolScan =
      running && scan?.pulse ? { gate: scan.gate, phase: reduced ? 0.4 : (now % SCAN_PULSE_MS) / SCAN_PULSE_MS } : null
    spoolLastFrame = now
    return spoolFading || spoolRotating || scanned || Boolean(spoolScan)
  }
  // The rack of units scrolls to the selected gate; the edge arrows add a temporary manual shift until the gate changes.
  let rackGate = null,
    rackManualShift = 0,
    rackTween = null,
    bowdenDetached = false,
    rackShift = null,
    rackSlideStart = null,
    rackSlideHidden = false,
    rackSliding = false
  // The tip as last drawn, and the hold a playing move started with
  let lastTip = null,
    moveHold = null
  // Where the gears and a gate's entry sensor are, before `hardwareOffset`
  const GEAR_Y = 459,
    ENTRY_Y = 489,
    GEAR_RADIUS = 14.25
  const SPOOL_TIP = 570 - 504 // How far along its tube a filament is drawn from: just inside the upper spool rim
  const rackScrollTime = 350,
    rackBleedPx = 12,
    MASK_HEIGHT = 700
  // The MMU gears ease between gripped and released instead of snapping.
  let gearSpacingTween = null
  function animatedGearSpacing(target) {
    const reduced = settings.reducedMotion
    gearSpacingTween = tweenTo(reduced ? null : gearSpacingTween, target, animationNow())
    if (!gearSpacingTween.done) draw()
    return gearSpacingTween.value
  }
  let withdrawal = null
  function withdrawnTip(gate, tip, empty, spool, placed) {
    withdrawal = withdrawTip(withdrawal, {
      gate,
      tip,
      empty,
      spool,
      placed,
      now: animationNow(),
      animate: !settings.reducedMotion,
    })
    if (!withdrawal.tween.done) draw()
    return withdrawal.tip
  }
  // An inward ring marks active homing; the outward ring marks completion.
  function homingRing(name, x, y) {
    const { viewMode, playing, homing } = view
    const active =
      viewMode === 'live' ? homing?.endstops.includes(name) : playing && homingTarget(playing.event) === name
    if (!active) return ''
    const reduced = settings.reducedMotion
    const phase = ((animationNow() - (viewMode === 'live' ? 0 : playing.start)) % 600) / 600
    const reverse =
      viewMode === 'live' ? !homing.triggered : (playing.event.requested ?? playing.event.distance ?? 0) < 0
    const color = reverse ? '#48c982' : 'var(--sensor-clear-pulse)'
    const radius = reduced ? 9 : 13 - 9 * phase
    const opacity = reduced ? 0.55 : 0.6 * Math.min(1, phase * 8) * (1 - 0.35 * phase)
    return `<circle data-part="homing-sensor-ring" cx="${x}" cy="${y}" r="${radius}" fill="none" stroke="${color}" stroke-width="2" opacity="${opacity}" pointer-events="none"/>`
  }
  // Fades the ends of the rack to nothing beneath each arrow (a luminance mask: white shows, black hides).
  function rackFadeMask({ left, right, bleed, top, bottom }) {
    const x0 = -bleed,
      width = SCENE_WIDTH + 2 * bleed,
      inner = 18,
      fade = 48 // Arrow width plus a little clearance
    const stop = (x, white) => `<stop offset="${(x - x0) / width}" stop-color="${white ? 'white' : 'black'}"/>`
    const stops =
      (left ? stop(x0 + inner, false) + stop(x0 + inner + fade, true) : stop(x0, true)) +
      (right ? stop(x0 + width - inner - fade, true) + stop(x0 + width - inner, false) : stop(x0 + width, true))
    return `<defs><linearGradient id="rack-fade-gradient" gradientUnits="userSpaceOnUse" x1="${x0}" x2="${x0 + width}" y1="0" y2="0">${(left ? stop(x0, false) : '') + stops + (right ? stop(x0 + width, false) : '')}</linearGradient><mask id="rack-edge-fade" maskUnits="userSpaceOnUse" x="${x0}" y="0" width="${width}" height="2000"><rect x="${x0}" y="0" width="${width}" height="2000" fill="white"/><rect x="${x0}" y="${top}" width="${width}" height="${bottom - top}" fill="url(#rack-fade-gradient)"/></mask></defs>`
  }
  const rackScrollStep = 300
  function scrollRack(arrow) {
    rackManualShift += -Number(arrow.dataset.direction) * rackScrollStep
    lastActivity = performance.now()
    draw()
  }
  host.addEventListener('click', (event) => {
    const arrow = event.target.closest('[data-part="rack-scroll"]')
    if (arrow) scrollRack(arrow)
    // A click on the background brings the rack straight back to the selected gate, as the idle timer would.
    else if (
      !event.target.closest('[role="button"],[data-sensor],[data-part="espooler"],[data-tooltip]') &&
      rackManualShift !== 0
    ) {
      rackManualShift = 0
      draw()
    }
  })
  host.addEventListener('keydown', (event) => {
    const arrow = event.target.closest?.('[data-part="rack-scroll"]')
    if (arrow && ['Enter', ' '].includes(event.key)) {
      event.preventDefault()
      scrollRack(arrow)
    }
  })
  // Any pointer, key or tooltip use counts as activity; a rack left scrolled by hand eases back to the selected gate.
  let lastActivity = performance.now()
  for (const type of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'focusin'])
    document.addEventListener(
      type,
      () => {
        lastActivity = performance.now()
      },
      { passive: true, capture: true },
    )
  function returnRackWhenIdle() {
    if (rackHeld()) lastActivity = performance.now() // A tooltip or menu is open over the scrolled rack
    if (rackIdleReturn(rackManualShift, performance.now() - lastActivity)) {
      rackManualShift = 0
      draw()
    }
  }
  // The path's layout, the links to the editor, and the fixed toolhead and Bowden markup
  function pathLayout(c) {
    let { offline, s } = c
    const spoolRequests = new Map()
    renderedSpoolState = s
    const layout = sceneLayout(s, settings)
    const { bodyTop, bowdenPath, mmuOffset, nozzleBody, nozzleEntrance, nozzleFunnel, path, virtual } = layout
    const nozzleDiameter = settings.nozzleDiameter
    const linked = sceneLinksActive({ offline, connected: view.connected, running: view.running })
    const dimensionLink = (label) => {
      const id = dimensionParameter(s, label)
      return id && linked
        ? `class="editable-dimension" role="button" tabindex="0" data-parameter="${escape(id)}" data-unit="${s.units?.indexOf(s.unit) ?? 0}" aria-label="Edit ${escape(label)}"`
        : ''
    }
    // Opens a macro's variables in the editor, as the macro names beside the scene do
    const macroLink = (macro, label) =>
      macro && linked
        ? `class="scene-link" role="button" tabindex="0" data-parameter="macro" data-macro="${escape(macro)}" aria-label="Browse ${escape(label)} variables"`
        : ''
    // A bypass of its own has no cover for the Bowden to end at: the tube fades out above the spool
    const open = s.rack_unit === BYPASS_UNIT,
      openTop = 420 + mmuOffset,
      openBottom = 470 + mmuOffset
    const openEnd = open
      ? `<defs><linearGradient id="bowden-open-gradient" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="${openTop}" y2="${openBottom}"><stop stop-color="white"/><stop offset="1" stop-color="black"/></linearGradient><mask id="bowden-open-end" maskUnits="userSpaceOnUse" x="0" y="0" width="${SCENE_WIDTH}" height="${MASK_HEIGHT}"><rect width="${SCENE_WIDTH}" height="${MASK_HEIGHT}" fill="white"/><rect x="0" y="${openTop}" width="${BUFFER_CENTER_X}" height="${MASK_HEIGHT - openTop}" fill="url(#bowden-open-gradient)"/></mask></defs>`
      : ''
    const branchOpacity = virtual ? branchFade(s) : 1
    const branchShade = Math.round(branchOpacity * 255)
    // Only the gate being left and the gate being reached change brightness; gates passed over stay dim.
    const selectionLit = (branchGate) => gateSelectionLit(s, branchGate)
    const branchMask = virtual
      ? `<defs><mask id="virtual-selection-fade" maskUnits="userSpaceOnUse" x="0" y="0" width="${SCENE_WIDTH}" height="${MASK_HEIGHT}"><rect width="${SCENE_WIDTH}" height="${MASK_HEIGHT}" fill="white"/><rect x="0" y="${virtual.joined}" width="${BUFFER_CENTER_X}" height="${MASK_HEIGHT - virtual.joined}" fill="rgb(${branchShade},${branchShade},${branchShade})"/></mask></defs>`
      : ''

    let svg = `${branchMask}<path id="extruder-body" d="M${E - 10} ${bodyTop} H${E - 18} Q${E - 20} ${bodyTop} ${E - 20} ${bodyTop + 2} V435 H${E + 20} V${bodyTop + 2} Q${E + 20} ${bodyTop} ${E + 18} ${bodyTop} H${E + 10}" fill="var(--scene-body, #edf2f6)" stroke="var(--scene-border, #96abba)"/><rect x="${E - 47}" y="375" width="94" height="58" rx="5" fill="var(--scene-heater, #c4d3df)"/><rect id="nozzle-collar" x="${E - 20}" y="433" width="40" height="2" fill="var(--scene-nozzle, #9cafbe)"/><path id="nozzle-body" d="${nozzleBody}" fill="var(--scene-nozzle, #9cafbe)"/><path id="nozzle-bore" d="${nozzleFunnel}" fill="var(--scene-tube, #edf4f8)"/><g><g${virtual ? ' mask="url(#virtual-selection-fade)"' : ''}><path id="tube" d="${path}" fill="none" stroke="none"/>${openEnd}<g${open ? ' mask="url(#bowden-open-end)"' : ''}><g${s.devices[`${s.unit}:buffer`] ? ' mask="url(#buffer-tube-gap)"' : ''}><path d="${bowdenPath}" fill="none" stroke="var(--scene-tube-border, #b1c4d2)" stroke-width="19.25"/><path d="${bowdenPath}" fill="none" stroke="var(--scene-tube, #edf4f8)" stroke-width="14.75"/></g></g><path id="nozzle-entrance" d="${nozzleEntrance}" fill="var(--scene-tube, #edf4f8)"/><path id="filament" mask="url(#bowden-end-fade)" d="${path}" fill="none" stroke="#${incomingShade(s)}" stroke-width="7"/></g></g><text ${dimensionLink('Bowden')} id="bowden-length" x="${E + 16}" y="60" text-anchor="start" fill="var(--scene-muted, #6e8190)" font-size="13">${/Uncalibrated|No fast/.test(bowdenLengthLabel(s)) ? `<tspan x="${E + 16}" y="44">Bowden</tspan><tspan x="${E + 16}" y="60">${bowdenLengthLabel(s).split(' · ')[1]}</tspan>` : bowdenLengthLabel(s)}${bowdenProgressLabel(s) ? `<tspan id="bowden-progress" x="${E + 16}" y="73" font-size="10">${bowdenProgressLabel(s)}</tspan>` : ''}</text>`
    const extruderTarget = s.extruder_target_temperature ?? view.extruderTarget
    if (Number.isFinite(extruderTarget))
      svg += `<text id="extruder-temperature" x="${E - 42}" y="426" text-anchor="start" font-size="9" fill="var(--scene-text, #304c65)" data-tooltip="Extruder target temperature">${round1(extruderTarget)}°C</text>`
    Object.assign(c, layout, {
      spoolRequests,
      dimensionLink,
      macroLink,
      nozzleDiameter,
      branchOpacity,
      selectionLit,
      svg,
    })
  }

  // Where each gate's filament parks along its own branch, and where an emptied or feeding gate's filament ends
  function branchParks(c) {
    let { end, entry, mmuOffset, s, toolheadHeight, virtual } = c
    // Where a gate's filament parks along its branch. One measured from the gate's exit sensor is past or before that
    // sensor as its distance says, an unload's and a preload's apart; any other is at the nominal place just past it
    const onExit = (reference) => reference?.endstop?.split(':').at(-1).replace(/_\d+$/, '') === 'mmu_exit'
    // The exit sensors are at the top of the branches' vertical section, or past the bend to make room for a long park
    const exitPast = virtual && exitReference(s) === 'B',
      exitY = virtual ? virtual.refs[exitReference(s)] : null
    const branchRoutes = new Map()
    const branchRoute = (x) => branchRoutes.get(x) ?? branchRoutes.set(x, measurePath(virtual.branchPath(x))).get(x)
    const heightOn = (route, y) => {
      let low = 0,
        high = route.getTotalLength()
      for (let i = 0; i < 24; i++) {
        const middle = (low + high) / 2
        if (route.getPointAtLength(middle).y > y) low = middle
        else high = middle
      }
      return low
    }
    const branchX = (gateIndex) => (virtual.branches.find((branch) => branch.gate === gateIndex) ?? virtual.active).x
    const exitPark = (gateIndex, reach) =>
      exitPast
        ? heightOn(branchRoute(branchX(gateIndex)), exitY) + reach
        : Math.min(virtual.parkDistance + 10, virtual.bottom - exitY + reach)
    // An unload's long park, for which the exit sensors moved past the bend, ends at the top of the vertical section
    const longPark = exitPast && onExit(s.encoder_reference) && s.encoder_reference.parking <= -25
    // An unload and a preload on the same side of the exit sensor share the room there in proportion: back to the top
    // of the vertical section from a sensor past the bend, or as far as the longer would be drawn alone.
    // `distanceAtY` is the route's; null where they are not both there
    const exitParks = (distanceAtY) => {
      const unload = s.encoder_reference?.parking,
        preload = s.preload_reference?.parking
      if (!virtual || !onExit(s.encoder_reference) || !onExit(s.preload_reference)) return null
      const home = distanceAtY(exitY),
        way = Math.sign(unload)
      const room =
        way < 0 && exitPast
          ? home - distanceAtY(virtual.refs.A)
          : Math.max(
              SHARED_PARK_ROOM,
              Math.abs(sensorParkReach(Math.abs(preload) > Math.abs(unload) ? preload : unload)),
            )
      const reach = sharedParkReach(unload, preload, room)
      if (reach.preload === null) return null
      const place = (offset) =>
        exitPast ? home + way * offset : Math.min(virtual.parkDistance + 10, home + way * offset)
      return { unload: place(reach.unload), preload: place(reach.preload) }
    }
    const onBranch = (gateIndex) => (y) => heightOn(branchRoute(branchX(gateIndex)), y)
    const unloadPark = (gateIndex) =>
      !virtual || !onExit(s.encoder_reference)
        ? null
        : (exitParks(onBranch(gateIndex))?.unload ??
          (s.encoder_reference.parking >= 0
            ? null
            : longPark
              ? virtual.bottom - virtual.refs.A
              : exitPark(gateIndex, sensorParkReach(s.encoder_reference.parking))))
    const preloadBefore = (gateIndex) =>
      !virtual || !onExit(s.preload_reference)
        ? null
        : onExit(s.encoder_reference) && s.preload_reference.parking !== s.encoder_reference.parking
          ? (exitParks(onBranch(gateIndex))?.preload ??
            exitPark(
              gateIndex,
              preloadReach(
                s.preload_reference.parking,
                s.encoder_reference.parking,
                longPark ? heightOn(branchRoute(branchX(gateIndex)), exitY) - unloadPark(gateIndex) : undefined,
              ),
            ))
          : s.preload_reference.parking < 0
            ? exitPark(gateIndex, -8)
            : null
    const parkAt = (gateIndex) =>
      (parkedAt(s, gateIndex) === 'preload' ? preloadBefore(gateIndex) : unloadPark(gateIndex)) ?? virtual.parkDistance
    // Virtual feeds rise from the spool to the parked position; `feed` (cross-unit changes only) is the progress.
    // An emptied gate's filament is taken back in one movement, down its tube and on inside the unit, to where it
    // fades out at the spool's winding. `tip` is how far along the tube it still reaches, `front` the same place in the unit.
    const ejectTravel = virtual
      ? (gateIndex) => {
          if (s.gate_eject?.gate !== gateIndex) return null
          const spoolBottom = 549.6 + mmuOffset - spoolWindingRadius(spoolFill(s, gateIndex)) * 3.3
          const fadesAt = Math.max(SPOOL_TIP, virtual.bottom - spoolBottom)
          const from = Math.max(fadesAt, lastTip?.gate === gateIndex ? lastTip.drawn : parkAt(gateIndex))
          const tip = from - (from - fadesAt) * s.gate_eject.withdraw
          return { tip, front: Math.min(spoolBottom, virtual.bottom - Math.min(parkAt(gateIndex), tip)) }
        }
      : () => null
    const feedFront = virtual
      ? (gateIndex) => {
          const spoolBottom = 549.6 + mmuOffset - spoolWindingRadius(spoolFill(s, gateIndex)) * 3.3
          const parkEnd =
            virtual.bottom -
            parkAt(gateIndex) +
            (s.tip_shapes?.[gateIndex] === 'cone' ? toolheadHeight / (end - entry) : 0)
          return ejectTravel(gateIndex)?.front ?? spoolBottom - (spoolBottom - parkEnd) * (s.gate_feed ?? 1)
        }
      : null
    // Where each gate's parked filament ends in its branch, for the gates that have one
    const branchFronts = new Map(
      (virtual?.branches || [])
        .filter((branch) => s.gate_status?.[branch.gate] !== 0 && spoolFill(s, branch.gate) > 0)
        .map((branch) => [branch.gate, feedFront(branch.gate)]),
    )
    Object.assign(c, {
      branchFronts,
      parkAt,
      feedFront,
      branchRoute,
      ejectTravel,
      exitParks,
      exitPast,
      exitY,
      heightOn,
      longPark,
      onExit,
      preloadBefore,
    })
  }

  // The unit's sensors, the encoder and the scanners, each at its place on the path
  function pathSensors(c) {
    let {
      branchRoute,
      descentX,
      exitPast,
      exitY,
      gate,
      hardwareOffset,
      heightOn,
      mmuDistanceAtY,
      mmuOffset,
      pathDistance,
      s,
      tube,
      virtual,
    } = c
    const unitSensors = Object.entries(s.sensors).filter(([name]) => {
      if (name === `${s.unit}:mmu_gear_touch`) return true
      if (s.active_sensors && !(virtual && /^mmu_(entry|exit)(?:_\d+)?$/.test(sensorName(name))))
        return s.active_sensors.includes(name)
      if (s.unit_sensors && !s.unit_sensors.includes(name)) return false
      const gateSuffix = sensorName(name).match(/^mmu_.*_(\d+)$/)
      return (
        !gateSuffix ||
        (virtual
          ? virtual.branches.some((branch) => branch.gate === Number(gateSuffix[1]))
          : Number(gateSuffix[1]) === s.gate)
      )
    })
    const isTouchSensor = (name) => /(?:^|:)mmu_gear_touch(?:_\d+)?$/.test(name)
    const encoderAnchor = encoderReference(s, unitSensors)
    // The height of each device on the path: a merged selector's are at the path's reference places, a linear one's
    // in a stack that opens out for long offsets, with a scanner in its one lane at the top of the straight run
    const gateSlots = virtual
      ? Object.fromEntries(
          Object.entries(mergedDevicePositions(s, unitSensors)).map(([key, place]) => [key, virtual.refs[place]]),
        )
      : {
          ...Object.fromEntries(
            Object.entries(gateDevicePositions(s, unitSensors)).map(([key, value]) => [
              key,
              value + 100 + hardwareOffset,
            ]),
          ),
          ...(td1Scanner(s, gate) ? { td1: TD1_TOP } : {}),
        }
    // Sensors are drawn on the tip's schematic scale (`schematic`), which is known once the tip is placed; the scale
    // itself is built from plain positions
    const sensorPoint = (name, device, schematic = false) => {
      if (isTouchSensor(name)) return { x: E, y: 420 }
      const point = tube.getPointAtLength((schematic ? c.schematicDistance : pathDistance)(device.position))
      const short = name.split(':').at(-1)
      const branchSensor = short.match(/^mmu_(entry|exit)(?:_(\d+))?$/)
      if (virtual && branchSensor) {
        const sensorGate = branchSensor[2] === undefined ? gate : Number(branchSensor[2])
        const branch = virtual.branches.find((item) => item.gate === sensorGate)
        if (branch && branchSensor[1] === 'entry') return { x: branch.x, y: ENTRY_Y + hardwareOffset }
        if (branch)
          return exitPast
            ? { x: branchRoute(branch.x).getPointAtLength(heightOn(branchRoute(branch.x), exitY)).x, y: exitY }
            : { x: branch.x, y: exitY }
      }
      if (/^mmu_entry(?:_\d+)?$/.test(short)) {
        point.y = ENTRY_Y + hardwareOffset
        point.x = descentX(point.y)
      }
      if (/^mmu_exit(?:_\d+)?$/.test(short)) {
        point.y = gateSlots.exit
        point.x = descentX(point.y)
      }
      if (short === 'mmu_shared_exit') {
        point.y = gateSlots.sharedExit
        point.x = descentX(point.y)
      }
      return point
    }
    const exitSensor = unitSensors.find(
      ([name, d]) => Number.isFinite(d.position) && ['mmu_exit', `mmu_exit_${gate}`].includes(sensorName(name)),
    )
    const entrySensor = unitSensors.find(
      ([name, d]) => Number.isFinite(d.position) && ['mmu_entry', `mmu_entry_${gate}`].includes(sensorName(name)),
    )
    const sharedSensor = unitSensors.find(
      ([name, d]) => Number.isFinite(d.position) && sensorName(name) === 'mmu_shared_exit',
    )
    const isBufferSensor = (name) => /(?:^|:)filament_(compression|tension)$/.test(name)
    const sensorFill = (state) => (state === true ? '#399b64' : state === false ? '#fff' : '#9ba5ae')
    const encoderPoint = () => {
      const y = gateSlots.encoder ?? 360 + hardwareOffset
      return { x: descentX(y), y }
    }
    // Scanners on the path: the selected gate's on the Bowden, and on a virtual selector each gate's own on its branch.
    // Each is turned to sit across its tube
    const across = (route, distance) => {
      const a = route.getPointAtLength(distance - 4),
        b = route.getPointAtLength(distance + 4)
      return (Math.atan2(b.x - a.x, a.y - b.y) * 180) / Math.PI
    }
    const scanners = []
    if (Number.isFinite(gateSlots.td1)) {
      const distance = mmuDistanceAtY(gateSlots.td1)
      scanners.push({
        scanner: td1Scanner(s, gate),
        ...tube.getPointAtLength(distance),
        y: gateSlots.td1,
        angle: across(tube, distance),
        side: virtual ? 1 : -1,
      })
    }
    if (virtual)
      for (const branch of virtual.branches) {
        const scanner = td1Scanner(s, branch.gate)
        if (!scanner || scanner.shared) continue
        // halfway from the top of the gears to the lower exit sensor's place
        const route = measurePath(virtual.branchPath(branch.x, 470 + mmuOffset)),
          distance = heightOn(route, (GEAR_Y + hardwareOffset - GEAR_RADIUS + virtual.refs.A) / 2)
        const point = route.getPointAtLength(distance)
        scanners.push({
          scanner,
          x: point.x,
          y: point.y,
          angle: across(route, distance),
          side: -1,
          branch: true,
          label: false,
        })
      }
    // The gates' own scanners share one name, right of the last tube, with the selected gate's TD where it has a scanner
    const own = scanners.find((place) => place.branch && place.scanner.gate === gate)
    const scannerLabel = own
      ? `<g data-part="td1-label" font-size="10">${td1Label(virtual.branches.at(-1).x + 20, own.y, 1, own.scanner.td)}</g>`
      : ''
    Object.assign(c, {
      unitSensors,
      isTouchSensor,
      encoderAnchor,
      sensorPoint,
      isBufferSensor,
      sensorFill,
      encoderPoint,
      scanners,
      scannerLabel,
      entrySensor,
      exitSensor,
      sharedSensor,
    })
  }

  // How a position within the gate is drawn, wherever the tip is: the tip and the parking dimensions both use it
  function gateScales(c) {
    let {
      e,
      encoderAnchor,
      encoderPoint,
      entry,
      entrySensor,
      events,
      exitParks,
      exitSensor,
      exitY,
      gate,
      hardwareOffset,
      heightOn,
      longPark,
      mmuDistanceAtY,
      onExit,
      parkAt,
      pathDistance,
      preloadBefore,
      s,
      sensorEntry,
      sensorPoint,
      sharedSensor,
      unitSensors,
      virtual,
    } = c
    const homeEndstop = s.encoder_reference?.endstop?.split(':').at(-1)
    const homeSensor =
      homeEndstop === 'encoder'
        ? null
        : unitSensors.find(
            ([name, d]) =>
              Number.isFinite(d.position) && [homeEndstop, `${homeEndstop}_${gate}`].includes(sensorName(name)),
          )
    let gateScale = null,
      encoderPark = null
    // No bowden move: the gates home on the extruder sensor, and park back from it in their own branches
    const directFeed = Boolean(
      virtual && s.no_bowden_move && homeEndstop === 'extruder' && s.encoder_reference.parking < 0,
    )
    // Its park is up the branch, short of where the gates merge. Where a preload parks at another distance, the longer
    // is just above the gears and the shorter between the two places in proportion
    const directParkY = (kind) => {
      const near = virtual.hub + (virtual.shoulder - virtual.hub) * 0.3,
        back = virtual.bottom - virtual.parkDistance
      if (samePreload === null) return near
      const reach = sharedParkReach(s.encoder_reference.parking, samePreload, back - near)
      return reach.preload === null
        ? (kind === 'preload') === samePreload < s.encoder_reference.parking
          ? back
          : near
        : near + (kind === 'preload' ? reach.preload : reach.unload)
    }
    // A preload that homes where an unload does, but parks at its own distance
    const samePreload =
      s.preload_reference &&
      s.preload_reference.endstop?.split(':').at(-1).replace(/_\d+$/, '') === homeEndstop?.replace(/_\d+$/, '') &&
      s.preload_reference.parking !== s.encoder_reference.parking
        ? s.preload_reference.parking
        : null
    // On a merged selector a park back from the shared exit or the encoder is drawn past the gate's bend, or between
    // the two sensors of a gate with its own exit sensor; a preload homing there too shares that room in proportion.
    // `distanceAtY` is the route's; null for a park that is not one of these
    const backHomeY =
      !virtual || !(s.encoder_reference?.parking < 0)
        ? null
        : homeEndstop === 'encoder'
          ? encoderPoint().y
          : homeEndstop === 'mmu_shared_exit' && sharedSensor
            ? sensorPoint(...sharedSensor).y
            : null
    const backPark = (distanceAtY, kind) => {
      if (backHomeY === null) return null
      const home = distanceAtY(backHomeY)
      const reach = sharedParkReach(
        s.encoder_reference.parking,
        samePreload,
        home - distanceAtY(unloadedParkY ?? virtual.refs.B),
      )
      return kind === 'preload' ? (reach.preload === null ? null : home - reach.preload) : home - reach.unload
    }
    // A preload past a gate's own exit sensor, where an unload parks back from a sensor further on, has the room up to
    // that park: it is drawn on the unload's scale, short of where the unload's park ends
    const forwardPreload = (distanceAtY) => {
      if (backHomeY === null || !exitSensor || !onExit(s.preload_reference) || !(s.preload_reference.parking > 0))
        return null
      const home = distanceAtY(exitY),
        park = backPark(distanceAtY, 'gate')
      const reach =
        ((distanceAtY(backHomeY) - park) * s.preload_reference.parking) / Math.abs(s.encoder_reference.parking)
      return home + Math.max(8, Math.min(park - 5 - home, reach))
    }
    if (homeEndstop === 'encoder' && virtual) {
      gateScale = (position) =>
        switchFilamentDistance(
          position,
          s.layout.mmu_encoder,
          s.encoder_reference.parking,
          sensorEntry,
          mmuDistanceAtY(encoderPoint().y),
          pathDistance,
          null,
          backPark(mmuDistanceAtY, 'gate'),
          null,
          null,
          samePreload,
          backPark(mmuDistanceAtY, 'preload'),
        )
    } else if (homeEndstop === 'encoder') {
      // Encoder loading keeps one reference across START OF BOWDEN bookkeeping. The Live view has no events to find it in
      // from: where this gate's filament is parked, which a preload on the encoder leaves at its own distance
      const preloaded = parkedAt(s, gate) === 'preload' && s.preload_reference.endstop?.split(':').at(-1) === 'encoder'
      const parked =
        c.viewMode === 'live'
          ? parkedAnchor(s, preloaded ? s.preload_reference.parking : s.encoder_reference.parking)
          : null
      // Parks are drawn between the encoder and a little above the gears, however long the parking distance
      const room = mmuDistanceAtY(encoderPoint().y) - mmuDistanceAtY(GEAR_Y + hardwareOffset - 24)
      // and a preload and an unload that park at different distances share it in proportion, the longer where it would be alone
      const parks = [s.encoder_reference.parking, ...(samePreload === null ? [] : [samePreload])]
      const parkOffset = (distance) => {
        const other =
          parks.length > 1 ? parks.find((_, index) => Math.abs(parks[1 - index] - distance) < 1e-6) : undefined
        const reach =
          other === undefined
            ? null
            : sharedParkReach(
                distance,
                other,
                encoderParkOffset(Math.abs(other) > Math.abs(distance) ? other : distance, room),
              )
        return reach && reach.preload !== null
          ? reach.unload
          : separatedPark(encoderParkOffset(distance, room), distance, other, encoderParkOffset(other, room))
      }
      encoderPark = (distance) => mmuDistanceAtY(encoderPoint().y) - parkOffset(distance)
      gateScale = (position) =>
        encoderFilamentDistance(
          events,
          e,
          s,
          position,
          pathDistance,
          mmuDistanceAtY(encoderPoint().y),
          parked,
          parkOffset,
        )
    } else if (homeSensor && directFeed) {
      const home = homeSensor[1].position
      gateScale = (position) =>
        directFeedDistance(
          position,
          home,
          s.encoder_reference.parking,
          entry,
          pathDistance(home),
          mmuDistanceAtY(directParkY('gate')),
          pathDistance,
          samePreload,
          samePreload === null ? null : mmuDistanceAtY(directParkY('preload')),
        )
    } else if (homeSensor) {
      const sensor = homeSensor,
        endstop = homeEndstop
      gateScale = (position) =>
        switchFilamentDistance(
          position,
          sensor[1].position,
          s.encoder_reference?.parking || 0,
          sensorEntry,
          mmuDistanceAtY(sensorPoint(...sensor).y),
          pathDistance,
          encoderAnchor?.name === sensor[0] && s.devices?.[`${s.unit}:encoder`]
            ? { position: sensor[1].position + encoderAnchor.offset, distance: mmuDistanceAtY(encoderPoint().y) }
            : null,
          backPark(mmuDistanceAtY, 'gate') ??
            (endstop === 'mmu_exit' ? exitParks(mmuDistanceAtY)?.unload : null) ??
            (longPark ? mmuDistanceAtY(virtual.refs.A) : null),
          exitSensor &&
            exitSensor !== sensor &&
            s.preload_reference?.endstop?.split(':').at(-1).replace(/_\d+$/, '') === 'mmu_exit'
            ? {
                position: preloadPark(s, sensor[1].position, exitSensor[1].position),
                distance: virtual
                  ? (forwardPreload(mmuDistanceAtY) ?? preloadBefore(gate) ?? virtual.parkDistance)
                  : mmuDistanceAtY(sensorPoint(...exitSensor).y) + Math.sign(s.preload_reference.parking) * 8,
                sensor: {
                  position: preloadPark(s, sensor[1].position, exitSensor[1].position) - s.preload_reference.parking,
                  distance: mmuDistanceAtY(sensorPoint(...exitSensor).y),
                },
              }
            : null,
          entrySensor
            ? { position: entrySensor[1].position, distance: mmuDistanceAtY(sensorPoint(...entrySensor).y) }
            : null,
          samePreload,
          backPark(mmuDistanceAtY, 'preload') ??
            (endstop === 'mmu_exit' ? (exitParks(mmuDistanceAtY)?.preload ?? null) : null),
        )
    }
    // A gate that homes on the shared exit parks an unloaded filament between its own exit sensor and the shared one
    const unloadedParkY =
      virtual &&
      exitSensor &&
      sharedSensor &&
      s.encoder_reference?.endstop?.split(':').at(-1) === 'mmu_shared_exit' &&
      s.encoder_reference.parking < 0
        ? (sensorPoint(...exitSensor).y + sensorPoint(...sharedSensor).y) / 2
        : null
    // How far along its own branch an unselected gate's parked filament reaches
    const parkReach = (gateIndex, route) =>
      directFeed && s.gate_feed === undefined
        ? heightOn(route, directParkY(parkedAt(s, gateIndex)))
        : s.gate_feed === undefined && backPark((y) => heightOn(route, y), parkedAt(s, gateIndex)) !== null
          ? backPark((y) => heightOn(route, y), parkedAt(s, gateIndex))
          : s.gate_feed === undefined &&
              parkedAt(s, gateIndex) === 'preload' &&
              forwardPreload((y) => heightOn(route, y)) !== null
            ? forwardPreload((y) => heightOn(route, y))
            : unloadedParkY !== null && s.gate_feed === undefined && parkedAt(s, gateIndex) === 'gate'
              ? heightOn(route, unloadedParkY)
              : parkAt(gateIndex)
    const homeAt = homeEndstop === 'encoder' ? s.layout.mmu_encoder : homeSensor?.[1].position
    const homeDrawn =
      homeEndstop === 'encoder'
        ? mmuDistanceAtY(encoderPoint().y)
        : homeSensor
          ? mmuDistanceAtY(sensorPoint(...homeSensor).y)
          : null
    const pastHome = (position) =>
      homeDrawn !== null && Number.isFinite(homeAt)
        ? pastHomeDistance(
            position,
            homeAt,
            homeDrawn,
            pathDistance,
            homeEndstop === 'encoder' ? s.layout.extruder_entry : null,
          )
        : c.schematicDistance(position)
    Object.assign(c, { directFeed, pastHome, gateScale, encoderPark, homeSensor, homeEndstop, parkReach, homeAt })
  }

  // The selected gate's tip as drawn: on the gate's scale, held by the sensors, carried through a move and withdrawn
  function selectedTip(c) {
    let {
      branchOpacity,
      e,
      ejectTravel,
      end,
      entry,
      gate,
      gateScale,
      homeAt,
      homeEndstop,
      isBufferSensor,
      isTouchSensor,
      length,
      mmuDistanceAtY,
      pathDistance,
      playing,
      s,
      sensorPoint,
      tipAtPathDistance,
      tipScale,
      unitSensors,
      virtual,
    } = c
    let tip = s.visual_tips?.[gate] ?? s.tips[gate] ?? -1000
    // The schematic Bowden scale ends at the extruder sensor: beyond it positions use the toolhead's own scale, so the
    // sensor and the extruder never move as the tip enters.
    let schematicDistance = pathDistance
    let schematicTip = null
    // Where a tip position is drawn along the path, before any sensor holds it back
    const rawTip = tip
    let drawnAt = pathDistance
    // UNKNOWN uses an illustrative endpoint between the MMU gears and its outlet.
    if (s.gate >= 0 && s.filament_pos === -1 && e.kind !== 'movement')
      tip = tipAtPathDistance(virtual ? virtual.parkDistance : 570 - 381)
    if (s.gate >= 0 && s.filament_pos >= 0 && tip < entry && gateScale) {
      tip = bladeDrawnPosition(
        tip,
        homeAt,
        s.cutters?.find((cutter) => cutter.kind === 'mmu'),
      )
      if (homeEndstop === 'encoder' && !virtual) {
        drawnAt = gateScale
        tip = tipAtPathDistance(drawnAt(tip))
      } else {
        schematicDistance = gateScale
        schematicTip = schematicDistance(tip)
        tip = tipAtPathDistance(schematicTip)
        drawnAt = schematicDistance
      }
    }
    const coneOffset = s.tip_shapes?.[gate] === 'cone' ? tipScale : 0
    // Apply recorded transitions where the drawn tip crosses, after schematic Bowden scaling.
    const displayedSensors = unitSensors.map(([name, device]) => {
      const before = e.before?.sensors[name],
        after = e.state.sensors[name]
      if (
        playing &&
        e.kind === 'movement' &&
        before &&
        after &&
        before.state !== after.state &&
        ['extruder', 'toolhead'].includes(sensorName(name))
      ) {
        return [
          name,
          { ...device, state: (schematicTip ?? pathDistance(tip)) >= schematicDistance(device.position) - 1e-6 },
        ]
      }
      return [name, device]
    })
    const presenceSensors = displayedSensors
      .filter(
        ([name, d]) =>
          (!virtual || !/_\d+$/.test(name) || Number(name.match(/_(\d+)$/)[1]) === gate) &&
          !isBufferSensor(name) &&
          !name.includes('encoder') &&
          !isTouchSensor(name) &&
          d.position !== null,
      )
      .map(([name, d]) => {
        const short = name.split(':').at(-1)
        const position =
          /^mmu_(?:entry|exit)(?:_\d+)?$/.test(short) || short === 'mmu_shared_exit'
            ? mmuDistanceAtY(sensorPoint(name, d).y)
            : schematicDistance(d.position)
        // An encoder-derived tip may differ from a sensor by the encoder's movement threshold,
        // 1.5 x resolution as in Happy Hare's movement_min(); that much is not worth a warning
        const slack = 1.5 * (s.devices?.[`${s.unit}:encoder`]?.resolution || 0)
        return {
          ...d,
          name,
          position,
          tolerance: slack ? Math.abs(pathDistance(d.position + slack) - pathDistance(d.position)) : 0,
        }
      })
    const fragments = s.retained_segment
      ? [{ start: pathDistance(s.retained_segment.start), end: pathDistance(s.retained_segment.end) }]
      : []
    const tail = s.tails[gate] === null ? null : pathDistance(s.tails[gate])
    // A tip resolved from status has already been held to the sensors; holding it again here would make it jump.
    // Parked, only the gate's own sensors are left to hold it
    const constrained = s.tip_resolved
      ? {
          tip:
            s.filament_pos === 0
              ? heldByGateSensors(schematicTip ?? pathDistance(tip), tail, presenceSensors)
              : Math.max(0, schematicTip ?? pathDistance(tip)),
          warnings: [],
        }
      : constrainFilament(schematicTip ?? pathDistance(tip), tail, presenceSensors, fragments, s.sensor_conflicts || [])
    // The animated tip runs between the two states as the toolhead sensors allow them to be shown;
    // the frame after the move shows the settled state
    const after = e.settled_state || e.state,
      moving = playing && e.kind === 'movement' && e.before?.gate === s.gate && e.state
    const from = moving ? visualTip(e.before, gate) : NaN,
      to = moving ? e.state.tips[gate] + visualTip(after, gate) - after.tips[gate] : NaN
    if (Number.isFinite(from) && Number.isFinite(to) && from !== to) {
      // A sensor's hold must not make the tip stall and then jump: carry it smoothly across the move
      const held = (position, state) =>
        constrainFilament(
          drawnAt(position),
          tail,
          presenceSensors.map((d) => ({ ...d, state: state.sensors?.[d.name]?.state ?? d.state })),
          fragments,
        ).tip
      // The move leaves from where the tip was last drawn and arrives where the settled frame will draw it
      if (moveHold?.seq !== e.seq)
        moveHold = {
          seq: e.seq,
          start: (drawnStart(lastTip, gate, from, playing.reverse) ?? held(from, e.before)) - drawnAt(from),
        }
      constrained.tip = movingTip(
        schematicTip ?? pathDistance(tip),
        clamp01((rawTip - from) / (to - from)),
        moveHold.start,
        held(after.tips[gate], after) - drawnAt(to),
      )
      // A sensor that changes during the move does so as the drawn tip reaches it
      for (const d of presenceSensors) {
        if (d.assumed || e.before.sensors?.[d.name]?.state === after.sensors?.[d.name]?.state) continue
        const shown = displayedSensors.find(([name]) => name === d.name)?.[1]
        if (shown) shown.state = constrained.tip >= d.position - 1e-6
      }
    }
    lastTip = { gate, raw: rawTip, drawn: constrained.tip }
    const focus = s.gate_focus ?? s.gate
    // Start just inside the upper spool rim; the fixed fade hides the insertion point.
    const fullTipOpacity = virtual ? 1 : (s.gate_full_opacity ?? 1)
    const slidingRack = fullTipOpacity === 0
    const spoolTip = SPOOL_TIP
    const ejecting = s.gate_eject?.gate === gate ? s.gate_eject : null
    const ejected = ejectTravel(gate)
    const retractedTip = ejected
      ? Math.min(constrained.tip, ejected.tip)
      : constrained.tip +
        (Math.min(constrained.tip, spoolTip) - constrained.tip) *
          Math.max(
            ejecting?.withdraw || 0,
            virtual ? (s.gate_feed === undefined ? 0 : 1 - s.gate_feed) : s.gate_retraction || 0,
          )
    const emptyGate = s.gate >= 0 && s.gate_status?.[gate] === 0 && s.filament_pos === 0
    if (emptyGate) constrained.warnings = []
    const selectedTip = withdrawnTip(gate, retractedTip, emptyGate, spoolTip, isBypass(s, gate))
    tip = tipAtPathDistance(selectedTip)
    const ejectFade = ejecting ? 1 - ejecting.fade : 1 // The filament goes with its spool
    const shapedTipOpacity =
      ejectFade *
      fullTipOpacity *
      (virtual && selectedTip < virtual.distanceAtY(virtual.hub) ? branchOpacity : 1) *
      clamp01((selectedTip - (570 - 502)) / 28)
    // A cone coming through the melt is brought on until it sits wholly in the nozzle
    // (a tip that is melting into the nozzle is drawn as a cone too, whatever shape it came with)
    const coneLead = tipScale * coneSeat(tip, end, s.filament?.residual_mm || 0),
      bodyLead = coneOffset ? coneLead : 0
    const start = s.tails[gate] === null ? 0 : pathDistance(s.tails[gate]),
      stop = Math.max(0, selectedTip - coneOffset + bodyLead)
    const filamentDash = `0 ${start} ${Math.max(0, stop - start)} ${length + 1}`
    Object.assign(c, {
      coneLead,
      bodyLead,
      filamentDash,
      tip,
      coneOffset,
      displayedSensors,
      presenceSensors,
      constrained,
      focus,
      fullTipOpacity,
      slidingRack,
      selectedTip,
      shapedTipOpacity,
      schematicDistance,
    })
  }

  // The rack of units: enclosures, spools, gate pills and the scroll arrows
  // One 24x24 glyph drawn `size` high with its top left at (x, y)
  const glyph = (path, x, y, size, attrs) =>
    `<path d="${path}" transform="translate(${x} ${y}) scale(${size / 24})" ${attrs}/>`
  // The strip under a unit's gate pills: logo, display name, then temperature, humidity and the heater or drying state.
  // `reader` is the room the shared NFC reader takes at the right, centered on the strip's height; `fit` is what a
  // narrow strip keeps (`footerFit`)
  // The name's line: level with the middle of the logo where there are no readings under it
  const footerNameRow = (info, fit) => ((fit.text && (info.humidity || info.temperature)) || fit.heater ? 15 : 23)
  function unitFooter(info, left, right, top, dark, fit, showName, reader = 0, details = null) {
    const showLogo = fit.logo
    showName = showName && fit.text
    const logo = unitLogo(info.vendor, dark),
      size = logo.square ? 30 : 38
    const logoLeft = left + 10,
      textLeft = logoLeft + (showLogo ? 38 + 10 : 2),
      row = top + (showName || reader ? 33 : 23),
      nameRow = top + footerNameRow(info, fit),
      id = `unit-footer-${escape(info.name)}`
    let svg = `<defs><clipPath id="${id}"><rect x="${left}" y="${top}" width="${right - left - 8}" height="46"/></clipPath></defs><g data-part="unit-footer" data-unit="${escape(info.name)}"${details ? ` data-tooltip="${escape(details)}"` : ''} clip-path="url(#${id})" font-size="11" fill="var(--scene-text, #304c65)">`
    // A strip that has given something up says it all on hover, anywhere along it
    if (details) svg += `<rect x="${left}" y="${top}" width="${right - left}" height="46" fill="transparent"/>`
    const climate = (fit.text && (info.humidity || info.temperature)) || (fit.heater && info.heaterIcon)
    if (showLogo) {
      svg += glyph(
        logo.path,
        logoLeft + (38 - size) / 2,
        top + 4 + (38 - size) / 2,
        size,
        'data-part="unit-logo" fill="var(--scene-text, #304c65)" opacity=".7"',
      )
      // A hairline between the logo and the text, fading out at both ends
      const x = logoLeft + 38 + 5
      if (showName || climate)
        svg += `<defs><linearGradient id="${id}-rule" gradientUnits="userSpaceOnUse" x1="0" y1="${top + 3}" x2="0" y2="${top + 43}"><stop stop-color="var(--scene-border, #96abba)" stop-opacity="0"/><stop offset=".3" stop-color="var(--scene-border, #96abba)" stop-opacity=".8"/><stop offset=".7" stop-color="var(--scene-border, #96abba)" stop-opacity=".8"/><stop offset="1" stop-color="var(--scene-border, #96abba)" stop-opacity="0"/></linearGradient></defs><rect data-part="unit-logo-rule" x="${x - 0.4}" y="${top + 3}" width=".8" height="40" fill="url(#${id}-rule)"/>`
    }
    if (showName) {
      const clip = reader
        ? `<defs><clipPath id="${id}-name"><rect x="${left}" y="${top}" width="${right - 10 - reader - 8 - left}" height="46"/></clipPath></defs>`
        : ''
      svg += `${clip}<text data-part="unit-name"${reader ? ` clip-path="url(#${id}-name)"` : ''} x="${textLeft}" y="${nameRow}" dominant-baseline="middle">${escape(info.display_name)}</text>`
    }
    const tooltip = info.tooltip && !details ? ` data-tooltip="${escape(info.tooltip)}"` : ''
    svg += `<g data-part="unit-climate"${tooltip} font-size="10">`
    let x = textLeft
    const end = right - 10 - (reader ? reader + 8 : 0),
      icons = fit.icons
    for (const [text, icon, color] of [
      [info.temperature, ICONS.thermometer, '#ff5722'],
      [info.humidity, ICONS.water, '#2196f3'],
    ]) {
      if (!text || !fit.text) continue
      if (icons) {
        svg += glyph(icon, x - 2, row - 6.5, 13, `fill="${color}"`)
        x += CLIMATE.icon
      }
      svg += `<text x="${x}" y="${row}" dominant-baseline="middle">${escape(text)}</text>`
      x += text.length * CLIMATE.character + CLIMATE.gap
    }
    if (fit.heater) {
      const text = info.heater || ''
      if (text) svg += `<text x="${end}" y="${row}" text-anchor="end" dominant-baseline="middle">${escape(text)}</text>`
      svg += glyph(
        ICONS[info.heaterIcon],
        end - text.length * CLIMATE.character - (text ? CLIMATE.heaterIcon : 16),
        row - 8,
        16,
        'data-part="unit-heater" fill="#f44336"',
      )
    }
    return svg + '</g></g>'
  }

  function rack(c) {
    let { s, spoolRequests, unitGates, displayGates, mmuOffset, virtual, selectionLit, svg, feedFront, focus } = c
    let rackArrows = '',
      rackFade = null,
      bowdenReach = 1,
      enclosurePaths = '',
      enclosure = ''
    // The filament ends inside the unit fade first, before the Bowden itself.
    const endReach = () => clamp01((bowdenReach - 0.7) / 0.3)
    if (s.tips.length) {
      const spoolViewAngle = (settings.spoolAngle * Math.PI) / 180
      const focusGate = s.gate >= 0 ? focus : displayGates[0]
      // Every unit sits side by side on one rack that slides to keep the selected spool under the Bowden exit.
      const layouts = (
        s.unit_layouts?.length ? s.unit_layouts : [{ name: s.unit, gates: unitGates, selector_type: s.selector_type }]
      ).map((layout) => (layout.name === (s.rack_unit ?? s.unit) ? { ...layout, gates: displayGates } : layout))
      // A change of gate takes the rack with it, whatever was open over it
      // One that starts with the rack scrolled by hand slides straight from where it is
      const sliding = s.gate_slide !== undefined
      if (!sliding) rackSlideStart = null
      else if (!rackSliding && rackTween?.value && !c.playing?.reverse && rackShift !== null) {
        rackSlideStart = rackShift
        rackSlideHidden = bowdenDetached
        rackTween = null
      }
      rackSliding = sliding
      if (s.gate !== rackGate || sliding) {
        rackGate = s.gate
        rackManualShift = 0
        rackMoved?.()
      }
      // The scene reaches the panel edges: it bleeds into the card padding, at the same scale.
      const sceneWidth = settings.width,
        bleed = sceneWidth > 2 * rackBleedPx ? (rackBleedPx * SCENE_WIDTH) / (sceneWidth - 2 * rackBleedPx) : 0
      const rackOptions = {
        focus: focusGate,
        spacing: settings.spoolSpacing,
        angle: spoolViewAngle,
        bleed,
        fullOpacity: s.gate_full_opacity ?? 1,
        slide: sliding
          ? {
              from: s.gate_from,
              to: s.gate_to,
              t: s.gate_slide,
              start: rackSlideStart,
              hidden: rackSlideHidden,
              progress: s.gate_progress,
            }
          : null,
      }
      const targetGrid = rackGrid(layouts, { ...rackOptions, manual: rackManualShift })
      rackManualShift = targetGrid.manual
      // The arrows scroll with a short ease instead of jumping.
      const reducedMotion = settings.reducedMotion
      rackTween = tweenTo(reducedMotion ? null : rackTween, rackManualShift, animationNow(), rackScrollTime)
      if (!rackTween.done) draw()
      const grid =
        rackTween.value === rackManualShift
          ? targetGrid
          : rackGrid(layouts, { ...rackOptions, manual: rackTween.value })
      rackShift = grid.shift
      ;({ detached: bowdenDetached, reach: bowdenReach } = bowdenAttachment(
        bowdenDetached,
        grid.reach,
        grid.manual,
        rackOptions.spacing,
        s.gate_slide !== undefined,
      ))
      const visible = grid.lanes
        .filter((lane) => lane.x > -140 && lane.x < SCENE_WIDTH + 140)
        .sort((a, b) => a.row - b.row || b.x - a.x)
      const rowSpacing = 135
      const lastRowY = Math.max(0, grid.rows - 1) * rowSpacing
      const enclosureBottom = 659 + lastRowY + mmuOffset
      host.setAttribute('viewBox', `${-bleed} 0 ${SCENE_WIDTH + 2 * bleed} ${enclosureBottom + 8}`)
      const shells = grid.units.map((unit) => {
        const enclosureLeft = unit.left,
          enclosureRight = unit.right,
          unitLastRow = (unit.rows - 1) * rowSpacing
        const glassLeft = enclosureLeft + 6,
          glassRight = enclosureRight - 6
        return {
          unit,
          enclosureLeft,
          enclosureRight,
          glassLeft,
          glassRight,
          unitLastRow,
          coverPath: `M${glassLeft} ${585 + mmuOffset} V${510 + mmuOffset} Q${glassLeft} ${470 + mmuOffset} ${glassLeft + 40} ${470 + mmuOffset} H${glassRight - 40} Q${glassRight} ${470 + mmuOffset} ${glassRight} ${510 + mmuOffset} V${585 + mmuOffset} Z`,
          lowerHousingPath: unitLastRow
            ? `M${enclosureLeft} ${580 + mmuOffset} Q${enclosureLeft} ${575 + mmuOffset} ${enclosureLeft + 5} ${575 + mmuOffset} H${enclosureRight - 5} Q${enclosureRight} ${575 + mmuOffset} ${enclosureRight} ${580 + mmuOffset} V${585 + unitLastRow + mmuOffset} H${enclosureLeft} Z`
            : '',
        }
      })
      const coverPath = shells.map((shell) => shell.coverPath).join('')
      // A bypass of its own is a spool in the open: its unit has no glass over it
      const glazed = shells.filter((shell) => shell.unit.name !== BYPASS_UNIT),
        glassPath = glazed.map((shell) => shell.coverPath).join('')
      const lowerHousingPath = shells.map((shell) => shell.lowerHousingPath).join('')
      const enclosurePath = coverPath + lowerHousingPath
      enclosurePaths = enclosurePath
      svg += `<defs><linearGradient id="spool-shelf-fade" x1="0" y1="0" x2="0" y2="1"><stop stop-color="color-mix(in srgb, var(--scene-body, #edf2f6), white 18%)"/><stop offset=".12" stop-color="var(--scene-body, #edf2f6)"/><stop offset=".65" stop-color="var(--scene-body, #edf2f6)"/><stop offset="1" stop-color="var(--scene-body, #edf2f6)" stop-opacity="0"/></linearGradient><linearGradient id="spool-glass" x1="0" y1="0" x2=".3" y2="1"><stop stop-color="white" stop-opacity=".22"/><stop offset=".12" stop-color="white" stop-opacity=".07"/><stop offset=".3" stop-color="white" stop-opacity=".02"/><stop offset="1" stop-color="black" stop-opacity=".1"/></linearGradient><linearGradient id="spool-cabinet" x1="0" y1="0" x2="0" y2="1"><stop stop-color="color-mix(in srgb, var(--scene-body, #edf2f6), white 18%)"/><stop offset=".055" stop-color="var(--scene-body, #edf2f6)"/><stop offset="1" stop-color="color-mix(in srgb, var(--scene-body, #edf2f6), black 18%)"/></linearGradient><mask id="outside-mmu" maskUnits="userSpaceOnUse" x="0" y="0" width="1200" height="2000"><rect width="1200" height="2000" fill="white"/><path d="${enclosurePath}" fill="black"/></mask><clipPath id="spool-cover-clip"><path d="${enclosurePath}"/></clipPath></defs>`
      // The enclosure goes behind the short filament fade; the glass stays above it.
      enclosure = `<path data-part="spool-enclosure" d="${glassPath + lowerHousingPath}" fill="color-mix(in srgb, var(--scene-body, #edf2f6), black 12%)"/>`
      if (settings.heatingPreview || view.unitInfo?.some((info) => info.heating)) {
        svg += `<defs><radialGradient id="mmu-heating-glow" cx=".5" cy=".9" r=".85"><stop stop-color="#ffbd59" stop-opacity=".65"/><stop offset=".45" stop-color="#ef8d27" stop-opacity=".3"/><stop offset="1" stop-color="#e87516" stop-opacity="0"/></radialGradient></defs><g data-part="heating-preview" clip-path="url(#spool-cover-clip)" pointer-events="none">`
        for (const { unit, glassLeft, glassRight } of shells)
          for (let row = 0; row < unit.rows; row++) {
            const lanes = grid.lanes
              .filter((lane) => lane.unit === unit.name && lane.row === row)
              .sort((a, b) => a.x - b.x)
            const heat = view.unitInfo?.find((info) => info.name === unit.name)
            const regions = heat?.heatingGates
              ? lanes.map((lane, i) => ({
                  heating: heat.heatingGates.includes(lane.index),
                  left: i ? (lanes[i - 1].x + lane.x) / 2 : glassLeft,
                  right: i < lanes.length - 1 ? (lane.x + lanes[i + 1].x) / 2 : glassRight,
                }))
              : [{ left: glassLeft, right: glassRight, heating: Boolean(heat?.heating) }]
            for (const region of regions.filter((r) => settings.heatingPreview || r.heating))
              svg += `<rect data-part="heating-glow" x="${region.left}" y="${470 + mmuOffset + row * rowSpacing}" width="${region.right - region.left}" height="105" fill="url(#mmu-heating-glow)"/>`
          }
        svg += '</g>'
      }
      svg +=
        '<defs><filter id="spool-separation-shadow" x="-30%" y="-20%" width="160%" height="145%"><feDropShadow dx="1.2" dy=".8" stdDeviation=".6" flood-color="#000" flood-opacity=".65"/></filter></defs><g id="espooler-indicators" clip-path="url(#spool-cover-clip)">'
      const spoolStyle = settings.spoolStyle
      const spoolDepth = 34 / 3,
        spoolScale = 3.3

      for (const { index, x: laneX, row, lift } of visible) {
        const operation = s.espoolers?.[index]
        const active = espoolerActive(operation)
        // Offset the winding slightly left of the filament lane.
        const x = laneX - (spoolDepth * Math.sin(spoolViewAngle) * spoolScale) / 2
        const y = 549.6 + row * rowSpacing - lift + mmuOffset
        const color = s.gate_colors[index] || DEFAULT_COLOR
        const percent = spoolFill(s, index)
        const branch = virtual?.branches.find((branch) => branch.gate === index)
        if (branch && percent > 0 && s.gate_status?.[index] !== 0) {
          const top = 470 + mmuOffset,
            bottom = y - spoolWindingRadius(percent) * spoolScale,
            feedTop = Math.min(bottom, Math.max(top, feedFront(index)))
          const opacity =
            (0.2 + 0.3 * selectionLit(index)) * endReach() * (s.gate_eject?.gate === index ? 1 - s.gate_eject.fade : 1)
          svg += `<defs><linearGradient id="spool-feed-fade-${index}" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="${top}" y2="${bottom}"><stop stop-color="#${gateShade(s, index)}" stop-opacity="${opacity}"/><stop offset="1" stop-color="#${gateShade(s, index)}" stop-opacity="0"/></linearGradient></defs><path data-part="virtual-spool-feed" data-gate="${index}" d="M${branch.x} ${feedTop} V${bottom}" stroke="url(#spool-feed-fade-${index})" stroke-width="7" fill="none"/>`
        }
        const knownWeight = Number.isFinite(s.spool_percentages?.[index])
        const title = spoolTooltip(s, index)
        const shelfY = 575 + row * rowSpacing + mmuOffset
        svg += `<defs><linearGradient id="spool-shelf-edge-${index}" gradientUnits="userSpaceOnUse" x1="0" y1="${shelfY - 3}" x2="0" y2="${shelfY}"><stop stop-color="white"/><stop offset="1" stop-color="black"/></linearGradient><mask id="spool-shelf-mask-${index}" maskUnits="userSpaceOnUse" x="${x - 80}" y="${y - 70}" width="160" height="150"><rect x="${x - 80}" y="${y - 70}" width="160" height="150" fill="url(#spool-shelf-edge-${index})"/></mask></defs><g mask="url(#spool-shelf-mask-${index})">`
        svg += `<g data-part="espooler" data-gate="${index}"${isBypass(s, index) ? ' data-bypass' : s.gate_map?.spool_id?.[index] > 0 ? ` data-spool-id="${s.gate_map.spool_id[index]}"` : ''} data-active="${active}" data-fill-percent="${percent}" data-tooltip="${escape(title)}" transform="translate(${x} ${y}) scale(${spoolScale})" filter="url(#spool-separation-shadow)">`
        spoolRequests.set(index, {
          idPrefix: `gate-${index}`,
          style: spoolStyle,
          color: translucent(color, s.gate_color_alpha?.[index]),
          fillPercent: percent,
          showFillPercent: knownWeight,
          windingOpacity: s.gate_eject?.gate === index ? 1 - s.gate_eject.fade : 1,
          shadowStyle: settings.spoolRealism ? 'blur' : 'crisp',
          windingLines: settings.spoolRealism,
          viewAngle: spoolViewAngle,
          ...spoolMotion(index, operation),
          glow: index === s.gate ? Math.max(0, 1 - Math.abs(index - focus)) : 0,
          // The tag's mark only where the gate has a reader of its own to read it
          tag: Boolean(view.unitInfo?.some((info) => info.nfcGates?.includes(index))),
        })
        svg += '</g></g>'
      }
      svg += '</g>'
      let glassDividers = ''
      for (const { unit } of shells)
        for (let row = 0; s.has_per_gate_heaters && unit.name === s.unit && row < unit.rows; row++) {
          const lanes = grid.lanes
            .filter((lane) => lane.unit === unit.name && lane.row === row)
            .sort((a, b) => a.x - b.x)
          const top = 470 + mmuOffset + row * rowSpacing,
            bottom = 575 + mmuOffset + row * rowSpacing
          for (let i = 1; i < lanes.length; i++) {
            const x = (lanes[i - 1].x + lanes[i].x) / 2
            const perspective = Math.max(0, Math.cos(spoolViewAngle) / Math.cos((74 * Math.PI) / 180))
            const shift = 10 * perspective,
              bend = 18 * perspective
            const divider =
              perspective < 0.001
                ? `M${x} ${top} V${bottom}`
                : `M${x} ${top} C${x + shift * 0.55} ${top + bend * 0.3} ${x + shift} ${top + bend * 0.5} ${x + shift} ${top + bend} V${bottom}`
            glassDividers += `<defs><filter id="spool-divider-blur-${row}-${i}" filterUnits="userSpaceOnUse" x="${x - 8}" y="${top - 5}" width="${shift + 16}" height="${bottom - top + 10}"><feGaussianBlur stdDeviation="1.3"/></filter></defs><g data-part="spool-glass-divider"><path data-part="spool-divider-shadow" d="${divider}" transform="translate(-2.2 0)" fill="none" stroke="black" stroke-opacity=".2" stroke-width="3" filter="url(#spool-divider-blur-${row}-${i})"/><path d="${divider}" fill="none" stroke="black" stroke-opacity=".17" stroke-width="2"/><path d="${divider}" transform="translate(.9 0)" fill="none" stroke="white" stroke-opacity=".18" stroke-width="1.1"/></g>`
          }
        }
      glassDividers = `<g clip-path="url(#spool-cover-clip)" pointer-events="none">${glassDividers}</g>`
      const glassDefs = `<defs><filter id="spool-glass-soften" x="-5%" y="-25%" width="110%" height="150%"><feGaussianBlur stdDeviation=".7"/></filter><linearGradient id="spool-glass-reflection"><stop stop-color="white" stop-opacity="0"/><stop offset=".15" stop-color="white" stop-opacity=".25"/><stop offset=".55" stop-color="white" stop-opacity=".08"/><stop offset="1" stop-color="white" stop-opacity="0"/></linearGradient></defs>`
      const glassHighlight =
        glassDefs +
        glazed
          .map(
            ({ glassLeft, glassRight }) =>
              `<path data-part="spool-glass-highlight" filter="url(#spool-glass-soften)" d="M${glassLeft + 4} ${510 + mmuOffset} Q${glassLeft + 4} ${474 + mmuOffset} ${glassLeft + 40} ${474 + mmuOffset} H${glassRight - 40} Q${glassRight - 4} ${474 + mmuOffset} ${glassRight - 4} ${510 + mmuOffset}" fill="none" stroke="url(#spool-glass-reflection)" stroke-width="2" stroke-linecap="round" pointer-events="none"/>`,
          )
          .join('')
      svg += `${lowerHousingPath ? `<path data-part="spool-lower-housing" d="${lowerHousingPath}" fill="none" stroke="color-mix(in srgb, var(--scene-border, #96abba), transparent 60%)" stroke-width=".6"/>` : ''}<path data-part="spool-glass-cover" d="${glassPath}" fill="url(#spool-glass)" stroke="color-mix(in srgb, var(--scene-border, #96abba), transparent 55%)" stroke-width=".8" pointer-events="none"/>${glassDividers}${glassHighlight}${shells.map(({ enclosureLeft, enclosureRight, unitLastRow }) => `<rect data-part="spool-cabinet" x="${enclosureLeft}" y="${575 + unitLastRow + mmuOffset}" width="${enclosureRight - enclosureLeft}" height="84" rx="6" fill="url(#spool-cabinet)" stroke="color-mix(in srgb, var(--scene-border, #96abba), transparent 60%)" stroke-width=".6"/>`).join('')}`
      for (const { unit, enclosureLeft, enclosureRight } of shells)
        for (let row = 0; row < unit.rows - 1; row++) {
          svg += `<rect data-part="spool-row-shelf" x="${enclosureLeft}" y="${575 + row * rowSpacing + mmuOffset}" width="${enclosureRight - enclosureLeft}" height="49" rx="5" fill="url(#spool-shelf-fade)"/>`
        }
      for (const { index, x: laneX, row } of visible) {
        const status = s.gate_status?.[index]
        const border = status === 0 ? '#858b91' : status > 0 ? '#399b64' : '#d58a30'
        // A pill is selected only while its spool is fully raised.
        const selected = index === s.gate && focus === index
        const x = laneX + 4
        const toolLabel = settings.toolNumbers ? gateToolLabel(s.gate_map?.ttg_map, index) : ''
        // A smaller badge of the gate's own kind, without its border, overlapping the gate badge's top left corner
        const toolWidth = toolLabel.length * 4.8 + 8,
          toolRight = x - 8,
          toolTop = 582 + row * rowSpacing + mmuOffset
        const toolBadge = toolLabel
          ? `<g data-part="gate-tool"><rect x="${toolRight - toolWidth}" y="${toolTop}" width="${toolWidth}" height="11" rx="5.5" fill="color-mix(in srgb, var(--scene-body, #edf2f6), black 12%)"/><text x="${toolRight - toolWidth / 2}" y="${toolTop + 5.5}" dominant-baseline="central" text-anchor="middle" font-size="8" font-weight="600" fill="var(--scene-muted, #6e8190)">${toolLabel}</text></g>`
          : ''
        // The bypass has a name where a gate has its number, and no tool of its own
        const bypass = isBypass(s, index),
          half = bypass ? 22 : 16
        svg += `<g data-part="gate-status-pill" data-gate="${index}"${bypass ? ' data-bypass' : ''} data-tooltip="${escape(bypass ? spoolTooltip(s, index) : `Gate ${index} · ${status === 0 ? 'Empty' : status > 0 ? 'Available' : 'Unknown'}`)}"><rect x="${x - half}" y="${587 + row * rowSpacing + mmuOffset}" width="${2 * half}" height="18" rx="9" fill="${selected ? '#36ca42' : 'color-mix(in srgb, var(--scene-body, #edf2f6), black 12%)'}" stroke="${border}" stroke-width="2"/><text x="${x}" y="${596 + row * rowSpacing + mmuOffset}" dominant-baseline="central" text-anchor="middle" font-size="${bypass ? 9 : 11}" font-weight="700" fill="${selected ? '#102514' : 'var(--scene-text, #304c65)'}">${bypass ? 'bypass' : index}</text>${bypass ? '' : toolBadge}</g>`
      }
      const dark = settings.dark
      // A spool waiting with no tag shows on the selected unit, a bypass of its own included, and on the first where
      // none is, in place of its reader
      const known = shells.filter(({ unit }) => view.unitInfo?.some((entry) => entry.name === unit.name))
      const selectedUnit = (
        [...known, ...shells.filter(({ unit }) => unit.name === BYPASS_UNIT)].find(
          ({ unit }) => unit.name === (s.rack_unit ?? s.unit),
        ) ?? known[0]
      )?.unit.name
      for (const { unit, enclosureLeft, enclosureRight, unitLastRow } of shells) {
        const info = view.unitInfo?.find((entry) => entry.name === unit.name)
        const status =
          (unit.name === selectedUnit ? pendingSpool(s.nfc, view.clock?.now) : null) ??
          (info?.nfcReader ? readerStatus(s.nfc, info.index, info.name, view.clock?.now) : null)
        const footerTop = 611 + unitLastRow + mmuOffset
        // An off-path TD-1 scanner stands in, idle, where the unit has no reader
        const scanner = info?.nfcReader ? null : info?.td1Device
        const room = info?.nfcReader || scanner || status ? readerWidth(status, info?.nfcReader) : 0
        const asked = {
          logo: settings.unitLogos !== false,
          reader: room,
          active: Boolean(status),
          name: settings.unitNames !== false,
        }
        const fit = info ? footerFit(info, enclosureRight - enclosureLeft, asked) : null
        const reader = info ? fit.reader : Boolean(status)
        if (info)
          svg += unitFooter(
            info,
            enclosureLeft,
            enclosureRight,
            footerTop,
            dark,
            fit,
            settings.unitNames !== false,
            reader ? room : 0,
            footerTooltip(info, fit, asked),
          )
        if (reader) {
          // The rings turn only while the countdown runs
          const counting = Boolean(status) && status.remaining !== null && view.clock?.running
          const still = settings.reducedMotion
          svg += readerMarkup({
            name: info?.nfcReader,
            scanner,
            unit: info?.index ?? unit.name,
            status,
            right: enclosureRight - 10,
            spool: status?.spoolId ? view.spools?.find((entry) => entry.id === status.spoolId) : null,
            y: footerTop + 23,
            phase:
              !status || status.uid === null
                ? null
                : counting && !still
                  ? (animationNow() % READER_PULSE_MS) / READER_PULSE_MS
                  : 0.4,
          })
          if (counting) draw()
        }
      }
      // Narrow vertical arrows at the panel edges scroll to units that are off screen; the rack fades out beneath them.
      if (grid.overflow.left || grid.overflow.right)
        rackFade = {
          left: grid.overflow.left,
          right: grid.overflow.right,
          bleed,
          top: 440 + mmuOffset,
          bottom: enclosureBottom,
        }
      for (const side of [-1, 1]) {
        if (!(side < 0 ? grid.overflow.left : grid.overflow.right)) continue
        // The same size whatever the row count, level with the middle of a single row unit.
        const height = 105,
          top = (470 + 659) / 2 + mmuOffset - height / 2,
          width = 16,
          left = side < 0 ? -bleed + 2 : SCENE_WIDTH + bleed - 2 - width,
          middle = top + height / 2
        const label = side < 0 ? 'Scroll to units on the left' : 'Scroll to units on the right'
        rackArrows += `<g data-part="rack-scroll" data-direction="${side}" role="button" tabindex="0" aria-label="${label}" data-tooltip="${label}"><rect x="${left}" y="${top}" width="${width}" height="${height}" rx="4" fill="var(--scene-body, #edf2f6)" fill-opacity=".85" stroke="var(--scene-border, #96abba)" stroke-width=".8"/><path d="M${left + width / 2 - side * 4} ${middle - 30} L${left + width / 2 + side * 4} ${middle} L${left + width / 2 - side * 4} ${middle + 30}" fill="none" stroke="var(--scene-text, #304c65)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></g>`
      }
    }
    Object.assign(c, { rackArrows, endReach, rackFade, bowdenReach, enclosurePaths, enclosure, svg })
  }

  // Shaped filament tips, including the ones parked in other branches
  function tips(c) {
    let {
      s,
      gate,
      end,
      mmuOffset,
      virtual,
      nozzleExit,
      branchOpacity,
      branchFronts,
      parkAt,
      feedFront,
      tube,
      length,
      progress,
      tipScale,
    } = c
    c.attachedTipEdge = ''
    const shapedTip = (position, color, part, hairLength = s.hair_lengths?.[gate] ?? 15, route = null) => {
      const hairScale = tipScale
      const along = (distance) =>
        route
          ? route.getPointAtLength(distance)
          : distance <= length
            ? tube.getPointAtLength(distance)
            : { x: E, y: Math.min(nozzleExit, 449 + distance - length) }
      // Keep the cone at toolhead scale even along the compressed Bowden.
      const center = (route ? position : progress(position) * length) + (part === 'attached-tip' ? c.coneLead : 0)
      const base = along(Math.max(0, center - tipScale)),
        nose = along(center + tipScale)
      const angle = Math.atan2(nose.y - base.y, nose.x - base.x),
        dx = -Math.sin(angle) * 3.5,
        dy = Math.cos(angle) * 3.5
      // Overlap the cone slightly, then taper the surviving hair.
      const hairStart = center + tipScale
      const hairLimit = route ? route.getTotalLength() : progress(end - (s.filament?.residual_mm || 0)) * length
      const hair = Array.from({ length: 32 }, (_, i) =>
        along(Math.min(hairLimit, hairStart + (-0.4 + ((hairLength + 0.4) * i) / 31) * hairScale)),
      )
      const sides = [1, -1].map((side) =>
        hair.map((p, i) => {
          const before = hair[Math.max(0, i - 1)],
            after = hair[Math.min(hair.length - 1, i + 1)]
          const tangent = Math.atan2(after.y - before.y, after.x - before.x)
          const radius = 0.7 * (1 - i / 31) + 0.04
          return { x: p.x - side * Math.sin(tangent) * radius, y: p.y + side * Math.cos(tangent) * radius }
        }),
      )
      const outline = [...sides[0], ...sides[1].reverse()]
      const edge =
        position + 1 >= end - (s.filament?.residual_mm || 0)
          ? `<path data-part="cone-edge" opacity="${s.cone_edge_opacity ?? (s.tip_shapes?.[gate] === 'cone' || part === 'fragment-tip' ? 1 : 0)}" d="M${base.x + dx} ${base.y + dy} L${nose.x} ${nose.y} L${base.x - dx} ${base.y - dy}" fill="none" stroke="color-mix(in srgb, #${color}, black 40%)" stroke-width="0.6"/>`
          : ''
      if (part === 'attached-tip') c.attachedTipEdge = edge
      return `<g data-part="${part}">${hairStart < hairLimit ? `<path data-part="filament-hair" d="${outline.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join(' ')} Z" fill="#${color}"/>` : ''}<path d="M${base.x + dx} ${base.y + dy} L${nose.x} ${nose.y} L${base.x - dx} ${base.y - dy} Z" fill="#${color}"/>${part === 'attached-tip' ? '' : edge}</g>`
    }
    // The gates' own tubes, each with its parked filament. They go behind the selected gate's tube, which is painted
    // after them so that they cannot close its visible bore
    let branches = ''
    for (const branch of virtual?.branches || []) {
      const branchPath = virtual.branchPath(branch.x, 470 + mmuOffset),
        front = branchFronts.get(branch.gate)
      branches += `<g opacity=".4"><path data-part="virtual-gate-tube" data-gate="${branch.gate}" d="${branchPath}" fill="none" stroke="var(--scene-tube-border, #b1c4d2)" stroke-width="19.25"/><path d="${branchPath}" fill="none" stroke="var(--scene-tube, #edf4f8)" stroke-width="14.75"/>`
      if (front < 484 + mmuOffset) {
        const cone = s.tip_shapes?.[branch.gate] === 'cone' ? tipScale : 0
        // Beyond the straight part of its branch a parked filament follows the bend
        const route = measurePath(virtual.branchPath(branch.x)),
          reach = c.parkReach(branch.gate, route),
          from = virtual.parkDistance - 8
        branches += `<path data-part="virtual-parked-filament" data-gate="${branch.gate}" mask="url(#bowden-end-fade)" d="M${branch.x} ${484 + mmuOffset} V${Math.max(front, virtual.bottom - Math.min(parkAt(branch.gate), virtual.parkDistance) + (parkAt(branch.gate) <= virtual.parkDistance ? cone : 0))}" fill="none" stroke="#${gateShade(s, branch.gate)}" stroke-width="7"/>`
        if (reach > virtual.parkDistance)
          branches += `<path data-part="virtual-parked-filament" data-gate="${branch.gate}" d="${virtual.branchPath(branch.x)}" fill="none" stroke="#${gateShade(s, branch.gate)}" stroke-width="7" stroke-dasharray="0 ${from} ${Math.max(0, reach - cone - from)} ${route.getTotalLength()}"/>`
        if (cone && parkedTipShown(branch.gate, gate, branchOpacity))
          branches += shapedTip(
            s.gate_feed === undefined
              ? reach
              : Math.min(reach, virtual.parkDistance, virtual.bottom - feedFront(branch.gate)),
            gateShade(s, branch.gate),
            'parked-tip',
            s.hair_lengths?.[branch.gate] ?? 15,
            route,
          )
      }
      branches += '</g>'
    }
    Object.assign(c, { shapedTip, branches })
  }

  // The MMU-side fade, and the synced and grip indicators
  function syncIndicators(c) {
    let {
      live,
      paused,
      playing,
      e,
      s,
      entry,
      mmuOffset,
      hardwareOffset,
      virtual,
      lane,
      mmuColumn,
      svg,
      tube,
      length,
      progress,
      endReach,
    } = c
    // Fades out at the selected spool's winding, as a virtual selector's feed does
    const fadeEnd = 549.6 + mmuOffset - spoolWindingRadius(spoolFill(s, c.gate)) * 3.3
    // Behind a unit's glass the filament is dimmed at once; a bypass in the open fades from its full color
    const shade = Math.round((s.rack_unit === BYPASS_UNIT ? 255 : 128) * endReach())
    svg += `<defs><linearGradient id="bowden-fade-gradient" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="${470 + mmuOffset}" y2="${fadeEnd}"><stop stop-color="rgb(${shade},${shade},${shade})"/><stop offset="1" stop-color="black"/></linearGradient><mask id="bowden-end-fade" maskUnits="userSpaceOnUse" x="0" y="0" width="${SCENE_WIDTH}" height="${MASK_HEIGHT}"><rect width="${SCENE_WIDTH}" height="${MASK_HEIGHT}" fill="white"/><rect x="${mmuColumn.left}" y="${470 + mmuOffset}" width="${mmuColumn.right - mmuColumn.left}" height="230" fill="${virtual ? 'black' : 'url(#bowden-fade-gradient)'}"/></mask></defs>`
    const extruderGearY = tube.getPointAtLength(progress(s.layout.extruder_gears ?? entry) * length).y
    if (syncForDisplay(e, s, Boolean(playing) || !live || paused)) {
      const syncY = GEAR_Y + hardwareOffset
      // Beside the unit, on the side the gears are nearer.
      const syncSide = virtual ? syncIndicatorSide(virtual) : 1
      const syncEdge = virtual
        ? syncSide < 0
          ? virtual.branches[0]
          : virtual.branches.at(-1)
        : { x: lane.x + 45 - 15 }
      // Its text runs right from the icon, so on the left the pair sits further out to keep it off the gate
      const syncX = syncEdge.x + syncSide * ((virtual?.active === syncEdge ? 38 : 15) + 18) - (syncSide < 0 ? 40 : 0)
      const syncIcon = (x, y, scale = 1) =>
        `<g transform="translate(${x} ${y}) scale(${scale}) rotate(35)" fill="none" stroke="#53b9b0" stroke-width="2.2"><rect x="-12" y="-5" width="15" height="10" rx="5"/><rect x="-3" y="-5" width="15" height="10" rx="5"/></g>`
      svg += `<g id="extruder-synced-indicator" aria-label="Extruder and MMU gears synced">${syncIcon(E + 47, extruderGearY, 0.7)}</g>`
      svg += `<g id="synced-indicator" aria-label="Extruder and MMU gears synced">${syncIcon(syncX, syncY)}<text x="${syncX + 17}" y="${syncY}" dominant-baseline="central" font-size="10" fill="var(--scene-text, #304c65)">Synced</text></g>`
    } else if (!virtual) {
      const gripState = e.kind === 'movement' && (playing || !live || paused) ? e.before : s
      if (gripState?.mmu_gripped === true)
        svg += `<text id="grip-indicator" x="${lane.x + 68}" y="${GEAR_Y + hardwareOffset}" dominant-baseline="middle" text-anchor="middle" font-size="10" fill="var(--scene-text, #304c65)">Gripped</text>`
    }
    Object.assign(c, { extruderGearY, svg })
  }

  // Toolhead reference lines and cooling tube measurements
  function references(c) {
    let { s, dimensionLink, svg, tube, length, progress, extruderGearY } = c
    // Nozzle-relative reference guides, matching the documentation diagrams.
    const references = toolheadReferences(s)
      .map((ref) => ({ ...ref, y: tube.getPointAtLength(progress(ref.position) * length).y }))
      .sort((a, b) => a.y - b.y)
    let previousLabelY = -Infinity
    for (const ref of references) {
      if (ref.label === 'Blade' && ref.y < extruderGearY) {
        svg += `<g class="toolhead-reference"><text ${dimensionLink('Blade')} x="${E + 86}" y="${ref.y}" text-anchor="start" dominant-baseline="middle" font-size="10" fill="var(--scene-muted, #6e8190)"><tspan class="reference-title">Blade · ${round1(ref.distance)}mm</tspan></text></g>`
        continue
      }
      if (ref.label === 'Extruder sensor' && ref.gap != null) {
        const gearY = references.find((item) => item.label === 'Extruder entry').y
        const top = Math.min(ref.y, gearY) + 2,
          bottom = Math.max(ref.y, gearY) - 2
        svg += `<g class="toolhead-reference"><path d="M${E - 25} ${ref.y} H${E - 70} ${dimensionArrow(E - 55, top, bottom)}" fill="none" stroke="var(--scene-border, #96abba)"/><text ${dimensionLink('Extruder to entry')} x="${E - 63}" y="${(ref.y + gearY) / 2}" text-anchor="end" dominant-baseline="middle" font-size="10" fill="var(--scene-muted, #6e8190)">Extruder to entry · ${round1(ref.gap)}mm</text></g>`
        continue
      }
      const labelY = Math.max(ref.y, previousLabelY + 17)
      previousLabelY = labelY
      svg += `<g class="toolhead-reference"><path d="M${ref.label === 'Extruder entry' ? E - 46 : E - 25} ${ref.y} H${E - 55} L${E - 70} ${labelY}" fill="none" stroke="var(--scene-border, #96abba)" stroke-width="1"/><text ${dimensionLink(ref.label)} x="${E - 76}" y="${labelY}" text-anchor="end" dominant-baseline="middle" font-size="10" fill="var(--scene-muted, #6e8190)"><tspan class="reference-title">${ref.label} · ${round1(ref.distance)}mm</tspan></text></g>`
    }
    const cooling = coolingTubeMeasurements(s)
    if (cooling) {
      const startY = tube.getPointAtLength(progress(cooling.start) * length).y
      const endY = tube.getPointAtLength(progress(cooling.end) * length).y
      const midY = (startY + endY) / 2
      svg += `<g class="cooling-measurements" fill="var(--scene-muted, #6e8190)" font-size="10"><path d="M${E - 25} ${startY} H${E - 70} M${E - 25} ${endY} H${E - 70}" fill="none" stroke="var(--scene-border, #96abba)"/><path data-part="cooling-length-arrow" d="${spanArrow(E - 55, startY, endY)}" fill="none" stroke="var(--scene-border, #96abba)"/><text ${dimensionLink('Cooling tube')} x="${E - 76}" y="${startY}" text-anchor="end" dominant-baseline="middle">Cooling tube · ${round1(cooling.position)}mm</text><text ${dimensionLink('Cooling tube length')} x="${E - 63}" y="${midY}" text-anchor="end" dominant-baseline="middle">Cooling tube length · ${round1(cooling.length)}mm</text></g>`
    }
    Object.assign(c, { svg })
  }

  // Sensor markers with homing rings and pulses
  function sensors(c) {
    let {
      viewMode,
      sensorPulse,
      gate,
      virtual,
      selectionLit,
      svg,
      isTouchSensor,
      sensorPoint,
      isBufferSensor,
      displayedSensors,
    } = c
    const branchSensors = {}
    for (const [name, d] of displayedSensors) {
      if (isBufferSensor(name)) continue
      const suffix = sensorName(name).match(/^mmu_.*_(\d+)$/)
      if (suffix && Number(suffix[1]) !== gate && !virtual) continue
      if (d.position === null && !isTouchSensor(name)) continue
      const pt = sensorPoint(name, d, true)
      const short = name.split(':').at(-1)
      const sensorLabel = isTouchSensor(name)
        ? 'touch'
        : /^mmu_entry(?:_\d+)?$/.test(short)
          ? 'entry'
          : /^mmu_exit(?:_\d+)?$/.test(short)
            ? 'exit'
            : short === 'mmu_shared_exit'
              ? 'shared exit'
              : short
      // Leave a one-unit gap outside the tube and the five-unit sensor radius. MMU-side labels sit left of the
      // tube, toolhead-side labels right of it.
      const sensorX = pt.x - 16
      const mmuSide = isTouchSensor(name) || pt.x < BUFFER_CENTER_X
      const branchGate =
        virtual && ['entry', 'exit'].includes(sensorLabel)
          ? virtual.branches.find((branch) => branch.gate === (suffix ? Number(suffix[1]) : gate))?.gate
          : undefined
      // A branch's sensors brighten with its gear as the selection arrives, rather than switching at once.
      const sensorClass = branchGate !== undefined ? ' virtual-gate-sensor' : ''
      const sensorLit = branchGate !== undefined ? selectionLit(branchGate) : 1
      // The gates' own sensors share one label, left of the first gate
      const branchLabel = branchGate !== undefined
      if (branchLabel) (branchSensors[sensorLabel] ||= { y: pt.y, gates: new Set() }).gates.add(branchGate)
      const labelLeft = mmuSide
      const labelX = mmuSide ? pt.x - 29 : pt.x + 29
      const showLabel = !branchLabel || branchGate === virtual.branches[0].gate
      svg += `<g class="sensor-marker${sensorClass}${d.state === null ? ' sensor-disabled' : ''}" data-sensor="${escape(name)}"${sensorClass ? ` style="--sensor-lit:${sensorLit}"` : ''}>${showLabel ? `<text x="${labelX}" y="${pt.y}" dominant-baseline="central" text-anchor="${labelLeft ? 'end' : 'start'}" font-size="10" fill="var(--scene-text, #456078)">${escape(sensorLabel)}</text>` : ''}<circle cx="${sensorX}" cy="${pt.y}" r="5" fill="${d.state === true ? '#399b64' : d.state === false ? '#fff' : '#9ba5ae'}" stroke="#698394"/></g>`
      svg += homingRing(name, sensorX, pt.y)
      if (sensorPulse?.sensor === name) {
        const elapsed = (animationNow() - sensorPulse.start) / 650
        if (elapsed >= 0 && elapsed < 1) {
          const reduced = settings.reducedMotion
          svg += `<circle data-part="sensor-pulse" cx="${sensorX}" cy="${pt.y}" r="${reduced ? 10 : 7 + elapsed * 15}" fill="none" stroke="${sensorPulse.reverse ? 'var(--sensor-clear-pulse)' : '#48c982'}" stroke-width="2.5" opacity="${1 - elapsed}"/>`
        }
      }
    }
    // A status subscription reports only the selected gate's sensors: the other gates' are there, their state unknown
    if (viewMode === 'live' && virtual)
      for (const [label, { y, gates }] of Object.entries(branchSensors)) {
        for (const branch of virtual.branches) {
          if (gates.has(branch.gate)) continue
          const x = sensorPoint(`mmu_${label}_${branch.gate}`, { position: 0 }, true).x
          svg += `<g class="sensor-marker virtual-gate-sensor" data-part="sensor-unreported" data-gate="${branch.gate}" style="--sensor-lit:${selectionLit(branch.gate)}" data-tooltip="Not reported for a gate that is not selected">${branch === virtual.branches[0] ? `<text x="${x - 29}" y="${y}" dominant-baseline="central" text-anchor="end" font-size="10" fill="var(--scene-text, #456078)">${label}</text>` : ''}<circle cx="${x - 16}" cy="${y}" r="5" fill="none" stroke="#698394" stroke-dasharray="2 2"/></g>`
        }
      }
    Object.assign(c, { svg })
  }

  // MMU and extruder gear wheels
  function gears(c) {
    let {
      live,
      paused,
      playing,
      e,
      s,
      gate,
      entry,
      end,
      hardwareOffset,
      virtual,
      lane,
      branchOpacity,
      svg,
      length,
      extruderGearY,
    } = c
    for (const [x, y, type, gearGate] of [
      [(virtual?.active ?? lane).x, GEAR_Y + hardwareOffset, 'gear', gate],
      [E, extruderGearY, 'extruder'],
    ]) {
      if (type === 'gear' && s.rack_unit === BYPASS_UNIT) continue
      const names = s.drive_motors?.[type] || Object.keys(s.motors).filter((n) => n.includes(type))
      // Coupled motors share travel; do not add their distances or inactive gates.
      const distance = names.length ? s.motors[names[0]] || 0 : 0
      // Both gear pairs use the toolhead scale so equal travel gives equal rotation.
      const pixelsPerMm = (0.27 * length) / (end - entry)
      const angle = gearAngle(virtual && type === 'gear' && gearGate !== gate ? 0 : distance, pixelsPerMm, 14.25)
      const gripState = e.kind === 'movement' && (playing || !live || paused) ? e.before : s
      const gripSpacing = type === 'gear' && !virtual && gripState?.mmu_gripped === false ? 26.25 : 17.25
      const spacing = type === 'gear' && !virtual ? animatedGearSpacing(gripSpacing) : gripSpacing
      for (const side of [-1, 1])
        svg += `<g data-part="${type}-wheel" opacity="${virtual && type === 'gear' ? branchOpacity : 1}" transform="translate(${x + side * spacing} ${y}) rotate(${(type === 'extruder' ? -1 : 1) * side * angle}) scale(.75)"><circle r="19" fill="var(--scene-gear, #d8e4ed)" stroke="var(--scene-border, #6d899f)"/><path d="M-14 0 H14 M0 -14 V14" stroke="var(--scene-spoke, #526f86)"/><circle class="gear-center" r="3" fill="var(--scene-spoke, #526f86)"/></g>`
    }
    Object.assign(c, { svg })
  }

  // Where an unload and a preload park the filament, each measured from its own endstop
  // From the centre of a merged selector's right-most tube to a parking dimension beside it
  const PARK_DIMENSION_GAP = 22
  function parking(c) {
    let {
      s,
      gate,
      svg,
      gateScale,
      homeSensor,
      homeEndstop,
      unitSensors,
      presenceSensors,
      sensorPoint,
      encoderPoint,
      tube,
      dimensionLink,
      virtual,
      encoderPark,
      descentX,
      hardwareOffset,
      pastHome,
      selectedTip,
      constrained,
      directFeed,
    } = c
    if (!(s.gate >= 0) || !gateScale) return
    const home = homeEndstop === 'encoder' ? s.layout.mmu_encoder : homeSensor[1].position
    const line = 'fill="none" stroke="var(--scene-border, #96abba)"'
    // The value sits under its label, centred on it once the label has been measured
    const label = (d, value, x, y) =>
      `<text ${dimensionLink(d.label)} x="${x}" y="${y - 6.5}" text-anchor="start" dominant-baseline="middle"><tspan class="parking-title">${d.label}</tspan><tspan class="parking-value" x="${x}" dy="13" text-anchor="middle">${value}</tspan></text>`
    let previousLabelY = -Infinity,
      previousEndstop = null
    const dimensions = parkingDimensions(s)
    // Just right of a merged selector's tubes at a height: they draw together towards the merge, so a dimension is
    // placed by its lower end, where they are widest
    const besideTubes = (y) => {
      const lean = Math.max(0, Math.min(1, (virtual.shoulder - y) / (virtual.shoulder - virtual.hub)))
      return Math.max(...virtual.branches.map((branch) => branch.x + (EXIT - branch.x) * lean)) + PARK_DIMENSION_GAP
    }
    for (const d of dimensions) {
      const sensor =
        d.endstop === 'encoder'
          ? null
          : unitSensors.find(
              ([name, device]) =>
                Number.isFinite(device.position) && [d.endstop, `${d.endstop}_${gate}`].includes(sensorName(name)),
            )
      if (d.endstop !== 'encoder' && !sensor) continue
      const from = sensor ? sensorPoint(...sensor) : encoderPoint()
      const value = `${d.distance > 0 ? '+' : ''}${round1(d.distance)}mm`
      const open = d.endstop === 'extruder'
      let shape, text
      if (open && directFeed) {
        // Marked at the park, in the gate's branch: the extruder it is measured from is too far to draw to scale
        const parkY = tube.getPointAtLength(gateScale(home + d.distance)).y,
          tip = parkY - 26
        const x = besideTubes(parkY)
        let labelY = parkY - 13
        labelY = clearLabelY(labelY, previousLabelY)
        previousLabelY = labelY
        shape = `M${x - 6} ${parkY} H${x + 6} M${x} ${parkY} V${tip} M${x - 3} ${tip + 4} L${x} ${tip} L${x + 3} ${tip + 4}`
        text = label(d, value, x + 10, labelY)
      } else if (open) {
        // Parked back up the Bowden, far from anything drawn to scale: the arrow only shows which way
        const x = E + 82,
          way = d.distance > 0 ? 1 : -1,
          tip = from.y + way * 26
        shape = `M${x - 6} ${from.y} H${x + 6} M${x} ${from.y} V${tip} M${x - 3} ${tip - way * 4} L${x} ${tip} L${x + 3} ${tip - way * 4}`
        text = label(d, value, x + 8, from.y + way * 13)
      } else {
        const position = !d.preload
          ? home + d.distance
          : sensor && sensor !== homeSensor
            ? preloadPark(s, home, sensor[1].position)
            : home + d.distance
        const parkedHere = dimensionFollowsTip({
          parked: parkedAt(s, gate),
          preload: d.preload,
          empty: s.gate_status?.[gate] === 0,
          absent: filamentAbsent(presenceSensors, d.endstop, gate),
          feeding: s.gate_feed !== undefined,
          withdrawn: selectedTip !== constrained.tip,
        })
        const nominal = !virtual && !sensor && encoderPark ? encoderPark(d.distance) : gateScale(position)
        const along = parkedSpan(position, parkedHere ? s.tips[gate] : NaN, nominal, selectedTip)
        const scaled = tube.getPointAtLength(along).y
        const parkY = parkingSpanEnd(from.y, scaled, d.distance)
        // A second dimension from the same endstop stands beside the first, and it stays put as the endstop climbs
        // the slanted Bowden. The names of the sensors and the encoder are on the other side
        const first = virtual ? besideTubes(Math.max(from.y, parkY)) : descentX(360 + hardwareOffset) + 30,
          x = first + (d.endstop === previousEndstop ? 12 : 0)
        const labelX = first + 10 + (dimensions.filter((other) => other.endstop === d.endstop).length > 1 ? 12 : 0)
        previousEndstop = d.endstop
        let labelY = (from.y + parkY) / 2
        labelY = clearLabelY(labelY, previousLabelY)
        previousLabelY = labelY
        // Too short a span for arrowheads inside it has them outside, pointing in
        const span = Math.abs(parkY - from.y),
          top = Math.min(from.y, parkY),
          bottom = Math.max(from.y, parkY)
        shape =
          `M${x - 6} ${from.y} H${x + 6}` +
          (span < 1
            ? ''
            : ` M${x - 6} ${parkY} H${x + 6} ${span >= 14 ? spanArrow(x, from.y, parkY) : dimensionArrow(x, top, bottom, -4)}`)
        text = label(d, value, labelX, labelY)
      }
      svg += `<g class="parking-dimension" data-part="parking-dimension" data-endstop="${escape(d.endstop)}"${open ? ' data-open="true"' : ''} fill="var(--scene-muted, #6e8190)" font-size="10"><path d="${shape}" ${line}/>${text}</g>`
    }
    // The cutter at the MMU is measured from the gate homing endstop, the other way from the parks
    const cutter = s.cutters?.find((item) => item.kind === 'mmu')
    if (cutter && Number.isFinite(cutter.blade_pos) && (homeEndstop === 'encoder' || homeSensor)) {
      const from = homeSensor ? sensorPoint(...homeSensor) : encoderPoint()
      const bladeY = virtual
        ? from.y - (pastHome(cutter.position) - pastHome(home))
        : tube.getPointAtLength(pastHome(cutter.position)).y
      const x = virtual ? besideTubes(Math.max(from.y, bladeY)) : descentX(360 + hardwareOffset) + 30
      const span = Math.abs(bladeY - from.y),
        top = Math.min(from.y, bladeY),
        bottom = Math.max(from.y, bladeY)
      const shape = `M${x - 6} ${from.y} H${x + 6} M${x - 6} ${bladeY} H${x + 6} ${span >= 14 ? spanArrow(x, from.y, bladeY) : dimensionArrow(x, top, bottom, -4)}`
      const value = `${cutter.blade_pos > 0 ? '+' : ''}${round1(cutter.blade_pos)}mm`
      svg += `<g class="parking-dimension" data-part="blade-dimension" fill="var(--scene-muted, #6e8190)" font-size="10"><path d="${shape}" ${line}/>${label({ label: 'Blade position' }, value, x + 10, (from.y + bladeY) / 2)}</g>`
    }
    Object.assign(c, { svg })
  }

  // Encoder and buffer
  function devices(c) {
    let {
      viewMode,
      live,
      playing,
      played,
      events,
      sensorPulse,
      e,
      s,
      dimensionLink,
      svg,
      unitSensors,
      encoderAnchor,
      sensorPoint,
      isBufferSensor,
      sensorFill,
      encoderPoint,
      scanners,
      scannerLabel,
      selectionLit,
    } = c
    for (const { scanner, branch, ...place } of scanners)
      svg += td1Markup({ ...place, scanner, lit: branch ? selectionLit(scanner.gate) : 1 })
    svg += scannerLabel
    for (const [name, d] of Object.entries(s.devices)) {
      if (name.includes(':') && name.split(':')[0] !== s.unit) continue
      if (name.endsWith(':encoder')) {
        const pt = encoderPoint()
        if (encoderAnchor) {
          const sensor = unitSensors.find(([name]) => name === encoderAnchor.name)
          const anchor = sensorPoint(...sensor)
          const top = Math.min(pt.y, anchor.y),
            bottom = Math.max(pt.y, anchor.y)
          const value = `${encoderAnchor.offset > 0 ? '+' : ''}${round1(encoderAnchor.offset)}mm`
          const unitIndex = s.units?.indexOf(s.unit) ?? 0
          if (Object.hasOwn(s.configuration?.parameters?.[unitIndex] || {}, 'gate_endstop_to_encoder'))
            svg += `<g id="encoder-offset" fill="var(--scene-muted, #6e8190)" font-size="10"><path d="M${pt.x - 106} ${anchor.y} H${pt.x - 94} M${pt.x - 106} ${pt.y} H${pt.x - 94} ${dimensionArrow(pt.x - 100, top + 2, bottom - 2)}" fill="none" stroke="var(--scene-border, #96abba)"/><text ${dimensionLink('Encoder offset')} x="${pt.x - 108}" y="${(top + bottom) / 2 - 6.5}" text-anchor="end" dominant-baseline="middle"><tspan class="encoder-offset-title">Gate endstop to</tspan><tspan class="encoder-offset-value" x="${pt.x - 108}" dy="13" text-anchor="middle">encoder · ${value}</tspan></text></g>`
        }
        // Device positions are interpolated alongside each captured move.
        const angle = gearAngle(d.rotation ?? d.encoder_pos ?? 0, 1, 11)
        const encoderReading = lastEncoderReading(
          events,
          live && playing ? events.find((event) => event.seq === played) : e,
          s.unit,
          viewMode === 'live' ? s : null,
        )
        svg += `<g id="encoder-marker"><g transform="rotate(${angle} ${pt.x} ${pt.y})"><circle cx="${pt.x}" cy="${pt.y}" r="11" fill="#faf4d9" stroke="#9d8e52"/><path d="M${pt.x - 7} ${pt.y} H${pt.x + 7} M${pt.x} ${pt.y - 7} V${pt.y + 7}" stroke="#9d8e52"/><circle cx="${pt.x - 7}" cy="${pt.y}" r="2" fill="#9d8e52"/></g><text id="encoder-label" x="${pt.x - 25}" y="${pt.y}" dominant-baseline="central" text-anchor="end" font-size="10" fill="var(--scene-text, #456078)">Encoder${Number.isFinite(encoderReading) ? ` · ${encoderReading.toFixed(1)}mm` : ''}</text></g>`
      }
      if (name.endsWith(':buffer')) {
        const shown = bufferFade(s, c.bowdenReach),
          gapShade = Math.round(255 * (1 - shown))
        svg += `<g data-part="buffer-layer" opacity="${shown}">${renderBuffer(
          s,
          d,
          unitSensors.filter(([sensor]) => isBufferSensor(sensor)),
          sensorFill,
          { homingRing, pulse: sensorPulse, now: animationNow, gapFill: `rgb(${gapShade},${gapShade},${gapShade})` },
        )}</g>`
      }
    }
    Object.assign(c, { svg })
  }

  // Filament inside the toolhead: retained pieces, residual, the tip and the nozzle fill
  function nozzle(c) {
    let {
      s,
      gate,
      tip,
      end,
      mmuColumn,
      dimensionLink,
      nozzleExit,
      shadowEndX,
      shadowEndY,
      nozzleFunnel,
      svg,
      tube,
      length,
      progress,
      tipScale,
      coneOffset,
      shapedTipOpacity,
      shapedTip,
    } = c
    const excess = s.bowden_unabsorbed_mm || 0
    if (Number.isFinite(excess) && excess !== 0)
      svg += `<text id="bowden-excess" x="${E + 16}" y="${/Uncalibrated|No fast/.test(bowdenLengthLabel(s)) ? 14 : 30}" font-size="10" fill="var(--scene-text, #304c65)"><tspan x="${EXIT - 20}">Excess filament</tspan><tspan x="${EXIT - 20}" dy="14">${excessFilamentLabel(excess)}</tspan></text>`
    const residual = s.filament?.residual_mm || 0
    const fragment = s.filament?.fragment_mm || 0
    const retainedColor = meltColor(s)
    const residualTop = tube.getPointAtLength(progress(end - residual) * length).y
    const nozzleZero = tube.getPointAtLength(progress(end) * length).y
    // The melt goes down first: a cut fragment passing through it keeps its own colour
    if (residual > 0) {
      svg += `<path id="residual-filament" d="M${E} ${residualTop} L${E} ${nozzleZero}" fill="none" stroke="#${retainedColor}" stroke-width="7"/><text id="residual-dimension" ${dimensionLink('Residual')} x="${E + 19}" y="452" text-anchor="start" font-size="9" fill="var(--scene-muted, #6e8190)">Residual · ${residual}mm</text>`
    }
    if (retractionLabel(s))
      svg += `<text id="retraction-dimension" x="${E + 19}" y="462.5" text-anchor="start" font-size="8" fill="var(--scene-muted, #6e8190)">${retractionLabel(s)}</text>`
    if (s.retained_segment && !s.retained_segment.residual_only) {
      const segment = s.retained_segment
      const top = tube.getPointAtLength(progress(segment.start) * length).y
      const coneTip = segment.end,
        cone = fragmentTipShape(segment, end - residual) === 'cone'
      const bottom = tube.getPointAtLength(
        Math.max(progress(segment.start) * length, progress(segment.end) * length - (cone ? tipScale : 0)),
      ).y
      const cutLength = Math.max(0, segment.end - segment.start)
      svg += `<path id="retained-fragment" d="M${E} ${top} L${E} ${bottom}" fill="none" stroke="#${segment.color}" stroke-width="7"/>`
      if (cutLength > 0.01) {
        const centerY = tube.getPointAtLength(progress((segment.start + segment.end) / 2) * length).y
        const rows = Array.from({ length: 281 }, (_, i) => 200 + i).filter((y) => Math.abs(y - 452) >= 20)
        const labelY = rows.reduce(
          (best, y) => (Math.abs(y - centerY) < Math.abs(best - centerY) ? y : best),
          rows[0] ?? 470,
        )
        svg += `<g id="cut-fragment-label"><text id="cut-fragment-length" x="${E + 76}" y="${labelY}" text-anchor="start" dominant-baseline="middle" font-size="9" fill="var(--scene-muted, #6e8190)">Cut fragment · ${round1(cutLength)}mm</text></g>`
      }
      if (cone) {
        // The shrinking fragment's cone must never cover the incoming filament behind it.
        svg += `<defs><clipPath id="fragment-tip-clip"><rect x="${E - 10}" y="${top}" width="20" height="${Math.max(0, nozzleExit - top)}"/></clipPath></defs><g clip-path="url(#fragment-tip-clip)">${shapedTip(coneTip, segment.color, 'fragment-tip', segment.hair_length ?? 15)}</g>`
      }
    } else if (fragment > 0 && !Object.hasOwn(s, 'retained_segment')) {
      const top = tube.getPointAtLength(progress(end - residual - fragment) * length).y
      svg += `<path id="retained-fragment" d="M${E} ${top} L${E} ${residualTop}" fill="none" stroke="#${retainedColor}" stroke-width="7"/>`
    }
    // Show the incoming front inside the residual instead of hiding it under a uniform color.
    if (residual > 0 && tip > end - residual) {
      const frontY = tube.getPointAtLength(
        Math.max(progress(end - residual) * length, progress(tip) * length - coneOffset + c.bodyLead),
      ).y
      svg += `<path id="residual-incoming" d="M${E} ${residualTop} L${E} ${frontY}" fill="none" stroke="#${incomingShade(s)}" stroke-width="7"/>`
    }
    // A cosmetic seam keeps touching cut pieces distinct until the joint reaches the nozzle.
    const cutJoint = s.retained_segment
    if (cutJoint && !cutJoint.residual_only && cutJoint.start < end - 0.01 && tip >= cutJoint.start - 0.01) {
      const jointY = tube.getPointAtLength(progress(cutJoint.start) * length).y
      const jointOpacity = Math.max(0, Math.min(1, (end - cutJoint.start) / 5))
      svg += `<path id="cut-joint-gap" d="M${E - 3.5} ${jointY} H${E + 3.5}" stroke="var(--scene-tube, #edf4f8)" stroke-width="0.75" opacity="${jointOpacity}"/>`
    }
    // Below the nozzle only the MMU column may show filament, so a tip never draws across the toolhead.
    // A tip in the nozzle stays there as the fade comes down over it: taking it away first would show what it had covered
    const tipClip = (id) =>
      `<clipPath id="${id}"><rect x="0" y="0" width="${SCENE_WIDTH}" height="${nozzleZero}"/><rect x="0" y="${nozzleZero}" width="${mmuColumn.right}" height="${MASK_HEIGHT - nozzleZero}"/><path d="${nozzleFunnel}"/></clipPath>`
    const flooding = s.nozzle_fill_fraction != null && s.nozzle_fill_fraction < 1 && tip >= end - 0.001
    if (residual > 0 || tip >= end - 0.01) {
      // Once the incoming end reaches zero, do not leave an old-color rim around its cone.
      const funnelColor =
        tip >= end - 0.01
          ? s.filament?.incoming_color || DEFAULT_COLOR
          : s.nozzle_outlet_color || purgeOutletColor(s, s.extruded_mm || 0)
      svg += `<path id="nozzle-funnel" d="${nozzleFunnel}" fill="${flooding ? (s.nozzle_fill_from ? `#${s.nozzle_fill_from}` : 'var(--scene-tube, #edf4f8)') : `#${funnelColor}`}"/>`
    }
    const plan = s.purge_transition
    const meltingTip = tip >= end - 0.001 && plan && s.extruded_mm < plan.start_mm + plan.retained_mm + plan.mix_mm
    // The fade comes down behind a tip that is in the nozzle, not over it
    if (tip >= end - 0.01 || Number.isFinite(s.purge_transition?.nozzle_arrival_mm)) {
      const fillHeight = (nozzleExit - nozzleZero) * (s.nozzle_fill_fraction ?? 1)
      const outletColor = purgeOutletColor(s, s.extruded_mm || 0)
      svg += `<defs><linearGradient id="nozzle-fill-gradient" gradientUnits="userSpaceOnUse" x1="${E}" x2="${E}" y1="${nozzleZero}" y2="${nozzleZero + Math.max(0.001, fillHeight)}"><stop stop-color="#${s.filament?.incoming_color || DEFAULT_COLOR}"/><stop offset="1" stop-color="#${outletColor}"/></linearGradient><clipPath id="nozzle-fill-clip"><rect x="${E - 10}" y="${nozzleZero}" width="20" height="${fillHeight}"/></clipPath></defs><path id="nozzle-fill-front" d="${nozzleFunnel}" fill="url(#nozzle-fill-gradient)" clip-path="url(#nozzle-fill-clip)"/>`
    }
    if (spoolFill(s, gate) > 0 && (s.tip_shapes?.[gate] === 'cone' || meltingTip || s.cone_edge_opacity > 0)) {
      svg += `<defs>${tipClip('tip-nozzle-clip')}</defs><g opacity="${shapedTipOpacity}" mask="url(#bowden-end-fade)" clip-path="url(#tip-nozzle-clip)">${shapedTip(tip, incomingShade(s), 'attached-tip')}</g>`
    }
    // Keep the dissolving tip edge above the flood, clipped to the complete nozzle bore.
    if (c.attachedTipEdge)
      svg += `<defs>${tipClip('tip-edge-clip')}</defs><g opacity="${shapedTipOpacity}" mask="url(#bowden-end-fade)" clip-path="url(#tip-edge-clip)">${c.attachedTipEdge}</g>`
    svg += `<path id="nozzle-side-shadows" d="M${E - 5.5} 435 Q${E - 3.5} 435 ${E - 3.5} 437 V449 L${E - shadowEndX} ${shadowEndY} V${nozzleExit} M${E + 5.5} 435 Q${E + 3.5} 435 ${E + 3.5} 437 V449 L${E + shadowEndX} ${shadowEndY} V${nozzleExit}" fill="none" stroke="color-mix(in srgb, var(--scene-nozzle, #9cafbe), black 50%)" stroke-width="0.8" stroke-linecap="round"/>`
    Object.assign(c, { svg })
  }

  // Purged material below the nozzle
  function purge(c) {
    let { s, nozzleDiameter, nozzleWidth, nozzleExit, svg } = c
    const { amount: coilAmount, layers, pitch, coils, drop } = purgeCoils(s, nozzleDiameter)
    if (coilAmount > 0) {
      const strandWidth = nozzleWidth * 1.5 // Visual emphasis only; volume uses the selected diameter.
      let waste = ''
      for (const coil of coils) {
        const reveal = `fill="none" stroke-linecap="round" pathLength="100" stroke-dasharray="${coil.fraction * 100} 100"`
        waste += `<path d="${coil.path}" ${reveal} stroke="color-mix(in srgb, #${coil.color}, black 28%)" stroke-width="${strandWidth}" transform="translate(0,${strandWidth * 0.1})"/><path data-part="purge-material" d="${coil.path}" ${reveal} stroke="#${coil.color}" stroke-width="${strandWidth}"/><path d="${coil.path}" ${reveal} stroke="color-mix(in srgb, #${coil.color}, white 38%)" stroke-width="${strandWidth * 0.2}" transform="translate(0,${-nozzleWidth * 0.26})"/>`
      }
      const landing = 498 - Math.max(0, layers - 1) * pitch
      const strandTip = nozzleExit + (landing - nozzleExit) * Math.min(1, coilAmount / 1.2)
      const stem = Math.min(strandTip, 463)
      const strand =
        `M${E} ${nozzleExit} V${stem}` +
        (strandTip > stem
          ? ` C${E + 3} ${stem + (strandTip - stem) / 3} ${E - 4} ${stem + ((strandTip - stem) * 2) / 3} ${E} ${strandTip}`
          : '')
      waste += `<path data-part="purge-stream" d="${strand}" fill="none" stroke="#${purgeOutletColor(s, s.extruded_mm)}" stroke-width="${strandWidth}"/>`
      svg += `<defs><clipPath id="purge-screen"><rect x="${E - 100}" y="435" width="150" height="70"/></clipPath></defs><g clip-path="url(#purge-screen)"><g id="purge-pile" transform="translate(0,${drop * 75})" aria-label="Extruded filament">${waste}</g></g><text x="${E + 43}" y="491" text-anchor="start" font-size="10" fill="var(--scene-muted, #6e8190)">${purgeStrandLength((s.extruded_mm || 0) - (s.purge_base_mm || 0), nozzleDiameter).toFixed(1)} mm strand</text>`
    }
    Object.assign(c, { svg })
  }

  // Cutter blades, painted last
  function cutters(c) {
    let { live, playing, s, svg, tube, length, progress, pastHome, shapedTip, macroLink } = c
    // Paint cutters last so they remain above attached and retained filament.
    for (const cutter of s.cutters || []) {
      const onMmu = cutter.kind === 'mmu'
      // The MMU end of the path is schematic, so its cutter is placed from where the gate homing endstop is drawn
      const pt = tube.getPointAtLength(onMmu ? pastHome(cutter.position) : progress(cutter.position) * length)
      const direction = onMmu ? 1 : -1
      const bladeEvent = live ? playing?.event : null
      // A status subscription carries its own stroke: it has no cut and release events to time one from
      const pressed = s.cutter_stroke
        ? s.cutter_stroke[cutter.kind] || 0
        : bladeEvent && ['cut', 'release'].includes(bladeEvent.kind)
          ? bladeStroke(bladeEvent, playing?.fraction || 0, cutter.kind)
          : (onMmu ? s.mmu_cutter_pressed : s.cutter_pressed)
            ? 1
            : 0
      if (onMmu && pressed > 0) {
        // The cutter shears by bending the end of the bowden aside with the offcut still in it; the release ejects the offcut
        // (a status subscription says how far the piece has fallen as its blade lifts)
        const dropping = s.cutter_release !== undefined
        const releasing = dropping || (bladeEvent?.kind === 'release' && bladeEvent.cutter === 'mmu')
        const cutting = bladeEvent?.kind === 'cut' && bladeEvent.cutter === 'mmu'
        const offcut = dropping
          ? s.mmu_offcut
          : releasing
            ? bladeEvent.before?.mmu_offcut
            : cutting
              ? bladeEvent.state?.mmu_offcut
              : s.mmu_offcut
        const from = pastHome(cutter.position),
          reach = 90,
          slide = 26,
          steps = 16
        const points = Array.from({ length: steps + 1 }, (_, i) =>
          tube.getPointAtLength(Math.min(length, from + (reach * i) / steps)),
        )
        const line = (list) => list.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join(' ')
        // Full deflection at the blade, easing to none where the bend meets the fixed bowden
        const bent = (amount) =>
          line(points.map((p, i) => ({ x: p.x + slide * amount * (1 - i / steps) ** 2, y: p.y })))
        const fall = dropping ? s.cutter_release ** 2 : releasing ? (playing?.fraction || 0) ** 2 : 0
        const held = measurePath(bent(releasing ? 1 : pressed)),
          start = held.getPointAtLength(0)
        const span = offcutSpan(offcut?.length, pastHome(cutter.position + (offcut?.length || 0)) - from),
          stub = held.getPointAtLength(span)
        const piece = offcut
          ? `<g data-part="mmu-offcut" transform="translate(0 ${fall * 70})" opacity="${1 - fall}"><path d="M${start.x} ${start.y} L${stub.x} ${stub.y}" fill="none" stroke="#${translucent(offcut.color || DEFAULT_COLOR, offcut.alpha)}" stroke-width="7"/>${offcut.tip_shape === 'square' ? '' : shapedTip(span, offcut.color || DEFAULT_COLOR, 'mmu-offcut-tip', offcut.hair_length ?? 15, held)}</g>`
          : ''
        svg += `<g data-part="mmu-cut-section" data-slide="${pressed}"><path d="${line(points)}" fill="none" stroke="var(--scene-background, white)" stroke-width="22"/><path d="${bent(pressed)}" fill="none" stroke="var(--scene-tube-border, #b1c4d2)" stroke-width="19.25"/><path d="${bent(pressed)}" fill="none" stroke="var(--scene-tube, #edf4f8)" stroke-width="14.75"/>${piece}</g>`
      }
      const formTip = s.configuration?.parameters?.[s.units?.indexOf(s.unit) ?? 0]?.form_tip_macro
      const link = onMmu ? macroLink('_MMU_SERVO_CUTTER', 'MMU servo cutter') : macroLink(formTip, 'Tip-forming macro')
      // The triangle tip rests at the 20px tube's outer wall, then crosses it.
      const x = pt.x - direction * 10 + direction * 20 * pressed
      svg += `<g class="cutter-blade" aria-label="${onMmu ? 'MMU servo cutter' : cutter.before_extruder ? 'Cutter before extruder' : 'Cutter inside extruder'}"><path data-part="blade" data-pressed="${pressed}" d="M${x} ${pt.y} l${-direction * 38} -4.5 v9 Z" fill="var(--scene-nozzle, #9cafbe)" stroke="var(--scene-spoke, #526f86)"/><g data-part="cutter-icon" ${link} transform="translate(${x - direction * 53} ${pt.y}) scale(${direction} 1)" fill="none" stroke="#53b9b0" stroke-width="1.6" stroke-linecap="round"><rect x="-9" y="-7" width="19" height="14" stroke="none" fill="transparent"/><circle cx="-5" cy="-3.6" r="2.4"/><circle cx="-5" cy="3.6" r="2.4"/><path d="M-3 -2.2 L8 3.6 M-3 2.2 L8 -3.6"/></g></g>`
    }
    Object.assign(c, { svg })
  }

  // Fades over the whole scene, then the markup goes into the page and retained nodes are mounted
  function finish(c) {
    let {
      s,
      spoolRequests,
      gate,
      svg,
      unitSensors,
      constrained,
      filamentDash,
      fullTipOpacity,
      slidingRack,
      rackArrows,
      rackFade,
      bowdenReach,
      enclosurePaths,
      mmuOffset,
    } = c
    // Away from the exit, everything attached to the MMU side fades: Bowden, branches, gears, sensors, tips.
    // The mask covers only the scene above the unit enclosures, down to the top of their covers, and the MMU side
    // (left of the buffer's centre, clear of the toolhead labels), so the rack, the toolhead and the top of the
    // Bowden stay put. A unit's row of markers is its own, and stays with it.
    svg = c.enclosure + c.branches + svg
    // Hidden, the MMU side is cut off from the cover's top upwards
    const reachCut = 195 + bowdenReach * (320 + mmuOffset)
    svg = `<defs><linearGradient id="bowden-reach-gradient" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="${reachCut - 40}" y2="${reachCut}"><stop stop-color="white"/><stop offset="1" stop-color="black"/></linearGradient><mask id="bowden-reach-fade" maskUnits="userSpaceOnUse" x="-1000" y="-100" width="3000" height="4000"><rect x="-1000" y="-100" width="3000" height="4000" fill="white"/><rect x="-1000" y="0" width="${1000 + BUFFER_CENTER_X}" height="${474 + mmuOffset}" fill="url(#bowden-reach-gradient)"/><path d="${enclosurePaths}" fill="white"/></mask></defs><g mask="url(#bowden-reach-fade)">${svg}</g>`
    // The scene is rebuilt every frame: put keyboard focus back on the same control afterwards.
    const focused = document.activeElement?.closest?.('#scene [data-part], #scene [data-parameter]')
    const focusKeys = focused
      ? ['part', 'gate', 'direction', 'parameter'].filter((key) => focused.dataset[key] !== undefined)
      : []
    host.innerHTML = rackFade
      ? `${rackFadeMask(rackFade)}<g mask="url(#rack-edge-fade)">${svg}</g>${rackArrows}`
      : svg + rackArrows
    if (focused)
      host
        .querySelector(focusKeys.map((key) => `[data-${key}="${CSS.escape(focused.dataset[key])}"]`).join(''))
        ?.focus({ preventScroll: true })
    for (const [index] of spoolRenderers) {
      if (!spoolRequests.has(index)) spoolRenderers.delete(index)
    }
    for (const spoolHost of host.querySelectorAll('[data-part="espooler"]')) {
      const index = Number(spoolHost.dataset.gate)
      let renderer = spoolRenderers.get(index)
      if (!renderer) {
        renderer = new SpoolRenderer(spoolHost)
        spoolRenderers.set(index, renderer)
      }
      renderer.update(spoolRequests.get(index))
      renderer.mount(spoolHost)
    }
    const raised = [$('encoder-marker'), ...host.querySelectorAll('[data-part="td1"]')].filter(Boolean)
    if (raised.length) {
      // Raised above the spools, but still faded with the rest of the MMU side.
      const layer = document.createElementNS('http://www.w3.org/2000/svg', 'g')
      layer.setAttribute('mask', 'url(#bowden-reach-fade)')
      layer.append(...raised)
      host.append(layer)
    }
    const excessLabel = $('bowden-excess')
    if (excessLabel) {
      const bounds = $('bowden-length').getBBox()
      excessLabel.setAttribute('text-anchor', 'middle')
      for (const line of excessLabel.querySelectorAll('tspan')) line.setAttribute('x', bounds.x + bounds.width / 2)
    }
    $('filament').setAttribute('stroke-dasharray', filamentDash)
    $('filament').setAttribute('opacity', fullTipOpacity * (s.gate_eject?.gate === gate ? 1 - s.gate_eject.fade : 1))
    $('filament').setAttribute('visibility', slidingRack || spoolFill(s, gate) === 0 ? 'hidden' : 'visible')
    const encoderTitle = host.querySelector('.encoder-offset-title')
    if (encoderTitle)
      host
        .querySelector('.encoder-offset-value')
        .setAttribute('x', Number(encoderTitle.parentNode.getAttribute('x')) - encoderTitle.getComputedTextLength() / 2)
    for (const title of host.querySelectorAll('.parking-title'))
      title.nextSibling.setAttribute(
        'x',
        Number(title.parentNode.getAttribute('x')) + title.getComputedTextLength() / 2,
      )
    return { warnings: constrained.warnings, unitSensors }
  }
  // A filament's color as drawn, with its alpha where it is translucent, as its spool is wound
  const gateShade = (s, gate) => translucent(s.gate_colors[gate] || DEFAULT_COLOR, s.gate_color_alpha?.[gate])
  const incomingShade = (s) => translucent(s.filament?.incoming_color || DEFAULT_COLOR, s.filament?.incoming_alpha)
  function render(nextView, nextSettings) {
    view = nextView
    settings = nextSettings
    const { viewMode, offline, live, paused, playing, played, events, sensorPulse, event: e, state: s } = view
    // What the parts share for this frame: each reads what it needs and adds what it works out
    const c = { viewMode, offline, live, paused, playing, played, events, sensorPulse, e, s }
    for (const part of [
      pathLayout,
      branchParks,
      pathSensors,
      gateScales,
      selectedTip,
      rack,
      tips,
      syncIndicators,
      references,
      sensors,
      gears,
      devices,
      parking,
      nozzle,
      purge,
      cutters,
    ])
      part(c)
    return finish(c)
  }
  const returnRackFor = (script) => {
    if (rackManualShift !== 0 && rackReturnsFor(script)) {
      rackManualShift = 0
      draw()
    }
  }
  return {
    render,
    advanceSpools,
    updateSpoolMotion,
    returnRackWhenIdle,
    returnRackFor,
    resetSpoolArrows: () => spoolArrowVisibility.clear(),
    clear: () => host.replaceChildren(),
  }
}
