/*
 * Happy Hare Console
 * Sync-feedback buffer drawing
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The sync-feedback buffer drawing
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// App state (the homing rings and the sensor pulse) is passed in.
import { round1 } from '../core/util.ts'
import { t } from '../core/i18n.ts'
import { SCENE_WIDTH, BUFFER_CENTER_X as CENTER, bufferPiston, bufferSpringPath } from '../core/scene-geometry.ts'
import type { PistonDevice } from '../core/scene-geometry.ts'
import type { SceneState } from '../core/types.ts'

type Reading = boolean | null | undefined
interface Rings<Ring> {
  homingRing(name: string): Ring | null
  pulseRing(name: string | undefined): Ring | null
}
// What the buffer is drawn from, isolated from the toolhead and filament layers
export function bufferDrawing<Ring>(
  s: Pick<SceneState, 'buffers' | 'gate'>,
  d: PistonDevice & { spring?: string | number },
  bufferSensors: [string, { state?: Reading } | undefined][],
  sensorFill: (state: Reading) => string,
  { homingRing, pulseRing }: Rings<Ring>,
) {
  const tension = bufferSensors.find(([n]) => n.endsWith('tension'))?.[1]?.state
  const compression = bufferSensors.find(([n]) => n.endsWith('compression'))?.[1]?.state
  const piston = bufferPiston(d, tension, compression)
  // Fixed housing; the inner piston tracks buffer travel.
  const tick = (travel: number) => CENTER - 28.8 + 57.6 * (piston.maximum ? travel / piston.maximum : 0.5)
  const edge = tick(piston.position)
  // Retain protrusion even at the maximum-tension stop.
  const pistonRight = edge + 80
  const span = (from: number, to: number, y: number, label: string) => ({
    d: `M${from} ${y - 3} V${y + 3} M${to} ${y - 3} V${y + 3} M${from} ${y} H${to} M${from + 3} ${y - 2} L${from} ${y} L${from + 3} ${y + 2} M${to - 3} ${y - 2} L${to} ${y} L${to - 3} ${y + 2}`,
    // Named to the left of both arrows, against one edge
    x: tick(0) - 6,
    y,
    label,
  })
  const geometry = Object.values(s.buffers || {}).find((buffer) => buffer.gates.includes(s.gate))
  const spring: string | number = geometry?.spring ?? d.spring ?? 'none'
  const springSides =
    spring === 'neutral' || spring === 0
      ? ['left', 'right']
      : spring === 'tension' || spring === -1
        ? ['left']
        : spring === 'compression' || spring === 'compressed' || spring === 1
          ? ['right']
          : []
  const sensors = (
    [
      [tick(piston.low), 'tension', tension],
      [tick(piston.high), 'compression', compression],
    ] as [number, string, Reading][]
  ).map(([x, label, on]) => {
    const name = bufferSensors.find(([n]) => n.endsWith(label))?.[0]
    return {
      x,
      end: label,
      label: label === 'tension' ? t('Scene.Buffer.Tension') : t('Scene.Buffer.Compression'),
      name: name || '',
      disabled: on === null,
      fill: sensorFill(on),
      homing: name ? homingRing(name) : null,
      pulse: name ? pulseRing(name) : null,
    }
  })
  return {
    center: CENTER,
    width: SCENE_WIDTH,
    edge,
    pistonRight,
    // With dimensions shown they take the title's place above the housing, and the title moves to its right
    dimensions:
      piston.maximum > 0
        ? [
            span(tick(0), tick(piston.maximum), 26.5, t('Scene.Buffer.MaxRange', { mm: round1(piston.maximum) })),
            span(
              tick(piston.low),
              tick(piston.high),
              37.5,
              t('Scene.Buffer.Range', { mm: round1(piston.high - piston.low) }),
            ),
          ]
        : null,
    springs: springSides.map((side) => {
      const wall = side === 'left' ? CENTER - 42 : CENTER + 42
      return { side, wall, d: bufferSpringPath(wall, edge) }
    }),
    limits: [0, piston.maximum].map((travel) => ({ x: tick(travel), travel: travel.toFixed(1) })),
    middle: tick(piston.maximum / 2),
    sensors,
    reading: d.proportional ? (d.value || 0).toFixed(1) : null,
  }
}
