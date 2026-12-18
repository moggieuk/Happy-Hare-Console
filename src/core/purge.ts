/*
 * Happy Hare Console
 * Purge
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The purge: its color as one filament gives way to the next, and the pile it leaves
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { DEFAULT_COLOR, channels } from './util.ts'
import { EXTRUDER_X } from './scene-geometry.ts'
import type { PurgePlan } from './types.ts'

// What these read of a scene state
interface PurgeState {
  purge_transition?: PurgePlan | null
  nozzle_color?: string
  filament?: { retained_color?: string }
  extruded_mm?: number
  purge_base_mm?: number
  purge_drop?: number
}

// Blend through the last retained melt, finishing when its volume has cleared.
export function purgeColor(state: PurgeState, deposited: number) {
  const plan = state.purge_transition
  if (!plan) return state.nozzle_color || state.filament?.retained_color || DEFAULT_COLOR
  let fraction =
    plan.mix_mm > 0
      ? Math.max(0, Math.min(1, (deposited - plan.start_mm - plan.retained_mm + plan.mix_mm) / plan.mix_mm))
      : Number(deposited >= plan.start_mm + plan.retained_mm)
  fraction = fraction * fraction * (3 - 2 * fraction)
  const to = channels(plan.new_color)
  return channels(plan.old_color)
    .map((from, i) =>
      Math.round(from * (1 - fraction) + to[i] * fraction)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')
}

// The melt left at the nozzle keeps its colour until the incoming filament has pushed all of it out.
export function meltColor(state: PurgeState) {
  const plan = state.purge_transition
  return plan && (state.extruded_mm || 0) < plan.start_mm + plan.retained_mm - 1e-6
    ? plan.old_color
    : state.nozzle_color || state.filament?.retained_color || DEFAULT_COLOR
}

// Deposited strand color depends only on extrusion, never the timed nozzle fill.
// Purged past the nozzle's melt, the new colour takes this much more to clear the outlet
const OUTLET_FLUSH_MM = 2
export function purgeOutletColor(state: PurgeState, deposited: number): string {
  const plan = state.purge_transition
  if (!plan) return purgeColor(state, deposited)
  const arrival = plan.nozzle_arrival_mm ?? plan.start_mm + plan.retained_mm
  return purgeColor(
    {
      ...state,
      purge_transition: { ...plan, start_mm: arrival, retained_mm: OUTLET_FLUSH_MM, mix_mm: OUTLET_FLUSH_MM },
    },
    deposited,
  )
}

// Equal volume of round 1.75mm feedstock and a round nozzle-sized strand.
// Klipper's own, where it is a size a nozzle can be
export const NOZZLE_DIAMETER = 0.4
export const nozzleSize = (value: unknown) =>
  Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : NOZZLE_DIAMETER
export function purgeStrandLength(feedLength: number, nozzleDiameter = NOZZLE_DIAMETER) {
  return Math.max(0, feedLength) * (1.75 / nozzleDiameter) ** 2
}

// Strand drawn per unit of pile: the pile builds at half the strand's rate, so it falls away half as often
const PILE_STRAND = 2

export function purgeCoils(state: PurgeState, nozzleDiameter = NOZZLE_DIAMETER) {
  const ratio = purgeStrandLength(1, nozzleDiameter)
  const total = purgeStrandLength((state.extruded_mm || 0) - (state.purge_base_mm || 0), nozzleDiameter)
  const amount = (total % (36 * PILE_STRAND)) / PILE_STRAND
  const base = (state.purge_base_mm || 0) + (total - amount * PILE_STRAND) / ratio
  // The drawing uses 7px for 1.75mm filament; leave a small gap between strands.
  const pitch = ((7 * nozzleDiameter) / 1.75) * 1.15
  const capacity = 32 / pitch
  const layers = Math.max(0, ((Math.min(30, amount) - 1.2) / 28.8) * capacity)
  const coils = []
  for (let layer = 0; layer < Math.ceil(layers); layer++) {
    const height = layer * pitch,
      y = 498 - height,
      radius = 23 - (height * 1.75) / 3.2
    const bend = pitch / 3.2
    coils.push({
      path: `M${EXTRUDER_X},${y} C${EXTRUDER_X + radius},${y - 5 * bend} ${EXTRUDER_X + radius},${y + 5 * bend} ${EXTRUDER_X},${y + 2 * bend} S${EXTRUDER_X - radius * 1.6},${y - 3 * bend} ${EXTRUDER_X},${y - 3 * bend}`,
      fraction: Math.min(1, layers - layer),
      color: purgeOutletColor(state, base + ((1.2 + (layer * 28.8) / capacity) * PILE_STRAND) / ratio),
    })
  }
  return { amount, layers, pitch, coils, drop: state.purge_drop ?? Math.max(0, (amount - 30) / 6) }
}
