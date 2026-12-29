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
import { computed, reactive, ref, watch } from 'vue'
import { clampHeight, normalizeLayout, mainRows, setHeight as withHeight, type Layout } from '../core/layout.ts'
import { useSettings } from './settings'

// A panel on the page. Two may share a place in the layout, where only one of them shows at a time
interface PanelEntry {
  panel: string
  // What its open or shut state is saved under
  id: string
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

  // A height being dragged, not yet saved
  const resizing = ref<{ ids: string[]; height: number } | null>(null)
  const beside = (id: string) => [id, partner(id)].filter((other) => other !== undefined)
  // Two in a row have one height: the taller, where each was given its own
  function height(id: string) {
    const ids = beside(id)
    if (resizing.value?.ids.includes(id)) return resizing.value.height
    const given = layout.value.main.filter((tile) => ids.includes(tile.id)).flatMap((tile) => tile.height ?? [])
    return given.length ? Math.max(...given) : null
  }
  function resize(id: string, to: number) {
    resizing.value = { ids: beside(id), height: clampHeight(to) }
  }
  // Saved for the panel and the one beside it; `null` is their usual height
  function setHeight(id: string, to: number | null) {
    resizing.value = null
    setLayout(withHeight(layout.value, beside(id), to))
  }

  const collapsed = (entry: PanelEntry) => settings.values.collapsed[entry.id] ?? entry.startCollapsed
  function setCollapsed(entries: PanelEntry[], to: boolean) {
    const changed = entries.filter((entry) => collapsed(entry) !== to)
    if (changed.length)
      settings.set('collapsed', {
        ...settings.values.collapsed,
        ...Object.fromEntries(changed.map((entry) => [entry.id, to])),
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

  // The debug controls are out of sight until asked for, and back to these when put away
  const debugDefaults = {
    previewGateCount: 0,
    slowAnimation: false,
    scaleBoundaries: false,
    // The FlowGuard graph's extra traces: the controller's workings, and what only the simulator knows
    flowDebug: false,
  }
  const debug = reactive({ ...debugDefaults })
  const debugShown = ref(false)
  function showDebug(shown: boolean) {
    debugShown.value = shown
    if (!shown) Object.assign(debug, debugDefaults)
  }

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
    height,
    resize,
    setHeight,
    collapsed,
    toggle,
    expand,
    debug,
    debugShown,
    showDebug,
  }
})
