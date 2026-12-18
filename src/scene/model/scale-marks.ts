/*
 * Happy Hare Console
 * Debug (temporary): scale boundary marks
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Ticks across the selected gate's path where the scale its positions are drawn at changes. Part of the
 *       temporary debug controls: remove with them
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { scaleBoundaries, scaleTicks } from '../../core/scale-marks.ts'
import { t } from '../../core/i18n.ts'
import { GEAR_Y } from './context.ts'
import type { Frame, Memory } from './context.ts'
import type { pathLayout } from './path.ts'
import type { selectedTip } from './tip.ts'
import type { pathSensors } from './sensors.ts'
import type { gateScales } from './scales.ts'
import { finite, short as sensorName } from '../../core/util.ts'
import { preloadPark as preloadParkAt } from '../../core/scene-state.ts'

type Context = Frame &
  ReturnType<typeof pathLayout> &
  ReturnType<typeof pathSensors> &
  ReturnType<typeof gateScales> &
  ReturnType<typeof selectedTip>

const REACH = 13,
  TICK_REACH = 6
const endstop = (name: string | undefined) => name?.split(':').at(-1)?.replace(/_\d+$/, '')

export function scaleMarks(m: Memory, c: Context) {
  if (!m.settings.scaleBoundaries) return { scaleMarkDrawing: { marks: [], ticks: '' } }
  const {
    s,
    end,
    entry,
    gateScale,
    pathDistance,
    hardwareOffset,
    mmuDistanceAtY,
    encoderAnchor,
    exitSensor,
    gate,
    homeAt,
    isBufferSensor,
    length,
    sensorEntry,
    tube,
    unitSensors,
  } = c
  // The scale a tip short of the extruder is drawn at, wherever the tip is now: with the tip past the extruder the
  // scene itself draws on the plain path map alone
  const drawnAt = (position: number) =>
    gateScale && s.gate >= 0 && position < entry ? gateScale(position) : pathDistance(position)
  // What is at a position, by the names the state gives them: a boundary takes the names within a millimeter of it
  const gatePark = finite(homeAt) && s.encoder_reference ? homeAt + s.encoder_reference.parking : undefined
  // A preload homing on another sensor is placed back from the unloaded park, and that sensor back from it
  const preloadPark =
    finite(homeAt) && s.encoder_reference && s.preload_reference
      ? preloadParkAt(s, homeAt, exitSensor?.[1].position)
      : undefined
  const preloadHome =
    preloadPark !== undefined && endstop(s.preload_reference.endstop) !== endstop(s.encoder_reference.endstop)
      ? preloadPark - s.preload_reference.parking
      : undefined
  // The gears are as far back as a filament the gate still has is drawn: the position drawn there is closed in on
  const gears = mmuDistanceAtY(GEAR_Y + hardwareOffset)
  let back = (finite(homeAt) ? homeAt : 0) - 3000,
    gearsAt = back + 3000
  for (let i = 0; i < 40; i++) {
    const middle = (back + gearsAt) / 2
    if (drawnAt(middle) >= gears) gearsAt = middle
    else back = middle
  }
  // An encoder measured from a sensor is that far from where the sensor is
  const anchoredAt = s.devices?.[`${s.unit}:encoder`]
    ? unitSensors.find(([name]) => name === encoderAnchor?.name)?.[1].position
    : undefined
  const places: [string, number | null | undefined][] = [
    ['gate_home', homeAt],
    ['gate_parking', gatePark],
    ['preload_parking', preloadPark],
    ['preload_endstop', preloadHome],
    ['mmu_entry', s.layout.mmu_entry],
    ['mmu_encoder', finite(anchoredAt) ? anchoredAt + (encoderAnchor?.offset ?? 0) : s.layout.mmu_encoder],
    ['extruder_sensor', sensorEntry],
    ['extruder_entry', s.layout.extruder_entry],
    ['extruder_gears', s.layout.extruder_gears],
    ['toolhead', s.layout.toolhead],
    ['nozzle', s.layout.nozzle],
    // The plain path map changes scale at its own zero, whatever is placed there
    ['path_zero', 0],
    ['mmu_gear', gearsAt],
    // Another gate's own sensors are not on this path, and the buffer's and a sensor's nominal position are not places
    ...unitSensors
      .filter(
        ([name, device]) =>
          !isBufferSensor(name) &&
          !device.assumed &&
          // named as the preload's endstop, where the preload rule places it
          !(preloadHome !== undefined && endstop(name) === endstop(s.preload_reference.endstop)) &&
          (!/_\d+$/.test(name) || name.endsWith(`_${gate}`)),
      )
      .map(([name, device]): [string, number | null] => [sensorName(name), device.position]),
  ]
  // Happy Hare measures from the gate homing endstop, which the scene places at a nominal distance of its own
  const measured = (position: number) =>
    finite(homeAt) ? `${(position - homeAt).toFixed(1)}mm (ui ${position.toFixed(1)})` : `ui ${position.toFixed(1)}`
  const named = (position: number) => [
    ...new Set(places.filter(([, at]) => finite(at) && Math.abs(at - position) <= 1).map(([name]) => name)),
  ]
  const scale = (value: number | null) => (value === null ? t('Scene.ScaleVaries') : value.toFixed(2))
  // The gears and the nozzle are limits, with a scale on one side alone
  const start = {
    position: gearsAt,
    distance: gears,
    before: undefined,
    after: drawnAt(gearsAt + 1) - drawnAt(gearsAt),
  }
  const finish = { position: end, distance: drawnAt(end), before: drawnAt(end) - drawnAt(end - 1), after: undefined }
  const changes = scaleBoundaries(drawnAt, Math.min(-100, (s.layout.mmu_entry ?? -150) - 40), end).filter(
    (boundary) => boundary.distance > 0 && boundary.distance < length,
  )
  // The parks are places the scale is built from, so they are marked even where it is the same either side
  const parks = [gatePark, preloadPark, preloadHome]
    .filter(
      (position, index, all): position is number =>
        position !== undefined &&
        all.indexOf(position) === index &&
        position < end &&
        !changes.some((boundary) => Math.abs(boundary.position - position) <= 1),
    )
    .map((position) => ({
      position,
      distance: drawnAt(position),
      before: drawnAt(position) - drawnAt(position - 1),
      after: drawnAt(position + 1) - drawnAt(position),
    }))
    .filter((mark) => mark.distance > 0 && mark.distance < length)
  // A line across the tube at a distance along it
  const crossing = (distance: number, reach: number) => {
    const at = tube.getPointAtLength(distance),
      behind = tube.getPointAtLength(distance - 1),
      ahead = tube.getPointAtLength(distance + 1)
    const run = Math.hypot(ahead.x - behind.x, ahead.y - behind.y) || 1
    const across = { x: (-(ahead.y - behind.y) / run) * reach, y: ((ahead.x - behind.x) / run) * reach }
    return { at, behind, ahead, across }
  }
  const stroke = ({ at, across }: ReturnType<typeof crossing>) =>
    `M${at.x - across.x} ${at.y - across.y} L${at.x + across.x} ${at.y + across.y}`
  // Every 10mm between the marks, counted from the gate home as their names are, shows the scale itself
  const ticks = scaleTicks(drawnAt, start.position, finish.position, finite(homeAt) ? homeAt : 0)
    .filter((distance) => distance > 0 && distance < length)
    .map((distance) => stroke(crossing(distance, TICK_REACH)))
    .join(' ')
  const marks = [start, ...changes, ...parks, finish]
    .sort((a, b) => a.position - b.position)
    .map((boundary) => {
      const { at, behind, ahead, across } = crossing(boundary.distance, REACH)
      // The name reads rightwards from the tick's right-hand end
      const side = across.x < 0 ? -1 : 1
      // The scene's own position is in the tooltip alone
      const here = named(boundary.position)
      const name = [
        ...here,
        finite(homeAt) ? `${(boundary.position - homeAt).toFixed(1)}mm` : measured(boundary.position),
      ].join(' · ')
      // The scales either side, by where each side is on screen: the upper or the left-hand one first
      const upright = Math.abs(ahead.y - behind.y) >= Math.abs(ahead.x - behind.x)
      const aheadFirst = upright ? ahead.y < behind.y : ahead.x < behind.x
      const words = upright ? ['above', 'below'] : ['left', 'right']
      const sides: [string, number | null | undefined][] = aheadFirst
        ? [
            [words[0], boundary.after],
            [words[1], boundary.before],
          ]
        : [
            [words[0], boundary.before],
            [words[1], boundary.after],
          ]
      return {
        key: boundary.position.toFixed(2),
        name,
        x: at.x + Math.abs(across.x) + 3,
        y: at.y + side * across.y,
        d: stroke({ at, behind, ahead, across }),
        label: [
          [...here, measured(boundary.position)].join(' · '),
          ...sides
            .filter(([, value]) => value !== undefined)
            .map(([side, value]) => t('Scene.ScaleSide', { side, scale: scale(value as number | null) })),
        ].join('\n'),
      }
    })
  return { scaleMarkDrawing: { marks, ticks } }
}
