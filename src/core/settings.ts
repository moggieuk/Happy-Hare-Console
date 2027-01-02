/*
 * Happy Hare Console
 * Settings
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: What the Console remembers: the choices in its settings menu, where its panels go and which are shut
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// One object, kept by the browser and, once connected, by the printer's Moonraker database.
import { DEFAULT_LAYOUT, normalizeLayout, type Layout } from './layout.ts'
import { LOCALES } from './i18n.ts'

export type SpoolStyle = 'cardboard-windowed' | 'dark-windowed' | 'cardboard-solid' | 'dark-solid'
export type OriginCorner = 'front-left' | 'front-right' | 'rear-left' | 'rear-right'
// The choices in the settings menu
interface Choices {
  theme: 'dark' | 'light'
  spoolStyle: SpoolStyle
  spoolRealism: boolean
  spoolAngle: number
  spoolSpacing: number
  unitLogos: boolean
  unitNames: boolean
  toolNumbers: boolean
  showDimensions: boolean
  // The page held to its usual width, or as wide as the window
  pageWidth: 'fixed' | 'fill'
  statusHistory: number
  bowdenSpeed: number
  purgeSpeed: number
  playbackSpeed: number
  // Whether a recording played stops at each stretch of printing
  pauseOnPrinting: boolean
  // The simulator's speed as last set here, as its factor (0 instant to 1 real time); -1 until it is set
  simulatorSpeed: number
  originCorner: OriginCorner
  showActions: boolean
  // A language's code, or '' for the browser's own
  language: string
}
export interface Settings extends Choices {
  layout: Layout
  collapsed: Record<string, boolean>
}

type Valid = (value: unknown) => boolean
const oneOf =
  (...values: unknown[]): Valid =>
  (value) =>
    values.includes(value)
const flag: Valid = (value) => typeof value === 'boolean'
// The fastest a recording is played, in times its usual pace
export const PLAYBACK_SPEEDS = 10
const within =
  (min: number, max: number): Valid =>
  (value) =>
    Number.isInteger(value) && (value as number) >= min && (value as number) <= max

// Each setting's usual value and what it may hold
const SETTINGS: { [K in keyof Choices]: [usual: Choices[K], valid: Valid] } = {
  theme: ['dark', oneOf('dark', 'light')],
  spoolStyle: ['cardboard-windowed', oneOf('cardboard-windowed', 'dark-windowed', 'cardboard-solid', 'dark-solid')],
  spoolRealism: [true, flag],
  spoolAngle: [77, within(65, 90)],
  spoolSpacing: [25, within(10, 60)],
  unitLogos: [true, flag],
  unitNames: [true, flag],
  toolNumbers: [true, flag],
  showDimensions: [true, flag],
  pageWidth: ['fixed', oneOf('fixed', 'fill')],
  statusHistory: [5000, oneOf(500, 1000, 2500, 5000, 10000)],
  bowdenSpeed: [2, oneOf(1, 2, 4)],
  purgeSpeed: [4, oneOf(1, 4, 8)],
  playbackSpeed: [2, within(1, PLAYBACK_SPEEDS)],
  pauseOnPrinting: [false, flag],
  simulatorSpeed: [-1, (value) => typeof value === 'number' && (value === -1 || (value >= 0 && value <= 1))],
  originCorner: ['front-left', oneOf('front-left', 'front-right', 'rear-left', 'rear-right')],
  showActions: [false, flag],
  language: ['', (value) => value === '' || (typeof value === 'string' && Object.hasOwn(LOCALES, value))],
}
// Whether the page's address asks for the window's whole width, over what is chosen in Settings: `?expand=true`,
// as Mainsail's navigation opens the Console in a frame. Given alone it is asked for; a value that says no is not
const NO = ['false', '0', 'no', 'off']
export function expandAsked(search: string) {
  const value = new URLSearchParams(search).get('expand')
  return value !== null && !NO.includes(value.trim().toLowerCase())
}
const MAX_PANELS = 64

// Which panels are shut, by id; one never opened or shut is not listed
function normalizeCollapsed(saved: unknown): Record<string, boolean> {
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {}
  return Object.fromEntries(
    Object.entries(saved)
      .filter(([, shut]) => flag(shut))
      .slice(0, MAX_PANELS),
  )
}

const choices = (pick: (key: keyof Choices, usual: unknown, valid: Valid) => unknown) =>
  Object.fromEntries(
    Object.entries(SETTINGS).map(([key, [usual, valid]]) => [key, pick(key as keyof Choices, usual, valid)]),
  ) as unknown as Choices

export const DEFAULTS: Settings = { ...choices((key, usual) => usual), layout: DEFAULT_LAYOUT, collapsed: {} }

// Saved settings made whole: a value that cannot be is replaced by the usual one, and anything unknown is dropped
export function normalizeSettings(saved: unknown): Settings {
  const from: Record<string, unknown> = saved && typeof saved === 'object' ? { ...saved } : {}
  return {
    ...choices((key, usual, valid) => (valid(from[key]) ? from[key] : usual)),
    layout: normalizeLayout(from.layout),
    collapsed: normalizeCollapsed(from.collapsed),
  }
}
