/*
 * Happy Hare Console
 * Scene model: path sensors
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The unit's sensors, the encoder and the scanners, each at its place on the path
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { TD1_TOP, EXTRUDER_X as E } from '../../core/scene-geometry.ts'
import { mergedDevicePositions, encoderReference, gateDevicePositions, gateEncoders } from '../../core/parking.ts'
import { measurePath } from '../../core/path-measure.ts'
import type { MeasuredPath } from '../../core/path-measure.ts'
import { finite, short as sensorName } from '../../core/util.ts'
import type { SensorReading } from '../../core/types.ts'
import { td1Scanner } from '../td1.ts'
import type { Scanner } from '../td1.ts'
import { ENTRY_Y, GEAR_RADIUS, GEAR_Y } from './context.ts'
import type { Frame } from './context.ts'
import type { pathLayout } from './path.ts'
import type { branchParks } from './parks.ts'

type Context = Frame & ReturnType<typeof pathLayout> & ReturnType<typeof branchParks>
export type Sensor = [string, SensorReading]
// A scanner at its place on a tube: `branch` for a gate's own, on its branch
interface ScannerPlace {
  scanner: Scanner
  x: number
  y: number
  angle: number
  side: number
  branch?: boolean
  label?: boolean
}

export function pathSensors(c: Context) {
  const {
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
  const merged = virtual as NonNullable<typeof virtual>
  const unitSensors: Sensor[] = Object.entries(s.sensors).filter(([name]) => {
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
  const isTouchSensor = (name: string) => /(?:^|:)mmu_gear_touch(?:_\d+)?$/.test(name)
  const encoderAnchor = encoderReference(s, unitSensors)
  // The height of each device on the path: a merged selector's are at the path's reference places, a linear one's
  // in a stack that opens out for long offsets, with a scanner in its one lane at the top of the straight run
  const gateSlots: Partial<Record<'exit' | 'sharedExit' | 'encoder' | 'td1', number>> = virtual
    ? Object.fromEntries(
        Object.entries(mergedDevicePositions(s, unitSensors)).map(([key, place]) => [
          key,
          virtual.refs[place as keyof typeof virtual.refs],
        ]),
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
  let schematicDistance = pathDistance
  const useSchematic = (scale: (position: number) => number) => {
    schematicDistance = scale
  }
  const schematicAt = (position: number) => schematicDistance(position)
  const sensorPoint = (name: string, device: { position: number | null }, schematic = false) => {
    if (isTouchSensor(name)) return { x: E, y: 420 }
    const point = tube.getPointAtLength((schematic ? schematicDistance : pathDistance)(device.position as number))
    const short = name.split(':').at(-1) as string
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
      point.y = gateSlots.exit as number
      point.x = descentX(point.y)
    }
    if (short === 'mmu_shared_exit') {
      point.y = gateSlots.sharedExit as number
      point.x = descentX(point.y)
    }
    return point
  }
  const exitSensor = unitSensors.find(
    ([name, d]) => finite(d.position) && ['mmu_exit', `mmu_exit_${gate}`].includes(sensorName(name)),
  )
  const entrySensor = unitSensors.find(
    ([name, d]) => finite(d.position) && ['mmu_entry', `mmu_entry_${gate}`].includes(sensorName(name)),
  )
  const sharedSensor = unitSensors.find(([name, d]) => finite(d.position) && sensorName(name) === 'mmu_shared_exit')
  const isBufferSensor = (name: string) => /(?:^|:)filament_(compression|tension)$/.test(name)
  // An encoder on each gate is on the gate's branch: in the exit sensor's place where there is none, else just past
  // it, or just before it where it is measured back from that sensor
  const before = encoderAnchor && sensorName(encoderAnchor.name) !== 'mmu_shared_exit' && encoderAnchor.offset < 0
  const branchEncoderY = !virtual
    ? null
    : !finite(gateSlots.exit)
      ? exitY
      : before
        ? exitPast
          ? virtual.refs.A
          : exitY + 26
        : exitPast
          ? exitY - 28
          : virtual.refs.B
  const wheeled = virtual ? gateEncoders(s) : []
  const encoderPoints = merged
    ? merged.branches
        .filter((branch) => wheeled.includes(branch.gate))
        .map((branch) => {
          const y = branchEncoderY as number
          const x =
            y >= merged.refs.A ? branch.x : branchRoute(branch.x).getPointAtLength(heightOn(branchRoute(branch.x), y)).x
          return { gate: branch.gate, x, y }
        })
    : []
  const encoderPoint = () => {
    if (encoderPoints.length) return encoderPoints.find((point) => point.gate === gate) ?? encoderPoints[0]
    const y = gateSlots.encoder ?? 360 + hardwareOffset
    return { x: descentX(y), y }
  }
  // Scanners on the path: the selected gate's on the Bowden, and on a virtual selector each gate's own on its branch.
  // Each is turned to sit across its tube
  const across = (route: MeasuredPath, distance: number) => {
    const a = route.getPointAtLength(distance - 4),
      b = route.getPointAtLength(distance + 4)
    return (Math.atan2(b.x - a.x, a.y - b.y) * 180) / Math.PI
  }
  const scanners: ScannerPlace[] = []
  if (finite(gateSlots.td1)) {
    const distance = mmuDistanceAtY(gateSlots.td1)
    scanners.push({
      scanner: td1Scanner(s, gate) as Scanner,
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
    ? { x: (merged.branches.at(-1) as { x: number }).x + 20, y: own.y, side: 1, td: own.scanner.td }
    : null
  return {
    unitSensors,
    isTouchSensor,
    encoderAnchor,
    sensorPoint,
    useSchematic,
    schematicAt,
    isBufferSensor,
    encoderPoint,
    encoderPoints,
    scanners,
    scannerLabel,
    entrySensor,
    exitSensor,
    sharedSensor,
  }
}
