/*
 * Happy Hare Console
 * Scene model: branch parks
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Where each gate's filament parks along its own branch, and where an emptied or feeding gate's filament ends
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { exitReference, sharedParkReach, SHARED_PARK_ROOM, sensorParkReach, preloadReach } from '../../core/parking.ts'
import { measurePath } from '../../core/path-measure.ts'
import type { MeasuredPath } from '../../core/path-measure.ts'
import { parkedAt } from '../../core/scene-state.ts'
import type { GateReference } from '../../core/types.ts'
import { spoolWindingRadius } from '../spool.ts'
import { ENTRY_Y, SPOOL_TIP, spoolFill, spoolGone } from './context.ts'
import type { Frame, Memory } from './context.ts'
import type { pathLayout } from './path.ts'

type Context = Frame & ReturnType<typeof pathLayout>

export function branchParks(m: Memory, c: Context) {
  const { end, entry, hardwareOffset, mmuOffset, s, toolheadHeight, virtual } = c
  // The parts that follow are only reached on a merged selector, where the layout is there
  const merged = virtual as NonNullable<typeof virtual>
  // Where a gate's filament parks along its branch. One measured from the gate's exit sensor is past or before that
  // sensor as its distance says, an unload's and a preload's apart; any other is at the nominal place just past it
  const onExit = (reference: GateReference | null | undefined) =>
    reference?.endstop?.split(':').at(-1)?.replace(/_\d+$/, '') === 'mmu_exit'
  // The exit sensors are at the top of the branches' vertical section, or past the bend to make room for a long park
  const exitPast = Boolean(virtual) && exitReference(s) === 'B',
    exitY = (virtual ? virtual.refs[exitReference(s)] : null) as number
  const branchRoutes = new Map<number, MeasuredPath>()
  const branchRoute = (x: number) => {
    let route = branchRoutes.get(x)
    if (!route) branchRoutes.set(x, (route = measurePath(merged.branchPath(x))))
    return route
  }
  const heightOn = (route: MeasuredPath, y: number) => {
    let low = 0,
      high = route.getTotalLength()
    for (let i = 0; i < 24; i++) {
      const middle = (low + high) / 2
      if (route.getPointAtLength(middle).y > y) low = middle
      else high = middle
    }
    return low
  }
  const branchX = (gateIndex: number) =>
    (merged.branches.find((branch) => branch.gate === gateIndex) ?? merged.active).x
  const exitPark = (gateIndex: number, reach: number) =>
    exitPast
      ? heightOn(branchRoute(branchX(gateIndex)), exitY) + reach
      : Math.min(merged.parkDistance + 10, merged.bottom - exitY + reach)
  // An unload's long park, for which the exit sensors moved past the bend, ends at the top of the vertical section
  const longPark = exitPast && onExit(s.encoder_reference) && s.encoder_reference.parking <= -25
  // An unload and a preload on the same side of the exit sensor share the room there in proportion: back to the top
  // of the vertical section from a sensor past the bend, or as far as the longer would be drawn alone.
  // `distanceAtY` is the route's; null where they are not both there
  const exitParks = (distanceAtY: (y: number) => number) => {
    const unload = s.encoder_reference?.parking,
      preload = s.preload_reference?.parking
    if (!virtual || !onExit(s.encoder_reference) || !onExit(s.preload_reference)) return null
    const home = distanceAtY(exitY),
      way = Math.sign(unload)
    const room =
      way < 0 && exitPast
        ? home - distanceAtY(virtual.refs.A)
        : Math.max(SHARED_PARK_ROOM, Math.abs(sensorParkReach(Math.abs(preload) > Math.abs(unload) ? preload : unload)))
    const reach = sharedParkReach(unload, preload, room)
    if (reach.preload === null) return null
    const place = (offset: number) =>
      exitPast ? home + way * offset : Math.min(virtual.parkDistance + 10, home + way * offset)
    return { unload: place(reach.unload), preload: place(reach.preload) }
  }
  const onBranch = (gateIndex: number) => (y: number) => heightOn(branchRoute(branchX(gateIndex)), y)
  const unloadPark = (gateIndex: number): number | null =>
    !virtual || !onExit(s.encoder_reference)
      ? null
      : (exitParks(onBranch(gateIndex))?.unload ??
        (s.encoder_reference.parking >= 0
          ? null
          : longPark
            ? virtual.bottom - virtual.refs.A
            : exitPark(gateIndex, sensorParkReach(s.encoder_reference.parking))))
  const preloadBefore = (gateIndex: number): number | null =>
    !virtual || !onExit(s.preload_reference)
      ? null
      : onExit(s.encoder_reference) && s.preload_reference.parking !== s.encoder_reference.parking
        ? (exitParks(onBranch(gateIndex))?.preload ??
          exitPark(
            gateIndex,
            preloadReach(
              s.preload_reference.parking,
              s.encoder_reference.parking,
              longPark
                ? heightOn(branchRoute(branchX(gateIndex)), exitY) - (unloadPark(gateIndex) as number)
                : undefined,
            ),
          ))
        : s.preload_reference.parking < 0
          ? exitPark(gateIndex, -8)
          : null
  // A filament fed in by hand that no preload picked up is still at its gate's entry sensor
  const parkAt = (gateIndex: number) =>
    s.fed_in_gates?.includes(gateIndex)
      ? heightOn(branchRoute(branchX(gateIndex)), ENTRY_Y + hardwareOffset)
      : ((parkedAt(s, gateIndex) === 'preload' ? preloadBefore(gateIndex) : unloadPark(gateIndex)) ??
        merged.parkDistance)
  // Virtual feeds rise from the spool to the parked position; `feed` (cross-unit changes only) is the progress.
  // An emptied gate's filament is taken back in one movement, down its tube and on inside the unit, to where it
  // fades out at the spool's winding. `tip` is how far along the tube it still reaches, `front` the same place in the unit.
  const ejectReach = (gateIndex: number) => {
    if (!virtual) return null
    const spoolBottom = 549.6 + mmuOffset - spoolWindingRadius(spoolFill(s, gateIndex)) * 3.3
    const fadesAt = Math.max(SPOOL_TIP, virtual.bottom - spoolBottom)
    const from = Math.max(fadesAt, m.lastTip?.gate === gateIndex ? m.lastTip.drawn : parkAt(gateIndex))
    return { spoolBottom, fadesAt, from }
  }
  m.ejectReach = (gateIndex) => {
    const reach = ejectReach(gateIndex)
    return reach && reach.from - reach.fadesAt
  }
  const ejectTravel = (gateIndex: number) => {
    const reach = s.gate_eject?.gate === gateIndex ? ejectReach(gateIndex) : null
    if (!virtual || !reach) return null
    const { spoolBottom, fadesAt, from } = reach
    const tip = from - (from - fadesAt) * (s.gate_eject?.withdraw ?? 0)
    return { tip, front: Math.min(spoolBottom, virtual.bottom - Math.min(parkAt(gateIndex), tip)) }
  }
  const feedFront = (gateIndex: number) => {
    const spoolBottom = 549.6 + mmuOffset - spoolWindingRadius(spoolFill(s, gateIndex)) * 3.3
    const parkEnd =
      merged.bottom - parkAt(gateIndex) + (s.tip_shapes?.[gateIndex] === 'cone' ? toolheadHeight / (end - entry) : 0)
    return ejectTravel(gateIndex)?.front ?? spoolBottom - (spoolBottom - parkEnd) * (s.gate_feed ?? 1)
  }
  // Where each gate's parked filament ends in its branch, for the gates that have one
  const branchFronts = new Map(
    (virtual?.branches || [])
      .filter((branch) => s.gate_status?.[branch.gate] !== 0 && !spoolGone(s, branch.gate))
      .map((branch) => [branch.gate, feedFront(branch.gate)]),
  )
  return {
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
  }
}
