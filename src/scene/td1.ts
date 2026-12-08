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
import { escape, finite } from '../core/util.ts'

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

const MODES: Record<string, string> = { enabled: 'Scans when asked', auto: 'Scans on every load', disabled: 'Disabled' }
export function td1Tooltip(scanner: Scanner) {
  const lines = [
    `TD-1 scanner ${scanner.serial}`,
    scanner.shared ? `Shared Bowden · Gate ${scanner.gate}` : `Gate ${scanner.gate}`,
    scanner.color ? `Color: #${scanner.color}` : 'No reading',
  ]
  if (scanner.td !== null) lines.push(`TD: ${scanner.td}`)
  const mode = MODES[scanner.mode ?? '']
  if (mode) lines.push(mode)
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
export function td1Lens(
  x: number,
  y: number,
  color: string | null | undefined,
  { scale = 1, band = '#34424e' }: { scale?: number; band?: string } = {},
) {
  const ring = SPECTRUM.map(
    (shade, index) =>
      `<circle cx="${x}" cy="${y}" r="${LENS}" fill="none" stroke="${shade}" stroke-width="2" stroke-dasharray="${SEGMENT.toFixed(2)} 99" transform="rotate(${index * 60} ${x} ${y})"/>`,
  ).join('')
  const lens = color
    ? `<circle data-part="td1-lens" cx="${x}" cy="${y}" r="4.2" fill="#${color}"/>`
    : `<circle data-part="td1-lens" data-empty="true" cx="${x}" cy="${y}" r="4.2" fill="#1f2a33"/><path data-part="td1-none" d="M${x - 2} ${y - 2} L${x + 2} ${y + 2} M${x - 2} ${y + 2} L${x + 2} ${y - 2}" stroke="#8fa3b1" stroke-width="1.1" stroke-linecap="round"/>`
  return `<g${scale === 1 ? '' : ` transform="translate(${x} ${y}) scale(${scale}) translate(${-x} ${-y})"`}><circle cx="${x}" cy="${y}" r="${LENS + 1}" fill="${band}"/>${lens}${ring}</g>`
}
// A housing across the tube, around the lens
function housing(x: number, y: number, angle: number, color: string | null) {
  return `<g${angle ? ` transform="rotate(${angle.toFixed(1)} ${x} ${y})"` : ''}><rect x="${x - 14}" y="${y - 9}" width="28" height="18" rx="4" fill="#34424e" stroke="#698394"/>${td1Lens(x, y, color)}</g>`
}
// A reading waiting for the gate loaded next (Happy Hare's `pending_td1`): {td, color}, null where there is none
export interface Reading {
  td: number
  color: string | null
}
export const td1Reading = (reading: { td?: unknown; color?: unknown } | null | undefined): Reading | null =>
  reading && finite(reading.td) ? { td: reading.td, color: hex(reading.color) } : null

// A scanner's name beside it at `x`, reading away from it (`side`), with the gate's TD centered under the name
const NAME_WIDTH = 23
export function td1Label(x: number, y: number, side: number, td: number | null) {
  let svg = `<text x="${x}" y="${y}" dominant-baseline="central" text-anchor="${side > 0 ? 'start' : 'end'}" font-size="10" fill="var(--scene-text, #456078)">TD-1</text>`
  if (td !== null)
    svg += `<text data-part="td1-td" x="${x + (side * NAME_WIDTH) / 2}" y="${y + 10}" dominant-baseline="central" text-anchor="middle" font-size="8" fill="var(--scene-muted, #6e8190)">${td.toFixed(2)}</text>`
  return svg
}
// The scanner at (x, y) on the tube. `angle` turns the housing to follow a tube that is not upright. Where there is
// room beside the tube its name goes on the `side` given, with the gate's TD in small type under it where it has
// one; a gate's branch has none (`label` false), so it shows the lens alone. `lit` is 0 to 1 as its gate is selected: a
// scanner on an unselected gate's branch is dimmed as that branch's sensors are.
export function td1Markup({
  x,
  y,
  side = -1,
  angle = 0,
  scanner,
  lit = 1,
  label = true,
  labelX = label ? x + 20 * side : null,
}: {
  x: number
  y: number
  side?: number
  angle?: number
  scanner: Scanner
  lit?: number
  label?: boolean
  labelX?: number | null
}) {
  let svg = `<g data-part="td1" data-gate="${scanner.gate}" data-shared="${scanner.shared}" data-tooltip="${escape(td1Tooltip(scanner))}" opacity="${((scanner.mode === 'disabled' ? 0.45 : 1) * (0.55 + 0.45 * lit)).toFixed(2)}" font-size="10">`
  svg += housing(x, y, angle, scanner.color)
  if (labelX !== null) svg += td1Label(labelX, y, side, scanner.td)
  return svg + '</g>'
}
