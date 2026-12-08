/*
 * Happy Hare Console
 * NFC reader menu rules
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The action menu on a unit's shared NFC reader: which commands it offers and when each can be sent
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { canSend } from './gate-menu.ts'
import { t } from './i18n.ts'
import type { MenuObjects } from './gate-menu.ts'

// A reader as `printer.mmu.nfc` lists it, and what else the menu reads
interface Reader {
  unit?: string
  shared?: { enabled?: boolean; present?: boolean; uid?: string }
}
type Objects = Omit<MenuObjects, 'mmu' | 'mmu_machine'> & {
  mmu?: { enabled?: boolean; nfc?: Reader[]; pending_nfc_tag?: unknown }
  mmu_machine?: { [unit: `unit_${number}`]: { name?: string } | undefined }
}

// Material Design Icons (Apache 2.0), 24x24
const ICONS = {
  read: 'M18,6H13A2,2 0 0,0 11,8V10.28C10.41,10.62 10,11.26 10,12A2,2 0 0,0 12,14C13.11,14 14,13.1 14,12C14,11.26 13.6,10.62 13,10.28V8H16V16H8V8H10V6H8L6,6V18H18M20,20H4V4H20M20,2H4A2,2 0 0,0 2,4V20A2,2 0 0,0 4,22H20A2,2 0 0,0 22,20V4C22,2.89 21.1,2 20,2Z',
  lookup:
    'M9.5,3A6.5,6.5 0 0,1 16,9.5C16,11.11 15.41,12.59 14.44,13.73L14.71,14H15.5L20.5,19L19,20.5L14,15.5V14.71L13.73,14.44C12.59,15.41 11.11,16 9.5,16A6.5,6.5 0 0,1 3,9.5A6.5,6.5 0 0,1 9.5,3M9.5,5C7,5 5,7 5,9.5C5,12 7,14 9.5,14C12,14 14,12 14,9.5C14,7 12,5 9.5,5Z',
  discard:
    'M19,6.41L17.59,5L12,10.59L6.41,5L5,6.41L10.59,12L5,17.59L6.41,19L12,13.41L17.59,19L19,17.59L13.41,12L19,6.41Z',
  power:
    'M16.56,5.44L15.11,6.89C16.84,7.94 18,9.83 18,12A6,6 0 0,1 12,18A6,6 0 0,1 6,12C6,9.83 7.16,7.94 8.88,6.88L7.44,5.44C5.36,6.88 4,9.28 4,12A8,8 0 0,0 12,20A8,8 0 0,0 20,12C20,9.28 18.64,6.88 16.56,5.44M13,3H11V13H13',
}

// The menu for the shared reader of unit `unit` (its index): [{id, label, icon, command, disabled}], in display order
export function nfcMenu(objects: Objects | null | undefined, unit: number, connected: boolean) {
  const mmu = objects?.mmu || {},
    send = canSend(objects || {}, connected)
  const item = (id: keyof typeof ICONS, label: string, command: string, disabled = false) => ({
    id,
    label,
    icon: ICONS[id],
    command,
    disabled: !send || disabled,
  })
  const name = objects?.mmu_machine?.[`unit_${unit}`]?.name,
    reader = `MMU_NFC SHARED=1 UNIT=${unit}`
  const shared = (mmu.nfc || []).find((status) => status.unit === name)?.shared
  if (shared?.enabled === false) return [item('power', t('Scene.Nfc.Enable'), `${reader} ENABLE=1`)]
  return [
    item('read', t('Scene.Nfc.ReadTag'), `${reader} READ=1 DEEP=1`),
    item('lookup', t('Scene.Nfc.LookUp'), `${reader} REGISTER=1`, !(shared?.present && shared.uid)),
    item('discard', t('Scene.Nfc.Discard'), 'MMU_NFC CLEAR_PENDING=1', !mmu.pending_nfc_tag),
    item('power', t('Scene.Nfc.Disable'), `${reader} ENABLE=0`),
  ]
}
