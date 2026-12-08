/*
 * Happy Hare Console
 * TD-1 scanner
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The TD-1 scanner: one in a gate's filament path, drawn on the Bowden with the color last measured for
 *       that gate, and the lens of a unit's off-path scanner, which the unit's footer shows with the reading
 *       waiting for the gate loaded next (nfc-reader.js)
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// A lens shows the color read, and is dark with a small x where there is no reading.
import { escape } from '../core/util.js'

const SPECTRUM = ['#e5484d', '#f5a524', '#46a758', '#3bb8d8', '#3e63dd', '#b658c4']
const hex = (value) =>
  /^#?[0-9a-f]{6}([0-9a-f]{2})?$/i.test(String(value || ''))
    ? String(value).replace(/^#/, '').slice(0, 6).toLowerCase()
    : null

// `state.td1` is the scene state's: {devices, colors, modes}, each by gate. Null for a gate with no scanner.
// `shared` is a scanner another gate of the unit also passes through: one in the shared Bowden.
export function td1Scanner(state, gate) {
  const devices = state.td1?.devices || [],
    serial = devices[gate]
  if (!serial) return null
  const gates = state.unit_layouts?.find((layout) => layout.gates.includes(gate))?.gates || []
  const td = state.gate_map?.td?.[gate]
  return {
    gate,
    serial,
    shared: gates.some((other) => other !== gate && devices[other] === serial),
    color: hex(state.td1.colors?.[gate]),
    td: Number.isFinite(td) ? td : null,
    mode: state.td1.modes?.[gate] || null,
  }
}

const MODES = { enabled: 'Scans when asked', auto: 'Scans on every load', disabled: 'Disabled' }
export function td1Tooltip(scanner) {
  const lines = [
    `TD-1 scanner ${scanner.serial}`,
    scanner.shared ? `Shared Bowden · Gate ${scanner.gate}` : `Gate ${scanner.gate}`,
    scanner.color ? `Color: #${scanner.color}` : 'No reading',
  ]
  if (scanner.td !== null) lines.push(`TD: ${scanner.td}`)
  if (MODES[scanner.mode]) lines.push(MODES[scanner.mode])
  return lines.join('\n')
}

// The scanner's inner part: its lens shows the color read, dark with a small x when there is none. The spectrum
// rings it, clear of it by a band of the housing (`band`) so the color stands apart
const LENS = 6.4,
  SEGMENT = (2 * Math.PI * LENS) / SPECTRUM.length
export function td1Lens(x, y, color, { scale = 1, band = '#34424e' } = {}) {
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
function housing(x, y, angle = 0, color) {
  return `<g${angle ? ` transform="rotate(${angle.toFixed(1)} ${x} ${y})"` : ''}><rect x="${x - 14}" y="${y - 9}" width="28" height="18" rx="4" fill="#34424e" stroke="#698394"/>${td1Lens(x, y, color)}</g>`
}
// A reading waiting for the gate loaded next (Happy Hare's `pending_td1`): {td, color}, null where there is none
export const td1Reading = (reading) =>
  Number.isFinite(reading?.td) ? { td: reading.td, color: hex(reading.color) } : null

// A scanner's name beside it at `x`, reading away from it (`side`), with the gate's TD centered under the name
const NAME_WIDTH = 23
export function td1Label(x, y, side, td) {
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
}) {
  let svg = `<g data-part="td1" data-gate="${scanner.gate}" data-shared="${scanner.shared}" data-tooltip="${escape(td1Tooltip(scanner))}" opacity="${((scanner.mode === 'disabled' ? 0.45 : 1) * (0.55 + 0.45 * lit)).toFixed(2)}" font-size="10">`
  svg += housing(x, y, angle, scanner.color)
  if (labelX !== null) svg += td1Label(labelX, y, side, scanner.td)
  return svg + '</g>'
}
