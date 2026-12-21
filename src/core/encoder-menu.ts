/*
 * Happy Hare Console
 * Encoder menu rules
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The action menu on an encoder: which commands it offers and when each can be sent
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

// A unit's encoder by the unit's index, and with an encoder per gate the gate of the wheel
interface Target {
  encoder: number
  gate?: number
}

// Material Design Icons (Apache 2.0), 24x24
const ICONS = {
  reset:
    'M13,3A9,9 0 0,0 4,12H1L4.89,15.89L4.96,16.03L9,12H6A7,7 0 0,1 13,5A7,7 0 0,1 20,12A7,7 0 0,1 13,19C11.07,19 9.32,18.21 8.06,16.94L6.64,18.36C8.27,20 10.5,21 13,21A9,9 0 0,0 22,12A9,9 0 0,0 13,3Z',
}

// The menu: [{id, label, icon, command, disabled}], in display order
export function encoderMenu(objects: MenuObjects | null | undefined, target: Target, connected: boolean) {
  const wheel = target.gate === undefined ? '' : ` GATE=${target.gate}`
  return [
    {
      id: 'reset',
      label: t('Scene.EncoderReset'),
      icon: ICONS.reset,
      command: `MMU_ENCODER UNIT=${target.encoder}${wheel} POS=0`,
      disabled: !canSend(objects || {}, connected),
    },
  ]
}
