/*
 * Happy Hare Console
 * TD-1 menu rules
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The action menu on a TD-1 scanner: which commands it offers and when each can be sent
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// The scanner measures by itself; these ask Happy Hare to use what it reads.
import { canSend, unitOf } from './gate-menu.ts'
import { t } from './i18n.ts'
import { FILAMENT_POS_UNLOADED, FILAMENT_POS_LOADED, GATE_EMPTY } from './constants.ts'
import type { MenuObjects } from './gate-menu.ts'

type Objects = Omit<MenuObjects, 'mmu'> & {
  mmu?: MenuObjects['mmu'] & { td1?: (string | undefined)[]; pending_td1?: unknown; gate_td1_color?: string[] }
}
// A scanner in the filament path, by its gate, or a unit's off-path scanner
interface Target {
  gate?: number
  offpath?: number
}

// Material Design Icons (Apache 2.0), 24x24
const ICONS = {
  measure:
    'M12,9A3,3 0 0,0 9,12A3,3 0 0,0 12,15A3,3 0 0,0 15,12A3,3 0 0,0 12,9M12,17A5,5 0 0,1 7,12A5,5 0 0,1 12,7A5,5 0 0,1 17,12A5,5 0 0,1 12,17M12,4.5C7,4.5 2.73,7.61 1,12C2.73,16.39 7,19.5 12,19.5C17,19.5 21.27,16.39 23,12C21.27,7.61 17,4.5 12,4.5Z',
  color:
    'M17.5,12A1.5,1.5 0 0,1 16,10.5A1.5,1.5 0 0,1 17.5,9A1.5,1.5 0 0,1 19,10.5A1.5,1.5 0 0,1 17.5,12M14.5,8A1.5,1.5 0 0,1 13,6.5A1.5,1.5 0 0,1 14.5,5A1.5,1.5 0 0,1 16,6.5A1.5,1.5 0 0,1 14.5,8M9.5,8A1.5,1.5 0 0,1 8,6.5A1.5,1.5 0 0,1 9.5,5A1.5,1.5 0 0,1 11,6.5A1.5,1.5 0 0,1 9.5,8M6.5,12A1.5,1.5 0 0,1 5,10.5A1.5,1.5 0 0,1 6.5,9A1.5,1.5 0 0,1 8,10.5A1.5,1.5 0 0,1 6.5,12M12,3A9,9 0 0,0 3,12A9,9 0 0,0 12,21A1.5,1.5 0 0,0 13.5,19.5C13.5,19.11 13.35,18.76 13.11,18.5C12.88,18.23 12.73,17.88 12.73,17.5A1.5,1.5 0 0,1 14.23,16H16A5,5 0 0,0 21,11C21,6.58 16.97,3 12,3Z',
  auto: 'M12,4V1L8,5L12,9V6A6,6 0 0,1 18,12C18,13 17.75,13.97 17.3,14.8L18.76,16.26C19.54,15.03 20,13.57 20,12A8,8 0 0,0 12,4M12,18A6,6 0 0,1 6,12C6,11 6.25,10.03 6.7,9.2L5.24,7.74C4.46,8.97 4,10.43 4,12A8,8 0 0,0 12,20V23L16,19L12,15V18Z',
  power:
    'M16.56,5.44L15.11,6.89C16.84,7.94 18,9.83 18,12A6,6 0 0,1 12,18A6,6 0 0,1 6,12C6,9.83 7.16,7.94 8.88,6.88L7.44,5.44C5.36,6.88 4,9.28 4,12A8,8 0 0,0 12,20A8,8 0 0,0 20,12C20,9.28 18.64,6.88 16.56,5.44M13,3H11V13H13',
  apply: 'M5,20H19V18H5M19,9H15V3H9V9H5L12,16L19,9Z',
  discard:
    'M19,6.41L17.59,5L12,10.59L6.41,5L5,6.41L10.59,12L5,17.59L6.41,19L12,13.41L17.59,19L19,17.59L13.41,12L19,6.41Z',
}

// `target` is a scanner in the filament path, by the gate it serves ({gate}), or a unit's off-path scanner
// ({offpath: unit index}). The menu: [{id, label, icon, command, disabled}], in display order
export function td1Menu(objects: Objects | null | undefined, target: Target, connected: boolean) {
  const mmu: NonNullable<Objects['mmu']> = objects?.mmu || {},
    send = canSend(objects || {}, connected)
  const item = (id: keyof typeof ICONS, label: string, command: string, disabled = false) => ({
    id,
    label,
    icon: ICONS[id],
    command,
    disabled: !send || disabled,
  })
  const selected = mmu.gate ?? -1,
    position = mmu.filament_pos ?? -1
  if (target.offpath !== undefined) {
    // A waiting reading goes to the selected gate, unless that gate has a scanner of its own to measure it
    const own = selected >= 0 && !['none', undefined, ''].includes(mmu.td1?.[selected])
    return [
      item(
        'apply',
        selected >= 0 ? t('Scene.Td1.ApplyToGate', { gate: selected }) : t('Scene.Td1.Apply'),
        `MMU_TD1 GATE=${selected} REGISTER=1`,
        !mmu.pending_td1 || selected < 0 || own,
      ),
      item('discard', t('Scene.Td1.Discard'), 'MMU_TD1 CLEAR_PENDING=1', !mmu.pending_td1),
      item('measure', t('Scene.Td1.ReadNow'), `MMU_TD1 OFFPATH=1 UNIT=${target.offpath} READ=1`),
    ]
  }
  const gate = target.gate as number,
    mode = mmu.td1?.[gate]
  if (mode === 'disabled') return [item('power', t('Scene.Td1.Enable'), `MMU_TD1 GATE=${gate} ENABLE=1`)]
  // A loaded gate's filament is in the scanner already; any other is driven down the Bowden past it and back
  const loaded = gate === selected && position === FILAMENT_POS_LOADED
  const blocked =
    mmu.gate_status?.[gate] === GATE_EMPTY ||
    (gate !== selected &&
      position !== FILAMENT_POS_UNLOADED &&
      !(unitOf(objects?.mmu_machine, gate)?.can_crossload ?? false)) ||
    (gate === selected && position !== FILAMENT_POS_UNLOADED)
  return [
    loaded
      ? item('measure', t('Scene.Td1.Measure'), `MMU_TD1 GATE=${gate} REGISTER=1`)
      : item('measure', t('Scene.Td1.MeasureMoves'), `MMU_CHECK_GATE GATE=${gate} TD1_UPDATE=1`, blocked),
    item('color', t('Scene.Td1.ApplyColor'), `MMU_TD1 GATE=${gate} SET_COLOR=1`, !mmu.gate_td1_color?.[gate]),
    mode === 'auto'
      ? item('auto', t('Scene.Td1.AutoOff'), `MMU_TD1 GATE=${gate} AUTO=0`)
      : item('auto', t('Scene.Td1.AutoOn'), `MMU_TD1 GATE=${gate} AUTO=1`),
    item('power', t('Scene.Td1.Disable'), `MMU_TD1 GATE=${gate} ENABLE=0`),
  ]
}
