/*
 * Happy Hare Console
 * Spoolman library
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The Spoolman library: every spool Spoolman knows, in id order, and where each one is
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// Pure; the caller fetches the spools through Moonraker and puts the markup in the page.
import { DEFAULT_COLOR, DEFAULT_ALPHA, escape, channels, finite } from './util.ts'
import { spoolPercentage } from './scene-state.ts'
import { key, t } from './i18n.ts'
import type { MessageKey } from './i18n.ts'
import { renderSpool, translucent } from '../scene/spool.ts'

// A spool as Spoolman lists it
export interface Spool {
  id: number
  filament?: {
    material?: string
    name?: string
    vendor?: { name?: string }
    color_hex?: string
    multi_color_hexes?: string
    weight?: number
    settings_extruder_temp?: number
  }
  initial_weight?: number
  remaining_weight?: number
  tags?: (string | { uid?: string } | null)[]
  extra?: Record<string, string>
}
// What is known of this printer, to say where a spool is
interface Where {
  gateSpoolIds?: (number | undefined)[]
  units?: { gates?: number[]; display_name?: string }[]
  hostname?: string
}
interface Place {
  here: boolean
  stored: boolean
  printer: string
  unit?: string
  gate: number
}
export type LibraryEntry = ReturnType<typeof libraryEntries>[number]
interface Drawing {
  style: string
  realism: boolean
}

// Moonraker's pass-through to Spoolman: every spool that is not archived, in one reply
export const spoolsQuery = { request_method: 'GET', path: '/v1/spool', query: 'sort=id:asc', use_v2_response: true }

// Spoolman keeps each extra field as a JSON-encoded string
function extraValue(extra: Spool['extra'], key: string): unknown {
  try {
    return JSON.parse(extra?.[key] as string)
  } catch {
    return undefined
  }
}

const hex = (value: string | undefined) =>
  value && /^[0-9a-f]{6}/i.test(value) ? value.slice(0, 6).toLowerCase() : null

// Where a spool is. One in a gate of this printer is known from its gate map, which is current whatever Happy Hare has
// written to Spoolman; one in another printer's MMU only from the fields Happy Hare keeps on the spool, which name the
// printer and the gate but not the MMU unit. `stored` is whether Spoolman has the place too
function placeOf(spool: Spool, { gateSpoolIds = [], units = [], hostname = '' }: Where): Place | null {
  const gate = gateSpoolIds.indexOf(spool.id)
  const printer = extraValue(spool.extra, 'printer_name'),
    recorded = Number(extraValue(spool.extra, 'mmu_gate_map'))
  if (gate >= 0)
    return {
      here: true,
      stored: Boolean(hostname) && printer === hostname && recorded === gate,
      printer: hostname,
      unit: units.find((unit) => unit.gates?.includes(gate))?.display_name || 'MMU',
      gate,
    }
  return typeof printer === 'string' && printer && printer !== hostname && Number.isInteger(recorded) && recorded >= 0
    ? { here: false, stored: true, printer, gate: recorded }
    : null
}

// The RFIDs Spoolman has for a spool: in the extra field Happy Hare keeps, and as its own tags. The rack marks the
// spools that have one; in a gate the mark is drawn where the gate has a reader of its own
const rfids = (spool: Spool) => [
  ...new Set(
    [
      ...(spool.tags || []).map((tag) => (typeof tag === 'string' ? tag : tag?.uid)),
      ...String(extraValue(spool.extra, 'rfid_tag') ?? spool.extra?.rfid_tag ?? '').split(','),
    ]
      .map((id) => String(id ?? '').trim())
      .filter(Boolean),
  ),
]

export function libraryEntries(spools: Spool[] | null | undefined, where: Where = {}) {
  // The id goes into the wall's markup, so only a whole number is a spool
  return (spools || [])
    .filter((spool) => Number.isInteger(spool.id))
    .sort((a, b) => a.id - b.id)
    .map((spool) => {
      const filament = spool.filament || {},
        material = filament.material || ''
      const initial = spool.initial_weight ?? filament.weight ?? null,
        remaining = spool.remaining_weight ?? null
      return {
        id: spool.id,
        color: hex(filament.color_hex) || hex(filament.multi_color_hexes) || DEFAULT_COLOR,
        colored: Boolean(hex(filament.color_hex) || hex(filament.multi_color_hexes)),
        alpha: /^[0-9a-f]{8}$/i.test(filament.color_hex || '')
          ? (filament.color_hex || '').slice(6).toLowerCase()
          : hex(filament.color_hex) || hex(filament.multi_color_hexes)
            ? 'ff'
            : DEFAULT_ALPHA,
        percent: spoolPercentage(initial, remaining),
        material,
        name: filament.name || '',
        vendor: filament.vendor?.name || '',
        temperature: filament.settings_extruder_temp ?? null,
        initial,
        remaining,
        tagged: rfids(spool).length > 0,
        rfids: rfids(spool),
        place: placeOf(spool, where),
      }
    })
}

// The colours the library can be searched by, each as the shades that go by that name. A spool is of a colour when it
// is near any of them, by distance in RGB as Happy Hare matches colours (MmuColorUtils.find_closest_color), though with
// the three channels weighed alike: its weights, which favour green, let a green pass for a blue. The shades are
// spread widely, so a colour between two names is found under both
const SHADES: Record<string, string[]> = {
  Black: ['000000', '1c1c1c', '303030'],
  White: ['ffffff', 'f2f2f2', 'e4e4e4'],
  Gray: ['808080', 'a0a0a0', '606060', 'c0c0c0', '484848'],
  Red: ['ff0000', 'c00000', 'e03030', '8b0000', 'ff4040', 'b22222'],
  Orange: ['ff8000', 'ffa500', 'e06000', 'ff6020', 'ff9a40'],
  Yellow: ['ffff00', 'ffd700', 'e6c800', 'fff060', 'f0e68c'],
  Green: ['008000', '00c000', '32cd32', '60d060', '006400', '9acd32', '2e8b57', '90ee90', '20b090'],
  Teal: ['008080', '00c0c0', '00ffff', '40e0d0', '20b2aa', '5f9ea0'],
  Blue: ['0000ff', '0040c0', '1e90ff', '4169e1', '000080', '87ceeb', '4682b4'],
  Purple: ['800080', '8a2be2', '9370db', '6a0dad', 'ba55d3', '4b0082'],
  Pink: ['ffc0cb', 'ff69b4', 'ff1493', 'ff80c0', 'e75480', 'db7093'],
  Brown: ['8b4513', 'a0522d', '6b4423', 'd2b48c', 'c19a6b', '5c4033'],
}
// Each with the name the library lists it by
export const COLORS = [
  { id: 'Black', name: key('Library.Colors.Black') },
  { id: 'White', name: key('Library.Colors.White') },
  { id: 'Gray', name: key('Library.Colors.Gray') },
  { id: 'Red', name: key('Library.Colors.Red') },
  { id: 'Orange', name: key('Library.Colors.Orange') },
  { id: 'Yellow', name: key('Library.Colors.Yellow') },
  { id: 'Green', name: key('Library.Colors.Green') },
  { id: 'Teal', name: key('Library.Colors.Teal') },
  { id: 'Blue', name: key('Library.Colors.Blue') },
  { id: 'Purple', name: key('Library.Colors.Purple') },
  { id: 'Pink', name: key('Library.Colors.Pink') },
  { id: 'Brown', name: key('Library.Colors.Brown') },
]
const NEAR = 40 ** 2
export function colorIsNear(color: string, id: string) {
  if (!id) return true
  const rgb = channels(color)
  return (SHADES[id] || []).some(
    (shade) => channels(shade).reduce((sum, value, at) => sum + (value - rgb[at]) ** 2 / 3, 0) <= NEAR,
  )
}

// The spools a search leaves: every word of the text is in the material, filament name or vendor, and the colour is
// near the one named. A spool with no colour is of no colour
export function filterEntries<E extends Pick<LibraryEntry, 'material' | 'name' | 'vendor' | 'colored' | 'color'>>(
  entries: E[],
  { text = '', color = '' } = {},
) {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean)
  return entries.filter((entry) => {
    const about = `${entry.material} ${entry.name} ${entry.vendor}`.toLowerCase()
    return words.every((word) => about.includes(word)) && (!color || (entry.colored && colorIsNear(entry.color, color)))
  })
}

export const locatorLines = (place: Pick<Place, 'printer' | 'unit' | 'gate'> | null | undefined) =>
  place ? [place.printer, place.unit, t('Common.Gate', { gate: place.gate })].filter(Boolean) : []

export function libraryTooltip(entry: LibraryEntry) {
  const lines = [t('Spool.SpoolId', { value: entry.id })]
  // i18n: every message of Spool
  const add = (label: MessageKey, value: unknown) => {
    if (value !== '' && value !== null && value !== undefined) lines.push(t(label, { value: String(value) }))
  }
  add('Spool.Material', entry.material)
  add('Spool.Filament', entry.name)
  add('Spool.Vendor', entry.vendor)
  add('Spool.Color', `#${translucent(entry.color, entry.alpha)}`)
  add('Spool.Temperature', entry.temperature)
  lines.push(
    finite(entry.percent)
      ? t('Spool.Weight', {
          remaining: String(entry.remaining),
          initial: String(entry.initial),
          percent: Math.round(entry.percent),
        })
      : t('Spool.WeightUnavailable'),
  )
  if (entry.place) {
    const place = { place: locatorLines(entry.place).slice(0, -1).join(', '), gate: entry.place.gate }
    lines.push(entry.place.stored ? t('Library.Place', place) : t('Library.PlaceLocal', place))
  }
  if (entry.rfids?.length) lines.push(t('Spool.Rfid', { value: entry.rfids.join(', ') }))
  return lines.join('\n')
}

// The wall is seen from one angle, whatever the scene's spools are turned to
export const LIBRARY_VIEW_ANGLE = (77 * Math.PI) / 180
// A spool's cell in the spool's own units: as wide as the spool, and ending at its foot so that it stands on the shelf
const LIBRARY_CELL = { x: -6, y: -19, width: 22, height: 36 }
// How far apart the spools stand, in the same units: almost touching
const LIBRARY_PITCH = 22.5

// How large the spools are drawn, in pixels to a unit, and how many stand on a shelf. A wall as wide as the page
// usually allows (`fullWidth`) holds sixteen to a shelf. Narrower, they stay that size and fewer fit, down to ten;
// narrower still, ten are kept and the spools are drawn smaller. Wider, on a page with the whole window's width, they
// stay that size too and the shelf holds more
const SHELF_USUAL = 16,
  SHELF_FEWEST = 10
export function rackLayout(width: number, fullWidth: number) {
  const unit = Math.min(fullWidth / (SHELF_USUAL * LIBRARY_PITCH), width / (SHELF_FEWEST * LIBRARY_PITCH))
  return { unit, perRow: Math.max(SHELF_FEWEST, Math.floor(width / (LIBRARY_PITCH * unit) + 1e-6)) }
}

// One cell for each spool, on a shelf: the spool as the MMU draws it. The cell carries the spool's id for whatever is
// later done to it
export function spoolLibraryMarkup(entries: LibraryEntry[], { style, realism }: Drawing) {
  const viewAngle = LIBRARY_VIEW_ANGLE
  return entries
    .map((entry) => {
      // A spool that is in an MMU is still drawn in its place, dim and without its percentage, under a badge saying where
      const drawing = renderSpool({
        idPrefix: `library-${entry.id}`,
        style,
        color: translucent(entry.color, entry.alpha),
        fillPercent: entry.percent ?? 100,
        showFillPercent: !entry.place && finite(entry.percent),
        tag: entry.tagged,
        viewAngle,
        shadowStyle: realism ? 'blur' : 'crisp',
        windingLines: realism,
      })
      const locator = entry.place
        ? `<span class="library-locator">${locatorLines(entry.place)
            .map((line) => `<span>${escape(line)}</span>`)
            .join('')}</span>`
        : ''
      return (
        `<figure class="library-spool${entry.place ? ' library-away' : ''}${entry.place && !entry.place.here ? ' library-elsewhere' : ''}${entry.place && !entry.place.stored ? ' library-local' : ''}" data-spool-id="${entry.id}" data-tooltip="${escape(libraryTooltip(entry))}">` +
        `<svg viewBox="${LIBRARY_CELL.x} ${LIBRARY_CELL.y} ${LIBRARY_CELL.width} ${LIBRARY_CELL.height}" aria-hidden="true">${drawing}</svg>${locator}<figcaption><span class="library-id">#${entry.id}</span><span class="library-material">${escape(entry.material)}</span></figcaption></figure>`
      )
    })
    .join('')
}

// The picture of a spool being carried between the rack and a gate
export function spoolGhostMarkup(
  entry: Partial<Pick<LibraryEntry, 'color' | 'alpha' | 'percent' | 'tagged'>>,
  { style, realism }: Drawing,
) {
  return `<svg viewBox="${LIBRARY_CELL.x} ${LIBRARY_CELL.y} ${LIBRARY_CELL.width} ${LIBRARY_CELL.height}" aria-hidden="true">${renderSpool(
    {
      idPrefix: 'spool-ghost',
      style,
      color: translucent(entry.color as string, entry.alpha),
      fillPercent: entry.percent ?? 100,
      showFillPercent: false,
      tag: entry.tagged !== false,
      viewAngle: LIBRARY_VIEW_ANGLE,
      shadowStyle: realism ? 'blur' : 'crisp',
      windingLines: realism,
    },
  )}</svg>`
}
