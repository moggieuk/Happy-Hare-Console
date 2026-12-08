/*
 * Happy Hare Console
 * Page layout store
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The page's own state: where its panels go, which are shut, and the choices that are not remembered
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { defineStore } from 'pinia'
import { computed, reactive, watch } from 'vue'
import { normalizeLayout, mainRows, type Layout } from '../core/layout.ts'
import { useSettings } from './settings'

// A panel on the page. Two may share a place in the layout, where only one of them shows at a time
export interface PanelEntry {
  panel: string
  name: string
  startCollapsed: boolean
  present: boolean
  drawer: boolean
}

export const useUi = defineStore('ui', () => {
  const settings = useSettings()
  const panels = reactive<PanelEntry[]>([])
  const layout = computed<Layout>(() => normalizeLayout(settings.values.layout))
  function setLayout(next: Layout) {
    if (next !== layout.value) settings.set('layout', next)
  }

  function register(entry: PanelEntry) {
    panels.push(entry)
    const added = panels[panels.length - 1]
    return {
      entry: added,
      remove: () => {
        panels.splice(panels.indexOf(added), 1)
      },
    }
  }
  const showing = (id: string) => panels.filter((entry) => entry.panel === id && entry.present && !entry.drawer)
  // A panel off the page for now, or the library while it is a drawer in the playback window, has no place of its own
  const onPage = (id: string) => showing(id).length > 0
  const isDrawer = (id: string) => panels.some((entry) => entry.panel === id && entry.drawer)
  const rows = computed(() => mainRows(layout.value, onPage))
  // The panel sharing a row with this one, where two half panels on the page do
  const partner = (id: string) =>
    rows.value.find((row) => row.length === 2 && row.includes(id))?.find((other) => other !== id)
  function order(id: string) {
    const side = layout.value.side.indexOf(id)
    return side >= 0 ? side : layout.value.main.findIndex((tile) => tile.id === id)
  }
  // A half panel with no other beside it has the whole row
  const half = (id: string) => Boolean(layout.value.main.find((tile) => tile.id === id)?.half && partner(id))

  const collapsed = (entry: PanelEntry) => settings.values.collapsed[entry.name] ?? entry.startCollapsed
  function setCollapsed(entries: PanelEntry[], to: boolean) {
    const changed = entries.filter((entry) => collapsed(entry) !== to)
    if (changed.length)
      settings.set('collapsed', {
        ...settings.values.collapsed,
        ...Object.fromEntries(changed.map((entry) => [entry.name, to])),
      })
  }
  // One opened or shut takes the panel beside it along
  function toggle(entry: PanelEntry) {
    const beside = partner(entry.panel)
    setCollapsed([entry, ...(beside ? showing(beside) : [])], !collapsed(entry))
  }
  function expand(entry: PanelEntry) {
    if (collapsed(entry)) toggle(entry)
  }
  // Two in a row are open or shut together: open, if either is
  watch(
    () => rows.value.filter((row) => row.length === 2).map((row) => row.flatMap(showing)),
    (pairs) => {
      for (const both of pairs) setCollapsed(both, both.every(collapsed))
    },
    { flush: 'post' },
  )

  const debug = reactive({
    nozzleDiameter: 0.4,
    previewGateCount: 0,
    heatingPreview: false,
    slowAnimation: false,
    // The scene as scene.js drew it, to compare with its Vue components
    classicScene: false,
  })

  return {
    panels,
    layout,
    setLayout,
    register,
    onPage,
    isDrawer,
    rows,
    partner,
    order,
    half,
    collapsed,
    toggle,
    expand,
    debug,
  }
})
