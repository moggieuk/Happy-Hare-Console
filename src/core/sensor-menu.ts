/*
 * Happy Hare Console
 * Sensor menu rules
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The action menu on a sensor of the simulator: the states it can be put in
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { t } from './i18n.ts'

// What a menu item asks of the simulator's sensor
export interface SensorChange {
  triggered?: boolean
  enabled?: boolean
  // Ends a hold: the sensor reads what the filament gives it again
  follow?: true
}
// A sensor as it is drawn: detecting filament or not, or with no state when it is disabled
interface Sensor {
  state: boolean | null
  enabled?: boolean
}

// Material Design Icons (Apache 2.0), 24x24
const ICONS = {
  trigger: 'M12,2A10,10 0 0,0 2,12A10,10 0 0,0 12,22A10,10 0 0,0 22,12A10,10 0 0,0 12,2Z',
  release:
    'M12,20A8,8 0 0,1 4,12A8,8 0 0,1 12,4A8,8 0 0,1 20,12A8,8 0 0,1 12,20M12,2A10,10 0 0,0 2,12A10,10 0 0,0 12,22A10,10 0 0,0 22,12A10,10 0 0,0 12,2Z',
  follow:
    'M12,4V1L8,5L12,9V6A6,6 0 0,1 18,12C18,13 17.75,13.97 17.3,14.8L18.76,16.26C19.54,15.03 20,13.57 20,12A8,8 0 0,0 12,4M12,18A6,6 0 0,1 6,12C6,11 6.25,10.03 6.7,9.2L5.24,7.74C4.46,8.97 4,10.43 4,12A8,8 0 0,0 12,20V23L16,19L12,15V18Z',
  power:
    'M16.56,5.44L15.11,6.89C16.84,7.94 18,9.83 18,12A6,6 0 0,1 12,18A6,6 0 0,1 6,12C6,9.83 7.16,7.94 8.88,6.88L7.44,5.44C5.36,6.88 4,9.28 4,12A8,8 0 0,0 12,20A8,8 0 0,0 20,12C20,9.28 18.64,6.88 16.56,5.44M13,3H11V13H13',
}

// The menu: [{id, label, icon, command, sensor, disabled}], in display order. Nothing is sent as G-code
export function sensorMenu(sensor: Sensor | null | undefined, connected: boolean) {
  const enabled = sensor ? (sensor.enabled ?? sensor.state !== null) : false,
    triggered = sensor?.state === true
  const item = (id: keyof typeof ICONS, label: string, change: SensorChange, disabled = false) => ({
    id,
    label,
    icon: ICONS[id],
    command: '',
    sensor: change,
    disabled: !connected || !sensor || disabled,
  })
  return [
    triggered
      ? item('release', t('Scene.SensorMenu.Release'), { triggered: false }, !enabled)
      : item('trigger', t('Scene.SensorMenu.Trigger'), { triggered: true }, !enabled),
    item('follow', t('Scene.SensorMenu.Follow'), { follow: true }, !enabled),
    enabled
      ? item('power', t('Scene.SensorMenu.Disable'), { enabled: false })
      : item('power', t('Scene.SensorMenu.Enable'), { enabled: true }),
  ]
}
