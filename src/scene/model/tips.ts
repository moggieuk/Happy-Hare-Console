/*
 * Happy Hare Console
 * Scene model: filament tips
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Shaped filament tips, and the gates' own tubes with the filament parked in them
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { EXTRUDER_X as E, parkedTipShown } from '../../core/scene-geometry.ts'
import { measurePath } from '../../core/path-measure.ts'
import type { MeasuredPath } from '../../core/path-measure.ts'
import { gateShade } from './context.ts'
import type { Frame } from './context.ts'
import type { pathLayout } from './path.ts'
import type { branchParks } from './parks.ts'
import type { pathSensors } from './sensors.ts'
import type { gateScales } from './scales.ts'
import type { selectedTip } from './tip.ts'

type Context = Frame &
  ReturnType<typeof pathLayout> &
  ReturnType<typeof branchParks> &
  ReturnType<typeof pathSensors> &
  ReturnType<typeof gateScales> &
  ReturnType<typeof selectedTip>
interface Point {
  x: number
  y: number
}
// A tip as drawn: its cone, the hair drawn out of it, and the cone's edge where it is in the melt
export interface ShapedTip {
  part: string
  color: string
  hair: string | null
  cone: string
  edge: { opacity: number; d: string } | null
}

export function tips(c: Context) {
  const {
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
  const shapedTip = (
    position: number,
    color: string,
    part: string,
    hairLength = s.hair_lengths?.[gate] ?? 15,
    route: MeasuredPath | null = null,
  ): ShapedTip => {
    const hairScale = tipScale
    const along = (distance: number): Point =>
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
    const wedge = `M${base.x + dx} ${base.y + dy} L${nose.x} ${nose.y} L${base.x - dx} ${base.y - dy}`
    return {
      part,
      color,
      hair: hairStart < hairLimit ? `${outline.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join(' ')} Z` : null,
      cone: `${wedge} Z`,
      edge:
        position + 1 >= end - (s.filament?.residual_mm || 0)
          ? {
              opacity: s.cone_edge_opacity ?? (s.tip_shapes?.[gate] === 'cone' || part === 'fragment-tip' ? 1 : 0),
              d: wedge,
            }
          : null,
    }
  }
  // The gates' own tubes, each with its parked filament. They go behind the selected gate's tube, which is painted
  // after them so that they cannot close its visible bore
  const branches = (virtual?.branches || []).map((branch) => {
    const merged = virtual as NonNullable<typeof virtual>
    const front = branchFronts.get(branch.gate)
    const color = gateShade(s, branch.gate)
    let parked = null,
      bend = null,
      tip = null
    if ((front as number) < 484 + mmuOffset) {
      const cone = s.tip_shapes?.[branch.gate] === 'cone' ? tipScale : 0
      // Beyond the straight part of its branch a parked filament follows the bend
      const route = measurePath(merged.branchPath(branch.x)),
        reach = c.parkReach(branch.gate, route),
        from = merged.parkDistance - 8
      parked = {
        x: branch.x,
        top: 484 + mmuOffset,
        bottom: Math.max(
          front as number,
          merged.bottom -
            Math.min(parkAt(branch.gate), merged.parkDistance) +
            (parkAt(branch.gate) <= merged.parkDistance ? cone : 0),
        ),
      }
      if (reach > merged.parkDistance)
        bend = {
          d: merged.branchPath(branch.x),
          dash: `0 ${from} ${Math.max(0, reach - cone - from)} ${route.getTotalLength()}`,
        }
      if (cone && parkedTipShown(branch.gate, gate, branchOpacity))
        tip = shapedTip(
          s.gate_feed === undefined
            ? reach
            : Math.min(reach, merged.parkDistance, merged.bottom - feedFront(branch.gate)),
          color,
          'parked-tip',
          s.hair_lengths?.[branch.gate] ?? 15,
          route,
        )
    }
    return { gate: branch.gate, path: merged.branchPath(branch.x, 470 + mmuOffset), color, parked, bend, tip }
  })
  return { shapedTip, branches }
}
