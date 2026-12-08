/*
 * Happy Hare Console
 * Settings store
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The remembered settings as components read them
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// The keeping itself (browser storage, the printer's copy) is settings-store.js; this holds a reactive copy that
// follows it.
import { defineStore } from 'pinia'
import { ref, watch, type WatchOptions } from 'vue'
import { settings as kept } from '../core/settings-store.js'
import { DEFAULTS } from '../core/settings.js'

export interface PanelTile {
  id: string
  half?: boolean
}
export interface PanelLayout {
  side: string[]
  main: PanelTile[]
}
export interface Settings {
  theme: 'dark' | 'light'
  spoolStyle: string
  spoolRealism: boolean
  spoolAngle: number
  spoolSpacing: number
  unitLogos: boolean
  unitNames: boolean
  toolNumbers: boolean
  showDimensions: boolean
  libraryLayout: 'drawer' | 'panel'
  statusHistory: number
  bowdenSpeed: number
  purgeSpeed: number
  originCorner: string
  layout: PanelLayout
  collapsed: Record<string, boolean>
}

const read = () => Object.fromEntries(Object.keys(DEFAULTS).map((key) => [key, kept.get(key)])) as unknown as Settings

export const useSettings = defineStore('settings', () => {
  const values = ref<Settings>(read())
  // The printer's copy has replaced the browser's
  kept.watch(() => {
    values.value = read()
  })
  function set<K extends keyof Settings>(key: K, value: Settings[K]) {
    kept.set(key, value)
    values.value = { ...values.value, [key]: kept.get(key) }
  }
  // Told at once, as the change is made
  function on<K extends keyof Settings>(key: K, reaction: (value: Settings[K]) => void, options: WatchOptions = {}) {
    return watch(
      () => values.value[key],
      (value) => reaction(value),
      { flush: 'sync', ...options },
    )
  }
  return { values, set, on }
})
