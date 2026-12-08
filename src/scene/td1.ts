/*
 * Happy Hare Console
 * TD-1 scanner
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The TD-1 scanner: one in a gate's filament path, drawn on the Bowden with the color last measured for
 *       that gate, and the lens of a unit's off-path scanner, which the unit's footer shows with the reading
 *       waiting for the gate loaded next (nfc-reader.ts)
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// A lens shows the color read, and is dark with a small x where there is no reading.
import { finite } from '../core/util.ts'
import { key, t } from '../core/i18n.ts'
import type { MessageKey } from '../core/i18n.ts'

const SPECTRUM = ['#e5484d', '#f5a524', '#46a758', '#3bb8d8', '#3e63dd', '#b658c4']
const hex = (value: unknown) =>
  /^#?[0-9a-f]{6}([0-9a-f]{2})?$/i.test(String(value || ''))
    ? String(value).replace(/^#/, '').slice(0, 6).toLowerCase()
    : null

// `state.td1` is the scene state's: {devices, colors, modes}, each by gate. Null for a gate with no scanner.
// `shared` is a scanner another gate of the unit also passes through: one in the shared Bowden.
export interface Scanner {
  gate: number
  serial: string
  shared: boolean
  color: string | null
  td: number | null
  mode: string | null
}
export interface ScannerState {
  td1?: { devices?: (string | undefined)[]; colors?: unknown[]; modes?: unknown[] }
  unit_layouts?: { gates: number[] }[]
  gate_map?: { td?: (number | undefined)[] }
}
export function td1Scanner(state: ScannerState, gate: number): Scanner | null {
  const devices = state.td1?.devices || [],
    serial = devices[gate]
  if (!serial) return null
  const gates = state.unit_layouts?.find((layout) => layout.gates.includes(gate))?.gates || []
  const td = state.gate_map?.td?.[gate]
  return {
    gate,
    serial,
    shared: gates.some((other) => other !== gate && devices[other] === serial),
    color: hex(state.td1?.colors?.[gate]),
    td: finite(td) ? td : null,
    mode: (state.td1?.modes?.[gate] as string | undefined) || null,
  }
}

const MODES: Record<string, MessageKey> = {
  enabled: key('Scene.Td1.Modes.Enabled'),
  auto: key('Scene.Td1.Modes.Auto'),
  disabled: key('Scene.Td1.Modes.Disabled'),
}
export function td1Tooltip(scanner: Scanner) {
  const lines = [
    t('Scene.Td1.Scanner', { serial: scanner.serial }),
    scanner.shared ? t('Scene.Td1.SharedBowden', { gate: scanner.gate }) : t('Common.Gate', { gate: scanner.gate }),
    scanner.color ? t('Scene.Td1.Color', { color: scanner.color }) : t('Scene.Td1.NoReading'),
  ]
  if (scanner.td !== null) lines.push(t('Scene.Td1.Td', { td: scanner.td }))
  const mode = MODES[scanner.mode ?? '']
  if (mode) lines.push(t(mode))
  return lines.join('\n')
}

// The scanner's inner part: its lens shows the color read, dark with a small x when there is none. The spectrum
// rings it, clear of it by a band of the housing (`band`) so the color stands apart
export const LENS = 6.4,
  SEGMENT = (2 * Math.PI * LENS) / SPECTRUM.length
// The spectrum around a lens, as its template draws it
export const LENS_RING = SPECTRUM.map((shade, index) => ({ shade, turn: index * 60 }))
// How strongly a scanner shows: dimmed where it is disabled, and on a gate that is not selected
export const td1Opacity = (scanner: Scanner, lit = 1) =>
  ((scanner.mode === 'disabled' ? 0.45 : 1) * (0.55 + 0.45 * lit)).toFixed(2)
export const TD1_NAME_WIDTH = 23
// A reading waiting for the gate loaded next (Happy Hare's `pending_td1`): {td, color}, null where there is none
export interface Reading {
  td: number
  color: string | null
}
export const td1Reading = (reading: { td?: unknown; color?: unknown } | null | undefined): Reading | null =>
  reading && finite(reading.td) ? { td: reading.td, color: hex(reading.color) } : null
