/*
 * Happy Hare Console
 * Scene model context
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: What every part of the scene model shares: the view and settings one drawing is made from, and what the
 *       scene remembers from one drawing to the next
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import type { viewModel } from '../../core/view-model.ts'
import type { Tween } from '../../core/scene-geometry.ts'
import type { withdrawTip } from '../../core/filament-motion.ts'
import { translucent } from '../spool.ts'
import type { SpoolRenderer } from '../spool.ts'
import { DEFAULT_COLOR, alphaValue, channels } from '../../core/util.ts'

export type View = ReturnType<typeof viewModel>
export type State = View['state']
type Shown = View['event']

// How the scene is drawn: the remembered choices, the page it is drawn in, and the debug controls
export interface Settings {
  spoolSpacing: number
  spoolAngle: number
  spoolStyle: string
  spoolRealism: boolean
  unitLogos: boolean
  unitNames: boolean
  toolNumbers: boolean
  dark: boolean
  width: number
  reducedMotion: boolean
  previewGateCount: number
  // Debug (temporary)
  scaleBoundaries: boolean
}

export interface Hooks {
  // The animation clock, in milliseconds
  now(): number
  requestFrame(): void
  // A tooltip or menu is open over the rack
  rackHeld(): boolean
  rackMoved?(): void
}

// The attributes that make a label open its parameter in the editor; none where it does not
export type Link = Record<string, string | number>

// What one frame is drawn from: each part reads what it needs
export interface Frame {
  view: View
  viewMode: View['viewMode']
  offline: boolean
  live: boolean
  paused: boolean
  playing: View['playing']
  played: number
  events: View['events']
  sensorPulse: View['sensorPulse']
  e: Shown
  s: State
}

// What the scene keeps between drawings
export interface Memory {
  hooks: Hooks
  view: View | null
  settings: Settings
  spoolAngles: Map<number, number>
  spoolArrowVisibility: Map<number, number>
  spoolDirections: Map<number, string>
  spoolLastFrame: number | null
  spoolSession: unknown
  spoolScan: { gate: number; phase: number } | null
  spoolRenderers: Map<number, SpoolRenderer>
  renderedSpoolState: State | null
  // The rack of units scrolls to the selected gate; the edge arrows add a manual shift until the gate changes
  rackGate: number | null
  rackManualShift: number
  rackTween: Tween | null
  bowdenDetached: boolean
  rackShift: number | null
  rackSlideStart: number | null
  rackSlideHidden: boolean
  rackSliding: boolean
  lastActivity: number
  // The tip as last drawn, and the hold a playing move started with
  lastTip: { gate: number; raw: number; drawn: number } | null
  // How far, as last drawn, a gate's filament would be taken back were it ejected
  ejectReach: ((gate: number) => number | null) | null
  moveHold: { seq: number; start: number } | null
  gearSpacingTween: Tween | null
  withdrawal: ReturnType<typeof withdrawTip> | null
  // The drawing's bounds, which follow the rack
  viewBox: string
}

// Where the gears and a gate's entry sensor are, before `hardwareOffset`
export const GEAR_Y = 459,
  ENTRY_Y = 489,
  GEAR_RADIUS = 14.25
// How far along its tube a filament is drawn from: just inside the upper spool rim
export const SPOOL_TIP = 570 - 504
export const MASK_HEIGHT = 700

// A gate with no filament and no known weight has had its spool taken away: Happy Hare clears both on an eject
export function spoolFill(state: Pick<State, 'spool_percentages' | 'gate_status'>, gate: number) {
  return state.spool_percentages?.[gate] ?? (state.gate_status?.[gate] === 0 ? 0 : 100)
}
// A gate that still reports filament has it to draw, though the weight says its spool is used up
export function spoolGone(state: Pick<State, 'spool_percentages' | 'gate_status'>, gate: number) {
  return spoolFill(state, gate) === 0 && (state.gate_status?.[gate] ?? 0) === 0
}

// A filament's color as drawn, with its alpha where it is translucent, as its spool is wound
export const gateShade = (s: Pick<State, 'gate_colors' | 'gate_color_alpha'>, gate: number) =>
  translucent(s.gate_colors[gate] || DEFAULT_COLOR, s.gate_color_alpha?.[gate])
export const incomingShade = (s: Pick<State, 'filament'>) =>
  translucent(s.filament?.incoming_color || DEFAULT_COLOR, s.filament?.incoming_alpha)

// The melt and the purge carry no alpha of their own: each takes that of the filament it came from, and a blend of
// two its share of each
export function meltShade(
  s: Pick<State, 'filament' | 'gate_colors' | 'gate_color_alpha' | 'purge_transition'>,
  color: string,
) {
  const opacity = (shade: string) => {
    const alpha =
      shade === s.filament?.incoming_color
        ? s.filament.incoming_alpha
        : s.gate_color_alpha?.[s.gate_colors?.indexOf(shade) ?? -1]
    return alphaValue(alpha)
  }
  const plan = s.purge_transition
  let value = opacity(color)
  if (plan && color !== plan.old_color && color !== plan.new_color) {
    const from = channels(plan.old_color),
      to = channels(plan.new_color),
      at = channels(color)
    const span = to.reduce((sum, channel, i) => sum + (channel - from[i]) ** 2, 0)
    const share = span ? at.reduce((sum, channel, i) => sum + (channel - from[i]) * (to[i] - from[i]), 0) / span : 1
    value =
      opacity(plan.old_color) + (opacity(plan.new_color) - opacity(plan.old_color)) * Math.max(0, Math.min(1, share))
  }
  return translucent(color, Math.round(value).toString(16).padStart(2, '0'))
}
