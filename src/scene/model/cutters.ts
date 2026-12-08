/*
 * Happy Hare Console
 * Scene model: cutters
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The cutter blades, with the section of Bowden an MMU cutter bends aside and the piece it cuts off
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { offcutSpan, bladeStroke } from '../../core/filament-motion.ts'
import { measurePath } from '../../core/path-measure.ts'
import { DEFAULT_COLOR } from '../../core/util.ts'
import { t } from '../../core/i18n.ts'
import type { Offcut } from '../../core/types.ts'
import { translucent } from '../spool.ts'
import type { Frame } from './context.ts'
import type { pathLayout } from './path.ts'
import type { pathSensors } from './sensors.ts'
import type { gateScales } from './scales.ts'
import type { tips } from './tips.ts'

type Context = Frame &
  ReturnType<typeof pathLayout> &
  ReturnType<typeof pathSensors> &
  ReturnType<typeof gateScales> &
  ReturnType<typeof tips>
interface Point {
  x: number
  y: number
}

export function cutters(c: Context) {
  const { live, playing, s, tube, length, progress, pastHome, shapedTip, macroLink } = c
  // Cutters are painted last so that they stay above attached and retained filament
  const blades = (s.cutters || []).map((cutter) => {
    const onMmu = cutter.kind === 'mmu'
    // The MMU end of the path is schematic, so its cutter is placed from where the gate homing endstop is drawn
    const pt = tube.getPointAtLength(onMmu ? pastHome(cutter.position) : progress(cutter.position) * length)
    const direction = onMmu ? 1 : -1
    const bladeEvent = live ? playing?.event : null
    // A status subscription carries its own stroke: it has no cut and release events to time one from
    const pressed = s.cutter_stroke
      ? s.cutter_stroke[cutter.kind] || 0
      : bladeEvent && ['cut', 'release'].includes(bladeEvent.kind)
        ? bladeStroke(bladeEvent, playing?.fraction || 0, cutter.kind)
        : (onMmu ? s.mmu_cutter_pressed : s.cutter_pressed)
          ? 1
          : 0
    let section = null
    if (onMmu && pressed > 0) {
      // The cutter shears by bending the end of the bowden aside with the offcut still in it; the release ejects the offcut
      // (a status subscription says how far the piece has fallen as its blade lifts)
      const dropping = s.cutter_release !== undefined
      const releasing = dropping || (bladeEvent?.kind === 'release' && bladeEvent.cutter === 'mmu')
      const cutting = bladeEvent?.kind === 'cut' && bladeEvent.cutter === 'mmu'
      const offcut: (Offcut & { alpha?: string }) | null | undefined = dropping
        ? s.mmu_offcut
        : releasing
          ? bladeEvent?.before?.mmu_offcut
          : cutting
            ? bladeEvent?.state?.mmu_offcut
            : s.mmu_offcut
      const from = pastHome(cutter.position),
        reach = 90,
        slide = 26,
        steps = 16
      const points = Array.from({ length: steps + 1 }, (_, i) =>
        tube.getPointAtLength(Math.min(length, from + (reach * i) / steps)),
      )
      const line = (list: Point[]) => list.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join(' ')
      // Full deflection at the blade, easing to none where the bend meets the fixed bowden
      const bent = (amount: number) =>
        line(points.map((p, i) => ({ x: p.x + slide * amount * (1 - i / steps) ** 2, y: p.y })))
      const fall = dropping ? (s.cutter_release as number) ** 2 : releasing ? (playing?.fraction || 0) ** 2 : 0
      const held = measurePath(bent(releasing ? 1 : pressed)),
        start = held.getPointAtLength(0)
      const span = offcutSpan(offcut?.length ?? 0, pastHome(cutter.position + (offcut?.length || 0)) - from),
        stub = held.getPointAtLength(span)
      section = {
        pressed,
        straight: line(points),
        bent: bent(pressed),
        piece: offcut
          ? {
              fall: fall * 70,
              opacity: 1 - fall,
              d: `M${start.x} ${start.y} L${stub.x} ${stub.y}`,
              color: translucent(offcut.color || DEFAULT_COLOR, offcut.alpha),
              tip:
                offcut.tip_shape === 'square'
                  ? null
                  : shapedTip(
                      span,
                      translucent(offcut.color || DEFAULT_COLOR, offcut.alpha),
                      'mmu-offcut-tip',
                      offcut.hair_length ?? 15,
                      held,
                    ),
            }
          : null,
      }
    }
    const formTip = s.configuration?.parameters?.[s.units?.indexOf(s.unit) ?? 0]?.form_tip_macro
    // The triangle tip rests at the 20px tube's outer wall, then crosses it.
    const x = pt.x - direction * 10 + direction * 20 * pressed
    return {
      kind: cutter.kind,
      section,
      label: onMmu
        ? t('Scene.Cutters.Mmu')
        : cutter.before_extruder
          ? t('Scene.Cutters.BeforeExtruder')
          : t('Scene.Cutters.InsideExtruder'),
      pressed,
      blade: `M${x} ${pt.y} l${-direction * 38} -4.5 v9 Z`,
      link: onMmu
        ? macroLink('_MMU_SERVO_CUTTER', t('Scene.Cutters.Mmu'))
        : macroLink(formTip, t('Scene.Macros.TipForming')),
      icon: `translate(${x - direction * 53} ${pt.y}) scale(${direction} 1)`,
    }
  })
  return { cutterDrawing: blades }
}
