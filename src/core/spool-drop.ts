/*
 * Happy Hare Console
 * Spool drop actions
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: What dropping a spool does: the G-code that puts a spool from the Spoolman library in a gate, moves it
 *       between gates, or takes it out
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// Pure; the pointer handling is in spool-drag.js.
import { GATE_EMPTY } from './constants.ts'
import { finite } from './util.ts'

// The printer's spoolman_support
type SpoolmanMode = string | null | undefined
// A spool of the library, as far as a drop reads it
export interface DroppedSpool {
  id: number
  name?: string
  material?: string
  vendor?: string
  color?: string
  alpha?: string
  colored?: boolean
  temperature?: number | null
  remaining?: number | null
  initial?: number | null
  place?: { here?: boolean; printer?: string } | null
}

// Klipper reads parameters as a shell would and ends a line at # or ; so text goes in quotes without them
export const gcodeText = (value: unknown) =>
  String(value ?? '')
    .replace(/["#;\\]/g, '')
    .replace(/\s+/g, ' ')
    .trim()

const weight = (value: unknown) => (finite(value) && value >= 0 ? Math.round(value) : -1)
const UNKNOWN = ' AVAILABLE=-1',
  EMPTY = ' AVAILABLE=0'

// A spool in a gate. Happy Hare takes the gate's attributes from Spoolman itself except with spoolman_support off,
// but they are sent in every mode so that the gate shows them at once. In pull mode the gate map cannot be set
// locally: Spoolman is told, and Happy Hare takes the gate from it. The gate's status is left as it is, as its
// filament has not moved; only a gate marked empty is set to unknown, to be checked
export function assignCommands({
  mode,
  gate,
  spool,
  empty = false,
}: {
  mode: SpoolmanMode
  gate: number
  spool: DroppedSpool
  empty?: boolean
}) {
  const status = empty ? UNKNOWN : ''
  if (mode === 'pull')
    return [
      `MMU_SPOOLMAN GATE=${gate} SPOOLID=${spool.id} QUIET=1`,
      ...(empty ? [`MMU_GATE_MAP GATE=${gate}${status} QUIET=1`] : []),
    ]
  const color = spool.colored === false ? '""' : spool.color + (spool.alpha && spool.alpha !== 'ff' ? spool.alpha : '')
  const temperature = finite(spool.temperature) && spool.temperature > 0 ? ` TEMP=${Math.round(spool.temperature)}` : ''
  return [
    `MMU_GATE_MAP GATE=${gate} SPOOLID=${spool.id} NAME="${gcodeText(spool.name)}" MATERIAL="${gcodeText(spool.material)}" VENDOR="${gcodeText(spool.vendor)}"` +
      ` COLOR=${color}${temperature} WEIGHT=${weight(spool.remaining)} INITIAL_WEIGHT=${weight(spool.initial)}${status} QUIET=1`,
  ]
}

// A spool taken out of a gate: its id and what was known of its filament. The gate is then empty, unless its
// filament is the one loaded
export function clearCommands({ mode, gate, loaded = false }: { mode: SpoolmanMode; gate: number; loaded?: boolean }) {
  const status = loaded ? '' : EMPTY
  return mode === 'pull'
    ? [`MMU_SPOOLMAN GATE=${gate} QUIET=1`, ...(loaded ? [] : [`MMU_GATE_MAP GATE=${gate}${status} QUIET=1`])]
    : [
        `MMU_GATE_MAP GATE=${gate} SPOOLID=-1 NAME="" MATERIAL="" VENDOR="" COLOR="" WEIGHT=-1 INITIAL_WEIGHT=-1${status} QUIET=1`,
      ]
}

// Spools are assigned from Spoolman only where the printer uses it
export const canAssign = (mode: SpoolmanMode) => mode === 'readonly' || mode === 'push' || mode === 'pull'

// What a drop does, or null where it does nothing: source is {spool, fromGate} (fromGate null for a spool taken from
// the rack), target {gate} or {rack:true}
export function dropAction(
  source: { spool?: DroppedSpool | null; fromGate?: number | null } | null | undefined,
  target: { gate?: number; rack?: boolean } | null | undefined,
  {
    mode,
    connected,
    enabled,
    loadedGate = -1,
    gateSpoolIds = [],
    gateStatus = [],
  }: {
    mode: SpoolmanMode
    connected: boolean
    enabled?: boolean
    loadedGate?: number
    gateSpoolIds?: (number | undefined)[]
    gateStatus?: (number | undefined)[]
  },
) {
  const spool = source?.spool
  if (!spool || !target || !connected || enabled === false || !canAssign(mode)) return null
  if (spool.place && !spool.place.here) return null // Another printer has it
  const holder = gateSpoolIds.indexOf(spool.id),
    from = source.fromGate ?? (holder >= 0 ? holder : null)
  if (target.rack) {
    // Only a spool taken from the gate itself is cleared by putting it back
    return !Number.isInteger(source.fromGate) || from === null
      ? null
      : {
          kind: 'clear',
          gate: from,
          hint: `Clear #${spool.id} from Gate ${from}`,
          commands: clearCommands({ mode, gate: from, loaded: from === loadedGate }),
        }
  }
  const gate = target.gate
  if (gate === undefined || !Number.isInteger(gate) || gate < 0 || gateSpoolIds[gate] === spool.id) return null
  const replaced = (gateSpoolIds[gate] ?? 0) > 0 ? ` · replaces #${gateSpoolIds[gate]}` : ''
  return {
    kind: from === null ? 'assign' : 'move',
    gate,
    hint: `Gate ${gate} ← #${spool.id}${spool.material ? ` ${spool.material}` : ''}${replaced}`,
    commands: assignCommands({ mode, gate, spool, empty: gateStatus[gate] === GATE_EMPTY }),
  }
}

// Why a spool cannot be picked up, to say so when it is tried: a gate's spool by its gate and spool id, one on the
// rack by its place. Nothing is said where nothing could be sent
export function dragRefusal({
  mode,
  connected,
  gate,
  spoolId,
  place,
}: {
  mode: SpoolmanMode
  connected: boolean
  gate?: number | null
  spoolId?: number
  place?: DroppedSpool['place']
}) {
  if (!connected || !mode) return ''
  if (!canAssign(mode)) return 'Spoolman mode is off: spools cannot be assigned'
  if (Number.isInteger(gate)) return (spoolId ?? 0) > 0 ? '' : `Gate ${gate} has no spool id to move`
  return place && !place.here ? `In use by ${place.printer}` : ''
}

const MODES: Record<string, [string, string]> = {
  off: ['off', 'cannot assign spools from spoolman'],
  readonly: [
    'read only',
    'filament details are read from Spoolman; gate assignments are not written to it (just stored locally)',
  ],
  push: ['push', 'filament details are read from Spoolman; the spool gate location is written to Spoolman'],
  pull: ['pull', 'filament details are read from Spoolman; Spoolman decides what is in each gate'],
}
export const spoolmanModeParts = (mode: SpoolmanMode) =>
  mode && MODES[mode] ? { label: `Spoolman mode: ${MODES[mode][0]}`, note: MODES[mode][1] } : null
export function spoolmanModeLine(mode: SpoolmanMode) {
  const parts = spoolmanModeParts(mode)
  return parts ? `${parts.label} · ${parts.note}` : ''
}
