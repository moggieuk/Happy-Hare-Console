/*
 * Happy Hare Console
 * Scene model: the selected tip
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The selected gate's tip as drawn: on the gate's scale, held by the sensors, carried through a move and
 *       withdrawn
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import {
  coneSeat,
  bladeDrawnPosition,
  heldAtGears,
  heldByGateSensors,
  constrainFilament,
  movingTip,
  visualTip,
  withdrawTip,
  drawnStart,
} from '../../core/filament-motion.ts'
import { isBypass } from '../../core/bypass.ts'
import { clamp01, finite, short as sensorName } from '../../core/util.ts'
import type { SceneState } from '../../core/types.ts'
import { GEAR_Y, SPOOL_TIP } from './context.ts'
import type { Frame, Memory } from './context.ts'
import type { pathLayout } from './path.ts'
import type { branchParks } from './parks.ts'
import type { pathSensors, Sensor } from './sensors.ts'
import type { gateScales } from './scales.ts'

type Context = Frame &
  ReturnType<typeof pathLayout> &
  ReturnType<typeof branchParks> &
  ReturnType<typeof pathSensors> &
  ReturnType<typeof gateScales>

// The bypass is fed by hand the length of its tube, and taken out again: quick, but seen
const BYPASS_FEED_MS = 700

function withdrawnTip(m: Memory, gate: number, tip: number, empty: boolean, spool: number, duration: number) {
  m.withdrawal = withdrawTip(m.withdrawal, {
    gate,
    tip,
    empty,
    spool,
    duration,
    now: m.hooks.now(),
    animate: !m.settings.reducedMotion,
  })
  if (m.withdrawal.tween && !m.withdrawal.tween.done) m.hooks.requestFrame()
  return m.withdrawal.tip
}

export function selectedTip(m: Memory, c: Context) {
  const {
    branchOpacity,
    e,
    ejectTravel,
    end,
    entry,
    gate,
    gateScale,
    hardwareOffset,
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
  let schematicTip: number | null = null
  // Where a tip position is drawn along the path, before any sensor holds it back
  const rawTip = tip
  let drawnAt = pathDistance
  // UNKNOWN uses an illustrative endpoint between the MMU gears and its outlet.
  if (s.gate >= 0 && s.filament_pos === -1 && e.kind !== 'movement')
    tip = tipAtPathDistance(virtual ? virtual.parkDistance : 570 - 381)
  if (s.gate >= 0 && s.filament_pos >= 0 && tip < entry && gateScale) {
    tip = bladeDrawnPosition(
      tip,
      homeAt as number,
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
  c.useSchematic(schematicDistance)
  const coneOffset = s.tip_shapes?.[gate] === 'cone' ? tipScale : 0
  // Apply recorded transitions where the drawn tip crosses, after schematic Bowden scaling.
  const displayedSensors: Sensor[] = unitSensors.map(([name, device]) => {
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
        {
          ...device,
          state: (schematicTip ?? pathDistance(tip)) >= schematicDistance(device.position as number) - 1e-6,
        },
      ]
    }
    return [name, device]
  })
  const presenceSensors = displayedSensors
    .filter(
      ([name, d]) =>
        (!virtual || !/_\d+$/.test(name) || Number((name.match(/_(\d+)$/) as RegExpMatchArray)[1]) === gate) &&
        !isBufferSensor(name) &&
        !name.includes('encoder') &&
        !isTouchSensor(name) &&
        d.position !== null,
    )
    .map(([name, d]) => {
      const short = name.split(':').at(-1) as string
      const at = d.position as number
      const position =
        /^mmu_(?:entry|exit)(?:_\d+)?$/.test(short) || short === 'mmu_shared_exit'
          ? mmuDistanceAtY(sensorPoint(name, d).y)
          : schematicDistance(at)
      // An encoder-derived tip may differ from a sensor by the encoder's movement threshold,
      // 1.5 x resolution as in Happy Hare's movement_min(); that much is not worth a warning
      const encoder = s.devices?.[`${s.unit}:encoder`] as { resolution?: number } | undefined
      const slack = 1.5 * (encoder?.resolution || 0)
      return {
        ...d,
        name,
        position,
        tolerance: slack ? Math.abs(pathDistance(at + slack) - pathDistance(at)) : 0,
      }
    })
  const fragments = s.retained_segment
    ? [{ start: pathDistance(s.retained_segment.start), end: pathDistance(s.retained_segment.end) }]
    : []
  const tail = s.tails[gate] === null ? null : pathDistance(s.tails[gate] as number)
  // A tip resolved from status has already been held to the sensors; holding it again here would make it jump.
  // Parked, only the gate's own sensors are left to hold it
  const constrained: { tip: number; warnings: string[] } = s.tip_resolved
    ? {
        tip:
          s.filament_pos === 0
            ? heldByGateSensors(schematicTip ?? pathDistance(tip), tail, presenceSensors)
            : Math.max(0, schematicTip ?? pathDistance(tip)),
        warnings: [],
      }
    : constrainFilament(
        schematicTip ?? pathDistance(tip),
        tail,
        presenceSensors,
        fragments,
        (s.sensor_conflicts || []) as string[],
      )
  // The gate's own filament, not a piece cut from it or one of unknown place, stays at the gears while the gate has it
  const atGears = (drawn: number, state: SceneState) =>
    state.gate >= 0 && state.filament_pos >= 0 && tail === null && !isBypass(state, gate)
      ? heldAtGears(drawn, mmuDistanceAtY(GEAR_Y + hardwareOffset), gate, state)
      : drawn
  // The animated tip runs between the two states as the toolhead sensors allow them to be shown;
  // the frame after the move shows the settled state
  const after = e.settled_state || e.state,
    moving = playing && e.kind === 'movement' && e.before?.gate === s.gate && e.state
  const from = moving ? visualTip(e.before as SceneState, gate) : NaN,
    to = moving
      ? (e.state.tips[gate] as number) + (visualTip(after, gate) as number) - (after.tips[gate] as number)
      : NaN
  // A move's tip is carried between where each end holds it, the gears included
  const carried = Boolean(playing) && finite(from) && finite(to) && from !== to
  if (carried) {
    const before = e.before as SceneState
    // A sensor's hold must not make the tip stall and then jump: carry it smoothly across the move
    const held = (position: number, state: SceneState) =>
      atGears(
        constrainFilament(
          drawnAt(position),
          tail,
          presenceSensors.map((d) => ({ ...d, state: state.sensors?.[d.name]?.state ?? d.state })),
          fragments,
        ).tip,
        state,
      )
    // The move leaves from where the tip was last drawn and arrives where the settled frame will draw it
    if (m.moveHold?.seq !== e.seq)
      m.moveHold = {
        seq: e.seq,
        start: (drawnStart(m.lastTip, gate, from, Boolean(playing?.reverse)) ?? held(from, before)) - drawnAt(from),
      }
    constrained.tip = movingTip(
      schematicTip ?? pathDistance(tip),
      clamp01((rawTip - from) / (to - from)),
      m.moveHold.start,
      held(after.tips[gate] as number, after) - drawnAt(to),
    )
    // A sensor that changes during the move does so as the drawn tip reaches it
    for (const d of presenceSensors) {
      if (d.assumed || before.sensors?.[d.name]?.state === after.sensors?.[d.name]?.state) continue
      const shown = displayedSensors.find(([name]) => name === d.name)?.[1]
      if (shown) shown.state = constrained.tip >= d.position - 1e-6
    }
  }
  // which hold it throughout where they do at both ends
  const held = (state: SceneState) => atGears(-Infinity, state) > -Infinity
  if (!carried) constrained.tip = atGears(constrained.tip, s)
  else if (held(e.before as SceneState) && held(after))
    constrained.tip = Math.max(constrained.tip, mmuDistanceAtY(GEAR_Y + hardwareOffset))
  m.lastTip = { gate, raw: rawTip, drawn: constrained.tip }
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
  const selectedTip = withdrawnTip(m, gate, retractedTip, emptyGate, spoolTip, isBypass(s, gate) ? BYPASS_FEED_MS : 450)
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
  const start = s.tails[gate] === null ? 0 : pathDistance(s.tails[gate] as number),
    stop = Math.max(0, selectedTip - coneOffset + bodyLead)
  const filamentDash = `0 ${start} ${Math.max(0, stop - start)} ${length + 1}`
  return {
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
    // The bypass's filament is seen leaving, though its slot is empty at once
    withdrawing: isBypass(s, gate) && Boolean(m.withdrawal?.tween && !m.withdrawal.tween.done),
    selectedTip,
    shapedTipOpacity,
  }
}
