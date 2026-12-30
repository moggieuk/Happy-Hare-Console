/*
 * Happy Hare Console
 * Scene model: gate scales
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: How a position within the gate is drawn, wherever the tip is: the tip and the parking dimensions both use it
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import {
  sharedParkReach,
  directFeedDistance,
  parkedAnchor,
  encoderParkOffset,
  separatedPark,
  switchFilamentDistance,
  encoderFilamentDistance,
} from '../../core/parking.ts'
import { pastHomeDistance } from '../../core/filament-motion.ts'
import type { MeasuredPath } from '../../core/path-measure.ts'
import { parkedAt, preloadPark } from '../../core/scene-state.ts'
import { finite, short as sensorName } from '../../core/util.ts'
import { GEAR_Y } from './context.ts'
import type { Frame } from './context.ts'
import type { pathLayout } from './path.ts'
import type { branchParks } from './parks.ts'
import type { pathSensors } from './sensors.ts'

type Context = Frame & ReturnType<typeof pathLayout> & ReturnType<typeof branchParks> & ReturnType<typeof pathSensors>
type Scale = (position: number) => number

export function gateScales(c: Context) {
  const {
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
  const merged = virtual as NonNullable<typeof virtual>
  const homeEndstop = s.encoder_reference?.endstop?.split(':').at(-1)
  const homeSensor =
    homeEndstop === 'encoder'
      ? null
      : unitSensors.find(
          ([name, d]) => finite(d.position) && [homeEndstop, `${homeEndstop}_${gate}`].includes(sensorName(name)),
        )
  let gateScale: Scale | null = null,
    encoderPark: Scale | null = null
  // No bowden move: the gates home on the extruder sensor, and park back from it in their own branches
  const directFeed = Boolean(
    virtual && s.no_bowden_move && homeEndstop === 'extruder' && s.encoder_reference.parking < 0,
  )
  // A preload that homes where an unload does, but parks at its own distance
  const samePreload =
    s.preload_reference &&
    s.preload_reference.endstop?.split(':').at(-1)?.replace(/_\d+$/, '') === homeEndstop?.replace(/_\d+$/, '') &&
    s.preload_reference.parking !== s.encoder_reference.parking
      ? s.preload_reference.parking
      : null
  // Its park is up the branch, short of where the gates merge. Where a preload parks at another distance, the longer
  // is just above the gears and the shorter between the two places in proportion
  const directParkY = (kind: string) => {
    const near = merged.hub + (merged.shoulder - merged.hub) * 0.3,
      back = merged.bottom - merged.parkDistance
    if (samePreload === null) return near
    const reach = sharedParkReach(s.encoder_reference.parking, samePreload, back - near)
    return reach.preload === null
      ? (kind === 'preload') === samePreload < s.encoder_reference.parking
        ? back
        : near
      : near + (kind === 'preload' ? reach.preload : reach.unload)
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
  function backPark(distanceAtY: Scale, kind: string): number | null {
    if (backHomeY === null) return null
    const home = distanceAtY(backHomeY)
    const reach = sharedParkReach(
      s.encoder_reference.parking,
      samePreload,
      home - distanceAtY(unloadedParkY ?? merged.refs.B),
    )
    return kind === 'preload' ? (reach.preload === null ? null : home - reach.preload) : home - reach.unload
  }
  // A preload past a gate's own exit sensor, where an unload parks back from a sensor further on, has the room up to
  // that park: it is drawn on the unload's scale, short of where the unload's park ends
  const forwardPreload = (distanceAtY: Scale) => {
    if (backHomeY === null || !exitSensor || !onExit(s.preload_reference) || !(s.preload_reference.parking > 0))
      return null
    const home = distanceAtY(exitY),
      park = backPark(distanceAtY, 'gate') as number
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
    const parkOffset = (distance: number) => {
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
        : separatedPark(encoderParkOffset(distance, room), distance, other, encoderParkOffset(other as number, room))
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
    const home = homeSensor[1].position as number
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
      endstop = homeEndstop,
      at = sensor[1].position as number
    gateScale = (position) =>
      switchFilamentDistance(
        position,
        at,
        s.encoder_reference?.parking || 0,
        sensorEntry,
        mmuDistanceAtY(sensorPoint(...sensor).y),
        pathDistance,
        encoderAnchor?.name === sensor[0] && s.devices?.[`${s.unit}:encoder`]
          ? { position: at + encoderAnchor.offset, distance: mmuDistanceAtY(encoderPoint().y) }
          : null,
        backPark(mmuDistanceAtY, 'gate') ??
          (endstop === 'mmu_exit' ? exitParks(mmuDistanceAtY)?.unload : null) ??
          (longPark ? mmuDistanceAtY(merged.refs.A) : null),
        exitSensor &&
          exitSensor !== sensor &&
          s.preload_reference?.endstop?.split(':').at(-1)?.replace(/_\d+$/, '') === 'mmu_exit'
          ? {
              position: preloadPark(s, at, exitSensor[1].position),
              distance: virtual
                ? (forwardPreload(mmuDistanceAtY) ?? preloadBefore(gate) ?? virtual.parkDistance)
                : mmuDistanceAtY(sensorPoint(...exitSensor).y) + Math.sign(s.preload_reference.parking) * 8,
              sensor: {
                position: preloadPark(s, at, exitSensor[1].position) - s.preload_reference.parking,
                distance: mmuDistanceAtY(sensorPoint(...exitSensor).y),
              },
            }
          : null,
        entrySensor
          ? { position: entrySensor[1].position as number, distance: mmuDistanceAtY(sensorPoint(...entrySensor).y) }
          : null,
        samePreload,
        backPark(mmuDistanceAtY, 'preload') ??
          (endstop === 'mmu_exit' ? (exitParks(mmuDistanceAtY)?.preload ?? null) : null),
      )
  }
  // How far along its own branch an unselected gate's parked filament reaches
  const parkReach = (gateIndex: number, route: MeasuredPath) => {
    const onRoute = (y: number) => heightOn(route, y)
    // One fed in by hand that no preload has picked up is still at its entry sensor, and its tip with it
    if (s.fed_in_gates?.includes(gateIndex)) return parkAt(gateIndex)
    return directFeed && s.gate_feed === undefined
      ? heightOn(route, directParkY(parkedAt(s, gateIndex)))
      : s.gate_feed === undefined && backPark(onRoute, parkedAt(s, gateIndex)) !== null
        ? (backPark(onRoute, parkedAt(s, gateIndex)) as number)
        : s.gate_feed === undefined && parkedAt(s, gateIndex) === 'preload' && forwardPreload(onRoute) !== null
          ? (forwardPreload(onRoute) as number)
          : unloadedParkY !== null && s.gate_feed === undefined && parkedAt(s, gateIndex) === 'gate'
            ? heightOn(route, unloadedParkY)
            : parkAt(gateIndex)
  }
  const homeAt = homeEndstop === 'encoder' ? s.layout.mmu_encoder : homeSensor?.[1].position
  const homeDrawn =
    homeEndstop === 'encoder'
      ? mmuDistanceAtY(encoderPoint().y)
      : homeSensor
        ? mmuDistanceAtY(sensorPoint(...homeSensor).y)
        : null
  const pastHome = (position: number) =>
    homeDrawn !== null && finite(homeAt)
      ? pastHomeDistance(
          position,
          homeAt,
          homeDrawn,
          pathDistance,
          homeEndstop === 'encoder' ? s.layout.extruder_entry : null,
        )
      : c.schematicAt(position)
  return { directFeed, pastHome, gateScale, encoderPark, homeSensor, homeEndstop, parkReach, homeAt }
}
