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
import { finite, short as sensorName, round1, dimensionArrow, spanArrow } from '../../core/util.ts'
import { t } from '../../core/i18n.ts'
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
  // A smaller line of its own beside the nozzle tip, level with the retraction on its other side
  note?: { text: string; x: number; y: number }
}

export function references(c: Context) {
  const { s, dimensionLink, tube, length, progress, extruderGearY, nozzleDiameter } = c
  // Nozzle-relative reference guides, matching the documentation diagrams.
  const refs = toolheadReferences(s)
    .map((ref) => ({ ...ref, y: tube.getPointAtLength(progress(ref.position) * length).y }))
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
  // What a cut is expected to leave, where it is pushed to: beside the toolhead, clear of the blade and its name
  const left = cutMeasurements(s)
  let cut = null
  if (left) {
    const startY = tube.getPointAtLength(progress(left.start) * length).y
    const endY = tube.getPointAtLength(progress(left.end) * length).y
    cut = {
      startY,
      endY,
      arrow: spanArrow(E + 56, startY, endY),
      pushback: {
        link: dimensionLink('pushback', t('Scene.Dimensions.Pushback')),
        text: t('Scene.Measured', { name: t('Scene.Dimensions.Pushback'), mm: round1(left.pushback) }),
      },
      fragment: {
        link: dimensionLink('cut-fragment', t('Scene.Dimensions.CutFragment')),
        y: Math.max((startY + endY) / 2, startY + 12),
        text: t('Scene.Measured', { name: t('Scene.Dimensions.CutFragment'), mm: round1(left.fragment) }),
      },
    }
  }
  return { referenceDrawing: { lines, cooling, cut } }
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
  value: string
}

export function parking(c: Context) {
  const { s, gate, gateScale, homeSensor, homeEndstop, unitSensors, presenceSensors, sensorPoint, encoderPoint } = c
  const { tube, dimensionLink, virtual, encoderPark, descentX, hardwareOffset, pastHome, selectedTip } = c
  const { constrained, directFeed } = c
  const dimensions: Dimension[] = []
  if (!(s.gate >= 0) || !gateScale) return { parkingDrawing: dimensions }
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
    const value = t('Scene.Length', { mm: `${d.distance > 0 ? '+' : ''}${round1(d.distance)}` })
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
      // Too short a span for arrowheads inside it has them outside, pointing in
      const span = Math.abs(parkY - from.y),
        top = Math.min(from.y, parkY),
        bottom = Math.max(from.y, parkY)
      shape =
        `M${at - 6} ${from.y} H${at + 6}` +
        (span < 1
          ? ''
          : ` M${at - 6} ${parkY} H${at + 6} ${span >= 14 ? spanArrow(at, from.y, parkY) : dimensionArrow(at, top, bottom, -4)}`)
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
      title: d.label,
      value,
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
    const span = Math.abs(bladeY - from.y),
      top = Math.min(from.y, bladeY),
      bottom = Math.max(from.y, bladeY)
    dimensions.push({
      part: 'blade-dimension',
      endstop: null,
      open: false,
      d: `M${at - 6} ${from.y} H${at + 6} M${at - 6} ${bladeY} H${at + 6} ${span >= 14 ? spanArrow(at, from.y, bladeY) : dimensionArrow(at, top, bottom, -4)}`,
      link: dimensionLink('blade-position', t('Scene.Dimensions.BladePosition')),
      x: at + 10,
      y: (from.y + bladeY) / 2,
      title: t('Scene.Dimensions.BladePosition'),
      value: t('Scene.Length', { mm: `${cutter.blade_pos > 0 ? '+' : ''}${round1(cutter.blade_pos)}` }),
    })
  }
  return { parkingDrawing: dimensions }
}
