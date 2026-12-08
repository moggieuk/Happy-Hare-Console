/*
 * Happy Hare Console
 * Scene model: indicators and gears
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The MMU-side fade, the synced and grip indicators, and the MMU and extruder gear wheels
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { EXTRUDER_X as E, syncIndicatorSide, gearAngle, tweenTo } from '../../core/scene-geometry.ts'
import { syncForDisplay } from '../../core/filament-motion.ts'
import { BYPASS_UNIT } from '../../core/bypass.ts'
import { spoolWindingRadius } from '../spool.ts'
import { GEAR_Y, spoolFill } from './context.ts'
import type { Frame, Memory } from './context.ts'
import type { pathLayout } from './path.ts'
import type { rack } from './rack.ts'

type Context = Frame & ReturnType<typeof pathLayout> & ReturnType<typeof rack>

export function syncIndicators(c: Context) {
  const { live, paused, playing, e, s, entry, mmuOffset, hardwareOffset, virtual, lane, mmuColumn, tube } = c
  const { length, progress, endReach } = c
  // Fades out at the selected spool's winding, as a virtual selector's feed does
  const fadeEnd = 549.6 + mmuOffset - spoolWindingRadius(spoolFill(s, c.gate)) * 3.3
  // Behind a unit's glass the filament is dimmed at once; a bypass in the open fades from its full color
  const shade = Math.round((s.rack_unit === BYPASS_UNIT ? 255 : 128) * endReach())
  const extruderGearY = tube.getPointAtLength(progress(s.layout.extruder_gears ?? entry) * length).y
  let synced = null,
    gripped = null
  if (syncForDisplay(e, s, Boolean(playing) || !live || paused)) {
    const syncY = GEAR_Y + hardwareOffset
    // Beside the unit, on the side the gears are nearer.
    const syncSide = virtual ? syncIndicatorSide(virtual) : 1
    const syncEdge = virtual
      ? syncSide < 0
        ? virtual.branches[0]
        : (virtual.branches.at(-1) as { x: number })
      : { x: (lane as { x: number }).x + 45 - 15 }
    // Its text runs right from the icon, so on the left the pair sits further out to keep it off the gate
    const syncX = syncEdge.x + syncSide * ((virtual?.active === syncEdge ? 38 : 15) + 18) - (syncSide < 0 ? 40 : 0)
    synced = { extruder: { x: E + 47, y: extruderGearY }, x: syncX, y: syncY }
  } else if (!virtual) {
    const gripState = e.kind === 'movement' && (playing || !live || paused) ? e.before : s
    if (gripState?.mmu_gripped === true) gripped = { x: (lane as { x: number }).x + 68, y: GEAR_Y + hardwareOffset }
  }
  return {
    extruderGearY,
    syncDrawing: {
      top: 470 + mmuOffset,
      fadeEnd,
      shade,
      column: { x: mmuColumn.left, width: mmuColumn.right - mmuColumn.left },
      solid: Boolean(virtual),
      synced,
      gripped,
    },
  }
}

// The MMU gears ease between gripped and released instead of snapping.
function animatedGearSpacing(m: Memory, target: number) {
  m.gearSpacingTween = tweenTo(m.settings.reducedMotion ? null : m.gearSpacingTween, target, m.hooks.now())
  if (!m.gearSpacingTween.done) m.hooks.requestFrame()
  return m.gearSpacingTween.value
}

export function gears(m: Memory, c: Context & ReturnType<typeof syncIndicators>) {
  const { live, paused, playing, e, s, entry, end, hardwareOffset, virtual, lane, branchOpacity } = c
  const { length, extruderGearY } = c
  const wheels = []
  for (const [x, y, type] of [
    [(virtual?.active ?? (lane as { x: number })).x, GEAR_Y + hardwareOffset, 'gear'],
    [E, extruderGearY, 'extruder'],
  ] as [number, number, 'gear' | 'extruder'][]) {
    if (type === 'gear' && s.rack_unit === BYPASS_UNIT) continue
    const names = s.drive_motors?.[type] || Object.keys(s.motors).filter((n) => n.includes(type))
    // Coupled motors share travel; do not add their distances or inactive gates.
    const distance = names.length ? s.motors[names[0]] || 0 : 0
    // Both gear pairs use the toolhead scale so equal travel gives equal rotation.
    const pixelsPerMm = (0.27 * length) / (end - entry)
    const angle = gearAngle(distance, pixelsPerMm, 14.25)
    const gripState = e.kind === 'movement' && (playing || !live || paused) ? e.before : s
    const gripSpacing = type === 'gear' && !virtual && gripState?.mmu_gripped === false ? 26.25 : 17.25
    const spacing = type === 'gear' && !virtual ? animatedGearSpacing(m, gripSpacing) : gripSpacing
    for (const side of [-1, 1])
      wheels.push({
        type,
        opacity: virtual && type === 'gear' ? branchOpacity : 1,
        x: x + side * spacing,
        y,
        angle: (type === 'extruder' ? -1 : 1) * side * angle,
      })
  }
  return { gearDrawing: wheels }
}
