/*
 * Happy Hare Console
 * Live action motion
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Show the action a status subscription reports as a repeating motion for as long as it lasts
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import type { LiveScene, Offcut } from './types.ts'

// A status subscription says what Happy Hare is doing, not each move of it: the motion is an approximation, never a
// record of what moved.
const CUT_MS = 1400,
  FORM_MS = 1100,
  SETTLE_MS = 250,
  DROP_MS = 600
// Rest that counts as the filament having stopped, the blade's travel, and how long a cut waits for a move before it
const STILL_MS = 400,
  PRESS_MS = 300,
  UNMOVED_MS = 4000
export const FORM_TRAVEL = 12

// How far each part of an action has got: a blade's stroke, the tip's dip
export type Motion = Partial<Record<'toolhead' | 'mmu' | 'tip', number>>
interface Still {
  moved: boolean
  ms: number
}
export interface ActionProgress {
  name: string | null | undefined
  start: number
  position: number | undefined
  base: number | undefined
  arrived: boolean
  moved: boolean
  stillSince: number
}
export type HeldOffcut = Offcut & { peak: number }

// The motion an action has reached `elapsed` ms after it began: blade strokes (0 clear, 1 through the filament)
// and the tip's dip into the cooling zone (0 to 1)
// The action is reported before the macro has moved the filament to the blade. `still`, where the filament is
// followed, is whether it has moved since the action began and for how long it has been at rest: the blade comes
// down once it has moved and stopped, and lifts as it moves again. A cut that moves nothing first strokes as before
// How long the filament is at rest before the blade is down
export const PRESSED_MS = STILL_MS + PRESS_MS
export const cuts = (action: string | null | undefined) => action === 'Cutting Tip' || action === 'Cutting Filament'
export function actionMotion(action: string | null | undefined, elapsed: number, still: Still | null = null): Motion {
  if (cuts(action)) {
    const blade = action === 'Cutting Tip' ? 'toolhead' : 'mmu'
    if (still?.moved) return still.ms > STILL_MS ? { [blade]: Math.min(1, (still.ms - STILL_MS) / PRESS_MS) } : {}
    if (still) {
      if (elapsed < UNMOVED_MS) return {}
      elapsed -= UNMOVED_MS
    }
    const p = (elapsed % CUT_MS) / CUT_MS
    return { [blade]: p < 0.3 ? p / 0.3 : p < 0.5 ? 1 : p < 0.8 ? 1 - (p - 0.5) / 0.3 : 0 }
  }
  if (action === 'Forming Tip') return { tip: (1 - Math.cos((2 * Math.PI * elapsed) / FORM_MS)) / 2 }
  return {}
}
// What an action has done so far: when it began, and whether and when the filament last moved in it. The update
// that reports an action may also report where the one before it ended (`target`): getting there is not the action
// moving the filament. `later` is for a live view, where a new target is a later update and so the action's doing
export function actionProgress(
  memory: ActionProgress | null | undefined,
  action: string | null | undefined,
  position: number | undefined,
  now: number,
  target = position,
  later = false,
): ActionProgress {
  if (!memory || memory.name !== action)
    return {
      name: action,
      start: now,
      position,
      base: target,
      arrived: position === target,
      moved: false,
      stillSince: now,
    }
  const changed = position !== memory.position
  if (!changed && !(later && target !== memory.base && !memory.moved)) return memory
  return {
    ...memory,
    position,
    arrived: memory.arrived || position === memory.base,
    moved: memory.moved || (memory.arrived && changed) || (later && target !== memory.base),
    stillSince: changed ? now : memory.stillSince,
  }
}
// What is drawn follows the action while it runs and eases back once it ends, so nothing snaps
export function settleMotion(current: Motion, target: Motion, dt: number) {
  const next: Motion = {}
  for (const key of new Set([...Object.keys(current), ...Object.keys(target)]) as Set<keyof Motion>) {
    const value =
      key in target ? target[key] : Math.max(0, (current[key] || 0) - dt / (key === 'mmu' ? DROP_MS : SETTLE_MS))
    if ((value ?? 0) > 0) next[key] = value
  }
  return next
}
export const motionActive = (motion: Motion) => Object.keys(motion).length > 0
// What the cutter at the MMU has cut off, as the filament was when the blade came down, and how far down it got
export function offcutHeld(
  memory: HeldOffcut | null | undefined,
  motion: Motion,
  s: Pick<LiveScene, 'gate'> &
    Partial<Pick<LiveScene, 'tips' | 'cutters' | 'tip_shapes' | 'hair_lengths' | 'gate_colors'>>,
): HeldOffcut | null {
  const stroke = motion.mmu ?? 0
  if (!(stroke > 0) || !(s.gate >= 0)) return null
  const past = (s.tips?.[s.gate] ?? NaN) - (s.cutters?.find((cutter) => cutter.kind === 'mmu')?.blade ?? NaN)
  const held = memory || {
    gate: s.gate,
    tip_shape: s.tip_shapes?.[s.gate],
    hair_length: s.hair_lengths?.[s.gate],
    color: s.gate_colors?.[s.gate],
    ...(past > 0 ? { length: past } : {}),
    peak: 0,
  }
  return stroke > held.peak ? { ...held, peak: stroke } : held
}
// The frame with that motion applied; the frame given is not changed. A tip placed by the live position already
// moves as it is formed
export function withMotion(s: LiveScene, motion: Motion, offcut: HeldOffcut | null = null): LiveScene {
  if (!motionActive(motion)) return s
  const stroke = motion.mmu ?? 0
  const frame = { ...s, cutter_stroke: { toolhead: motion.toolhead || 0, mmu: motion.mmu || 0 } }
  // The piece cut off at the MMU is held while the blade is down, and falls away as it lifts
  if (offcut && stroke > 0) {
    frame.mmu_offcut = offcut
    if (stroke < offcut.peak) frame.cutter_release = 1 - stroke / offcut.peak
  }
  if (motion.tip && s.gate >= 0 && s.filament_pos >= 9 && !s.tip_followed) {
    frame.tips = [...s.tips]
    frame.tips[s.gate] = (s.tips[s.gate] ?? NaN) - motion.tip * FORM_TRAVEL
    frame.tip_shapes = [...s.tip_shapes]
    frame.tip_shapes[s.gate] = 'cone'
  }
  return frame
}
