/*
 * Happy Hare Console
 * Utilities
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Small helpers shared by the console modules
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// None touches the page
import { t } from './i18n.ts'

export const DEFAULT_COLOR = '808182'
// A filament whose colour is not known is drawn in that grey, slightly see-through: Happy Hare's #808182E3
export const DEFAULT_ALPHA = 'e3'
export const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
export function number(value: unknown, fallback?: number): number
export function number(value: unknown, fallback: null): number | null
export function number(value: unknown, fallback: number | null = 0) {
  return finite(value) ? value : fallback
}
export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
export const clamp01 = (v: number) => clamp(v, 0, 1)
export const round1 = (value: number) => Number(value.toFixed(1))
// To one decimal place as text, a zero never negative
export const fixed1 = (value: number) => (Math.round(value * 10) / 10 || 0).toFixed(1)
// A two-digit hex alpha as 0 to 255: opaque where there is none
export const alphaValue = (alpha?: string | null) => (alpha && /^[0-9a-f]{2}$/i.test(alpha) ? parseInt(alpha, 16) : 255)
// The red, green and blue of a six-digit hex colour, 0 to 255 each
export const channels = (hex: string) => [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16))
// Relative luminance of a hex colour (WCAG): 0 is black, 1 is white. Anything unreadable counts as black.
export function brightness(color: string | null | undefined) {
  const hex = /^#?([0-9a-f]{6})/i.exec(color || '')?.[1]
  if (!hex) return 0
  const [r, g, b] = channels(hex).map((value) => {
    const channel = value / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
// A printer object's status for the readout, with distances (and any other number) to two decimal places.
export const statusText = (status: unknown) =>
  status === null
    ? t('Panels.Sensors.NoStatus')
    : JSON.stringify(status, (key, value) => (finite(value) ? Number(value.toFixed(2)) : value))
// 'unit0:extruder' -> 'extruder'
export const short = (name: string) => name.split(':').at(-1)!
// Happy Hare's own names for filament_pos 0 to 10 (FILAMENT_POS_NAME_MAP)
export const positions = [
  'UNLOADED AND PARKED',
  'HOMED AT GATE',
  'START OF BOWDEN',
  'IN BOWDEN',
  'END OF BOWDEN',
  'HOMED AT EXTRUDER SENSOR',
  'AT EXTRUDER GEAR',
  'PAST EXTRUDER_GEAR',
  'HOMED AT TOOLHEAD SENSOR',
  'IN EXTRUDER',
  'LOADED IN NOZZLE',
]

// The file among those dropped or chosen: there may be only one, since each takes the place of what is shown
export function oneFile<F>(files: ArrayLike<F>): F | undefined {
  if (files.length > 1) throw Error(t('Errors.File.Several', { count: files.length }))
  return files[0]
}
// Whether a file's text could be records at all: every kind the page reads is JSON, a document or a line each
export const looksLikeRecords = (text: string) => /^\s*[[{]/.test(text)

// Happy Hare's filament position: where the stepper has got to while that is reported, else where it was commanded
export function positionLabel(state: { filament_position_live?: unknown; filament_position?: unknown }) {
  const position = [state.filament_position_live, state.filament_position].find(finite)
  return position === undefined ? '' : t('Status.Position', { mm: fixed1(position) })
}

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
export const escape = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => ENTITIES[c])

// A vertical dimension line from y1 to y2 with arrowheads whose wings reach `wing` back along the line (outward if negative).
export const dimensionArrow = (x: number, y1: number, y2: number, wing = 4) => {
  const head = (y: number, reach: number) => `M${x - 3} ${y + reach} L${x} ${y} L${x + 3} ${y + reach}`,
    direction = Math.sign(y2 - y1) || 1
  return `M${x} ${y1} V${y2} ${head(y1, direction * wing)} ${head(y2, -direction * wing)}`
}
// The same between two reference lines given in either order: it stops just short of each, pointing at it. A shorter
// span has its heads at the lines, and one too short to hold them has them outside, pointing in
export const SPAN_HEADS_INSIDE = 10
export const spanArrow = (x: number, a: number, b: number) => {
  const top = Math.min(a, b),
    bottom = Math.max(a, b)
  if (bottom - top >= 14) return dimensionArrow(x, top + 2, bottom - 2)
  return dimensionArrow(x, top, bottom, bottom - top >= SPAN_HEADS_INSIDE ? 4 : -4)
}

// The Spool spacing setting runs 10 to 60; the scene lays spools out 45 to 75 pixels apart
export function spoolSpacingPixels(setting: number) {
  return 45 + (Math.max(10, Math.min(60, setting)) - 10) * 0.6
}
