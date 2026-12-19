/*
 * Happy Hare Console
 * Scene model: references and dimensions
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The toolhead's reference lines and cooling tube measurements, and where an unload and a preload park the
 *       filament, each measured from its own endstop
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { BOWDEN_EXIT_X as EXIT, EXTRUDER_X as E } from '../../core/scene-geometry.ts'
import {
  parkedSpan,
  clearLabelY,
  dimensionFollowsTip,
  filamentAbsent,
  parkingDimensions,
  parkingSpanEnd,
  toolheadReferences,
  coolingTubeMeasurements,
  cutMeasurements,
} from '../../core/parking.ts'
import { parkedAt, preloadPark } from '../../core/scene-state.ts'
import { offcutSpan } from '../../core/filament-motion.ts'
import { finite, short as sensorName, round1, dimensionArrow, spanArrow } from '../../core/util.ts'
import { t } from '../../core/i18n.ts'
import { BYPASS_UNIT } from '../../core/bypass.ts'
import type { Frame, Link } from './context.ts'
import type { pathLayout } from './path.ts'
import type { pathSensors } from './sensors.ts'
import type { gateScales } from './scales.ts'
import type { selectedTip } from './tip.ts'
import type { syncIndicators } from './indicators.ts'

type Context = Frame &
  ReturnType<typeof pathLayout> &
  ReturnType<typeof pathSensors> &
  ReturnType<typeof gateScales> &
  ReturnType<typeof selectedTip> &
  ReturnType<typeof syncIndicators>

// A reference's label, with the line that leads to it where it has one. `titled` wraps the text for the style sheet
interface Reference {
  d: string | null
  link: Link
  x: number
  y: number
  text: string
  titled: boolean
  // Beside a span of its own, with no line to it
  beside?: boolean
  // The span of one that follows from another setting, drawn dimmer with its name
  derived?: string
  // What sets it, drawn and named only while it is pointed at
  hint?: { d: string; x: number; y: number; text: string }
  // A smaller line of its own beside the nozzle tip, level with the retraction on its other side
  note?: { text: string; x: number; y: number }
}

// An arrow from one height to another, with its head where it ends
const arrowTo = (x: number, from: number, to: number) => {
  const back = Math.sign(from - to) * 4
  return `M${x} ${from} V${to} M${x - 3} ${to + back} L${x} ${to} L${x + 3} ${to + back}`
}
// A distance from the homing point: one head, at its far end, outside a span too short to hold it
const fromHome = (x: number, home: number, to: number) => {
  const way = Math.sign(to - home) || 1
  return Math.abs(to - home) >= 14
    ? arrowTo(x, home, to - way * 2)
    : `M${x} ${home} V${to} M${x - 3} ${to + way * 4} L${x} ${to} L${x + 3} ${to + way * 4}`
}
// Where the spans left of the toolhead stand: the references' own, and one nearer the filament
const SPAN_X = E - 55,
  NEAR_X = E - 40
// Where a cut fragment's stop lines end, just short of the heater block
const STOP_X = E - 51
// From the references' spans out to a cut fragment's
const FRAGMENT_GAP = 7
// From the filament to just clear of the extruder's gears on the cutter's side, under its wedge
const PAST_GEARS = 38

export function references(c: Context) {
  const { s, dimensionLink, tube, length, progress, extruderGearY, nozzleDiameter } = c
  // Nozzle-relative reference guides, matching the documentation diagrams.
  const at = (position: number) => tube.getPointAtLength(progress(position) * length).y
  const refs = toolheadReferences(s)
    .map((ref) => ({ ...ref, y: at(ref.position) }))
    .sort((a, b) => a.y - b.y)
  let previousLabelY = -Infinity
  const lines: Reference[] = []
  for (const ref of refs) {
    if (ref.kind === 'blade' && ref.y < extruderGearY) {
      lines.push({
        d: null,
        link: dimensionLink('blade', t('Scene.Dimensions.Blade')),
        x: E + 86,
        y: ref.y,
        text: t('Scene.Measured', { name: t('Scene.Dimensions.Blade'), mm: round1(ref.distance) }),
        titled: true,
      })
      continue
    }
    if (ref.kind === 'extruder-sensor' && ref.gap != null) {
      const gearY = (refs.find((item) => item.kind === 'extruder-entry') as { y: number }).y
      const top = Math.min(ref.y, gearY) + 2,
        bottom = Math.max(ref.y, gearY) - 2
      lines.push({
        d: `M${E - 25} ${ref.y} H${E - 70} ${dimensionArrow(E - 55, top, bottom)}`,
        link: dimensionLink('extruder-to-entry', t('Scene.Dimensions.ExtruderToEntry')),
        x: E - 63,
        y: (ref.y + gearY) / 2,
        text: t('Scene.Measured', { name: t('Scene.Dimensions.ExtruderToEntry'), mm: round1(ref.gap) }),
        titled: false,
      })
      continue
    }
    const labelY = Math.max(ref.y, previousLabelY + 17)
    previousLabelY = labelY
    lines.push({
      d: `M${ref.kind === 'extruder-entry' ? E - 46 : E - 25} ${ref.y} H${E - 55} L${E - 70} ${labelY}`,
      link: dimensionLink(ref.kind, ref.label),
      x: E - 76,
      y: labelY,
      text: t('Scene.Measured', { name: ref.label, mm: round1(ref.distance) }),
      titled: true,
      ...(ref.kind === 'nozzle'
        ? { note: { text: t('Scene.NozzleSize', { mm: nozzleDiameter }), x: E - 19, y: 462.5 } }
        : {}),
    })
  }
  // What a cut leaves: an arrow down from the blade as far as what is cut off is pushed on, and a span over where it
  // then lies. Pointing at the span shows the retract that sets its length, up from the nozzle
  const cut = cutMeasurements(s)
  let pushback: string | null = null
  if (cut) {
    const bladeY = at(cut.blade),
      pushedY = at(cut.pushed),
      restY = at(cut.rest),
      nozzleY = at(cut.nozzle),
      drawnY = at(cut.drawn)
    // The fragment's span is left of the references' own, where its retract appears; nearer the filament instead
    // where it would lie across theirs
    const gearsY = refs.find((ref) => ref.kind === 'extruder-entry')?.y,
      sensor = refs.find((ref) => ref.kind === 'extruder-sensor' && ref.gap != null)
    const across =
      sensor && finite(gearsY) && pushedY < Math.max(sensor.y, gearsY) && restY > Math.min(sensor.y, gearsY)
    const x = across ? NEAR_X : SPAN_X - FRAGMENT_GAP
    // Its stop lines run out to the names, or are short ones about a span nearer the filament
    const stopX = across ? x + 6 : STOP_X,
      stopEnd = across ? x - 6 : E - 70
    const names = lines.filter((line) => line.x < E).map((line) => line.y)
    const clear = (y: number) => names.every((other) => Math.abs(other - y) >= 12)
    // A name beside a span on the left, at the clear height nearest its middle; failing that below it, at the end
    // of a line
    const named = (x: number, top: number, bottom: number) => {
      const middle = (top + bottom) / 2,
        reach = Math.max(0, (bottom - top) / 2 - 4)
      let y: number | undefined
      for (let off = 0; off <= reach && y === undefined; off++) y = [middle + off, middle - off].find(clear)
      const found = y !== undefined
      for (let down = 0; y === undefined; down++) if (clear(bottom + down)) y = bottom + down
      names.push(y)
      return { d: found ? null : `M${x} ${middle} L${E - 70} ${y}`, beside: found, x: found ? x - 8 : E - 76, y }
    }
    // The pushback is beside the cutter where that is above the gears, clear of them; below them it carries on down
    // from the blade's own line, into the fragment's span. One of nothing is still named, to be set
    const pushes = pushedY - bladeY >= 0.5
    const pushbackName = {
      link: dimensionLink('pushback', t('Scene.Dimensions.CutPushback')),
      text: t('Scene.Measured', { name: t('Scene.Dimensions.CutPushback'), mm: round1(cut.pushback) }),
      titled: false,
    }
    if (bladeY < extruderGearY) {
      const past = tube.getPointAtLength(progress(cut.blade) * length).x + PAST_GEARS
      pushback = pushes
        ? arrowTo(past, bladeY, pushedY)
        : `M${past} ${bladeY} V${bladeY + 8} M${past - 3} ${bladeY + 8} H${past + 3}`
      lines.push({ ...pushbackName, d: null, x: past + 8, y: Math.max((bladeY + pushedY) / 2, bladeY + 13) })
    } else if (pushes) {
      pushback = arrowTo(x, bladeY, pushedY)
      lines.push({ ...pushbackName, ...named(x, bladeY, pushedY) })
    } else {
      // Under the blade's name, on a line from the blade's
      let y = bladeY + 14
      while (!clear(y)) y++
      names.push(y)
      lines.push({ ...pushbackName, d: `M${SPAN_X} ${bladeY} L${E - 70} ${y}`, x: E - 76, y })
    }
    // Too short a span for arrowheads inside it has them outside, pointing in
    const inside = restY - pushedY >= 14
    const fragmentName = named(x, pushedY, restY)
    // The retract is named at its middle, or below the fragment's arrow where that reaches lower, clear of the names
    const lowest = nozzleY - 12
    let hintY = Math.min(lowest, Math.max((drawnY + nozzleY) / 2, restY + (inside ? 8 : 12)))
    while (hintY < lowest && !clear(hintY)) hintY++
    lines.push({
      ...fragmentName,
      derived:
        `M${stopX} ${pushedY} H${stopEnd} M${stopX} ${restY} H${stopEnd} ` +
        (inside ? spanArrow(x, pushedY, restY) : dimensionArrow(x, pushedY, restY, -4)),
      link: dimensionLink('cut-fragment', t('Scene.Dimensions.CutFragment')),
      text: t('Scene.Measured', { name: t('Scene.Dimensions.CutFragment'), mm: round1(cut.fragment) }),
      titled: false,
      hint: {
        d: arrowTo(SPAN_X, nozzleY, drawnY),
        x: (hintY > restY + 6 ? SPAN_X : Math.min(x, SPAN_X)) - 8,
        y: hintY,
        text: t('Scene.Measured', { name: t('Scene.Dimensions.CutRetract'), mm: round1(cut.retract) }),
      },
    })
  }
  const measured = coolingTubeMeasurements(s)
  let cooling = null
  if (measured) {
    const startY = tube.getPointAtLength(progress(measured.start) * length).y
    const endY = tube.getPointAtLength(progress(measured.end) * length).y
    cooling = {
      startY,
      endY,
      arrow: spanArrow(E - 55, startY, endY),
      position: {
        link: dimensionLink('cooling-tube', t('Scene.Dimensions.CoolingTube')),
        text: t('Scene.Measured', { name: t('Scene.Dimensions.CoolingTube'), mm: round1(measured.position) }),
      },
      length: {
        link: dimensionLink('cooling-tube-length', t('Scene.Dimensions.CoolingTubeLength')),
        y: (startY + endY) / 2,
        text: t('Scene.Measured', { name: t('Scene.Dimensions.CoolingTubeLength'), mm: round1(measured.length) }),
      },
    }
  }
  return {
    referenceDrawing: {
      lines,
      cooling,
      pushback,
    },
  }
}

// From the center of a merged selector's right-most tube to a parking dimension beside it
const PARK_DIMENSION_GAP = 22
// A dimension: its line, and its label with the value under it, centered once the label has been measured
interface Dimension {
  part: string
  endstop: string | null
  open: boolean
  d: string
  link: Link
  x: number
  y: number
  title: string
  // Under the title; a dimension without one is a single line
  value?: string
}

export function parking(c: Context) {
  const { s, gate, gateScale, homeSensor, homeEndstop, unitSensors, presenceSensors, sensorPoint, encoderPoint } = c
  const { tube, dimensionLink, virtual, encoderPark, descentX, hardwareOffset, pastHome, selectedTip } = c
  const { constrained, directFeed } = c
  const dimensions: Dimension[] = []
  // A bypass of its own passes no gate: nothing parks on it
  if (!(s.gate >= 0) || !gateScale || s.rack_unit === BYPASS_UNIT) return { parkingDrawing: dimensions }
  const merged = virtual as NonNullable<typeof virtual>
  const home = (homeEndstop === 'encoder' ? s.layout.mmu_encoder : homeSensor?.[1].position) as number
  let previousLabelY = -Infinity,
    previousEndstop: string | null = null
  const parks = parkingDimensions(s)
  // Just right of a merged selector's tubes at a height: they draw together towards the merge, so a dimension is
  // placed by its lower end, where they are widest
  const besideTubes = (y: number) => {
    const lean = Math.max(0, Math.min(1, (merged.shoulder - y) / (merged.shoulder - merged.hub)))
    return Math.max(...merged.branches.map((branch) => branch.x + (EXIT - branch.x) * lean)) + PARK_DIMENSION_GAP
  }
  for (const d of parks) {
    const sensor =
      d.endstop === 'encoder'
        ? null
        : unitSensors.find(
            ([name, device]) =>
              finite(device.position) && [d.endstop, `${d.endstop}_${gate}`].includes(sensorName(name)),
          )
    if (d.endstop !== 'encoder' && !sensor) continue
    const from = sensor ? sensorPoint(...sensor) : encoderPoint()
    const mm = `${d.distance > 0 ? '+' : ''}${round1(d.distance)}`
    const open = d.endstop === 'extruder'
    let shape, x, y
    if (open && directFeed) {
      // Marked at the park, in the gate's branch: the extruder it is measured from is too far to draw to scale
      const parkY = tube.getPointAtLength(gateScale(home + d.distance)).y,
        tip = parkY - 26
      const at = besideTubes(parkY)
      const labelY = clearLabelY(parkY - 13, previousLabelY)
      previousLabelY = labelY
      shape = `M${at - 6} ${parkY} H${at + 6} M${at} ${parkY} V${tip} M${at - 3} ${tip + 4} L${at} ${tip} L${at + 3} ${tip + 4}`
      x = at + 10
      y = labelY
    } else if (open) {
      // Parked back up the Bowden, far from anything drawn to scale: the arrow only shows which way
      const at = E + 82,
        way = d.distance > 0 ? 1 : -1,
        tip = from.y + way * 26
      shape = `M${at - 6} ${from.y} H${at + 6} M${at} ${from.y} V${tip} M${at - 3} ${tip - way * 4} L${at} ${tip} L${at + 3} ${tip - way * 4}`
      x = at + 8
      y = from.y + way * 13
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
      const along = parkedSpan(position, parkedHere ? (s.tips[gate] as number) : NaN, nominal, selectedTip)
      const scaled = tube.getPointAtLength(along).y
      const parkY = parkingSpanEnd(from.y, scaled, d.distance)
      // A second dimension from the same endstop stands beside the first, and it stays put as the endstop climbs
      // the slanted Bowden. The names of the sensors and the encoder are on the other side
      const first = virtual ? besideTubes(Math.max(from.y, parkY)) : descentX(360 + hardwareOffset) + 30,
        at = first + (d.endstop === previousEndstop ? 12 : 0)
      const labelX = first + 10 + (parks.filter((other) => other.endstop === d.endstop).length > 1 ? 12 : 0)
      previousEndstop = d.endstop
      const labelY = clearLabelY((from.y + parkY) / 2, previousLabelY)
      previousLabelY = labelY
      shape =
        `M${at - 6} ${from.y} H${at + 6}` +
        (Math.abs(parkY - from.y) < 1 ? '' : ` M${at - 6} ${parkY} H${at + 6} ${fromHome(at, from.y, parkY)}`)
      x = labelX
      y = labelY
    }
    dimensions.push({
      part: 'parking-dimension',
      endstop: d.endstop,
      open,
      d: shape,
      link: dimensionLink(d.preload ? 'preload-parking' : 'gate-parking', d.label),
      x,
      y,
      // The gate's own park is named on one line
      ...(d.preload
        ? { title: d.label, value: t('Scene.Length', { mm }) }
        : { title: t('Scene.Measured', { name: t('Scene.Dimensions.Parking'), mm }) }),
    })
  }
  // The cutter at the MMU is measured from the gate homing endstop, the other way from the parks
  const cutter = s.cutters?.find((item) => item.kind === 'mmu')
  if (cutter && finite(cutter.blade_pos) && (homeEndstop === 'encoder' || homeSensor)) {
    const from = homeSensor ? sensorPoint(...homeSensor) : encoderPoint()
    const bladeY = virtual
      ? from.y - (pastHome(cutter.position) - pastHome(home))
      : tube.getPointAtLength(pastHome(cutter.position)).y
    const at = virtual ? besideTubes(Math.max(from.y, bladeY)) : descentX(360 + hardwareOffset) + 30
    // Each in a column of its own, stepping in from the parks' towards the tube where there is room beside it
    const bladeX = at - (virtual ? 0 : 8),
      cutX = bladeX - 8
    dimensions.push({
      part: 'blade-dimension',
      endstop: null,
      open: false,
      d: `M${bladeX - 4} ${from.y} H${at + 6} M${bladeX - 4} ${bladeY} H${bladeX + 4} ${fromHome(bladeX, from.y, bladeY)}`,
      link: dimensionLink('blade-position', t('Scene.Dimensions.BladePosition')),
      // Beside its own line, unless a park's line runs the same way from the endstop
      x: virtual || parks.some((park) => park.distance > 0) ? at + 10 : bladeX + 8,
      y: (from.y + bladeY) / 2,
      title: t('Scene.Measured', {
        name: t('Scene.Dimensions.BladePos'),
        mm: `${cutter.blade_pos > 0 ? '+' : ''}${round1(cutter.blade_pos)}`,
      }),
    })
    // What is fed past the blade to be cut off carries on from it, as long as the offcut is drawn
    if (finite(cutter.cut_length) && cutter.cut_length > 0) {
      const drawn = pastHome(cutter.position),
        length = offcutSpan(cutter.cut_length, pastHome(cutter.position + cutter.cut_length) - drawn)
      const endY = virtual ? bladeY - length : tube.getPointAtLength(drawn + length).y
      const way = Math.sign(endY - bladeY) || -1
      const top = Math.min(bladeY, endY),
        bottom = Math.max(bladeY, endY)
      dimensions.push({
        part: 'cut-length-dimension',
        endstop: null,
        open: false,
        d: `M${cutX - 4} ${bladeY} H${bladeX - 4} M${cutX - 4} ${endY} H${cutX + 4} ${bottom - top >= 14 ? spanArrow(cutX, bladeY, endY) : dimensionArrow(cutX, top, bottom, -4)}`,
        link: dimensionLink('cut-length', t('Scene.Dimensions.CutLength')),
        x: cutX + 8,
        // Clear of the blade's line
        y: bladeY + way * Math.max(Math.abs(endY - bladeY) / 2, 8),
        title: t('Scene.Measured', { name: t('Scene.Dimensions.CutLength'), mm: round1(cutter.cut_length) }),
      })
    }
  }
  return { parkingDrawing: dimensions }
}
