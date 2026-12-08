/*
 * Happy Hare Console
 * Scene readout
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: What sits around the scene: the macro names, and the sensor and device chips beneath it
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { short as sensorName, statusText } from './util.ts'
import { t } from './i18n.ts'
import type { SceneState, SensorReading } from './types.ts'

// The purge and tip-forming macros of the unit shown, and what a link to each one's variables carries
export function macroEntries(state: Partial<Pick<SceneState, 'units' | 'unit' | 'configuration'>>) {
  const unit = state.units?.indexOf(state.unit ?? '') ?? 0
  const parameters = state.configuration?.parameters?.[unit] || {}
  return [
    ['purge_macro', t('Scene.Macros.Purge')],
    ['form_tip_macro', t('Scene.Macros.TipForming')],
  ].map(([key, label]) => {
    const name = parameters[key] as string | undefined
    return {
      key,
      label,
      unit,
      macro: name || '',
      text: name === undefined ? t('Scene.Macros.NotRecorded') : name || t('Scene.Macros.None'),
    }
  })
}

// Along the filament path from the gate to the nozzle; an unknown sensor comes last
const SENSOR_PATH = [
  /^mmu_entry/,
  /^mmu_gear_touch/,
  /^mmu_exit/,
  /^mmu_shared_exit/,
  /^encoder/,
  /^filament_tension/,
  /^filament_compression/,
  /^extruder/,
  /^toolhead/,
]
const sensorRank = (name: string) => {
  const rank = SENSOR_PATH.findIndex((pattern) => pattern.test(sensorName(name)))
  return rank < 0 ? SENSOR_PATH.length : rank
}
export const sensorOrder = (a: string, b: string) =>
  sensorRank(a) - sensorRank(b) || a.localeCompare(b, undefined, { numeric: true })

// A chip for each sensor of the unit shown: lit, off or disabled, and what a press of it would do
export function sensorChips(
  unitSensors: Iterable<[string, Pick<SensorReading, 'state'> & { enabled?: boolean }]>,
  { offline, atLatest }: { offline: boolean; atLatest: boolean },
) {
  return [...unitSensors]
    .sort(([a], [b]) => sensorOrder(a, b))
    .map(([name, d]) => {
      const enabled = d.enabled ?? d.state !== null
      return {
        name,
        label: sensorName(name),
        enabled,
        state: d.state === true ? 'on' : d.state === null ? 'disabled' : 'off',
        description: enabled
          ? t('Panels.Sensors.SensorEnabled', { name })
          : t('Panels.Sensors.SensorDisabled', { name }),
        tooltip: offline
          ? t('Panels.Sensors.Recorded')
          : atLatest
            ? enabled
              ? t('Panels.Sensors.Disable', { name })
              : t('Panels.Sensors.Enable', { name })
            : t('Panels.Sensors.JumpToLive'),
      }
    })
}

// One row per Klipper object: its name, then its status
export const deviceRows = (state: Partial<Pick<SceneState, 'object_status'>>) =>
  Object.entries(state.object_status || {}).map(([name, d]) => [name, statusText(d)])
