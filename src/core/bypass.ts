/*
 * Happy Hare Console
 * Bypass
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The bypass: filament fed straight to the extruder, Happy Hare's gate and tool -2
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// A scene state gives it the slot after the last real gate (`bypass_gate`), with an entry in every per-gate array, so
// it is drawn and slid to as any other gate. Happy Hare's own values and G-code keep -2.
import { t } from './i18n.ts'

export const BYPASS = -2
// The rack unit that holds the bypass when no MMU unit shows it as its own: no Klipper section can have this name
export const BYPASS_UNIT = '(bypass)'
// What these read of a scene state
interface Gates {
  bypass_gate?: number
  num_gates?: number
  gate_colors?: unknown[]
}
export const isBypass = (state: Gates | null | undefined, index: unknown) =>
  Number.isInteger(index) && index === state?.bypass_gate
// Happy Hare's own gate number, as text
const gateLabel = (gate: number) => (gate === BYPASS ? t('Common.Bypass') : t('Common.Gate', { gate }))
export const gateName = (state: Gates | null | undefined, index: number) =>
  isBypass(state, index) ? t('Common.Bypass') : t('Common.Gate', { gate: index })
// Real gates only: what a per-gate array held before the bypass entry was added
export const realGates = (state: Gates | null | undefined) => state?.num_gates ?? state?.gate_colors?.length ?? 0
export const gateChange = (from: number, to: number) =>
  from === BYPASS || to === BYPASS
    ? t('Common.FromTo', { from: gateLabel(from), to: gateLabel(to) })
    : t('Common.GateChange', { from, to })
