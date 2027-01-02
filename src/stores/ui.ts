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
import {
  clampHeight,
  normalizeLayout,
  mainRows,
  mainShares,
  fixedRowEnds,
  setHeight as withHeight,
  sideEmpty as layoutSideEmpty,
  type Layout,
} from '../core/layout.ts'
import { expandAsked } from '../core/settings.ts'
import { useSettings } from './settings'

// A panel on the page. Two may share a place in the layout, where only one of them shows at a time
interface PanelEntry {
  panel: string
  // What its open or shut state is saved under
  id: string
  startCollapsed: boolean
  present: boolean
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
  const showing = (id: string) => panels.filter((entry) => entry.panel === id && entry.present)
  // A panel off the page for now has no place of its own
  const onPage = (id: string) => showing(id).length > 0
  const rows = computed(() => mainRows(layout.value, onPage))
  // The panels sharing a row with this one, where panels narrow enough to on the page do
  const mates = (id: string) =>
    (rows.value.find((row) => row.length > 1 && row.includes(id)) ?? []).filter((other) => other !== id)
  function order(id: string) {
    const side = layout.value.side.indexOf(id)
    return side >= 0 ? side : layout.value.main.findIndex((tile) => tile.id === id)
  }
  // A panel with others beside it in its row, so narrower than the page's main area
  const shared = (id: string) => mates(id).length > 0
  // How many of its row's columns a main panel has: the last in a row has what the others leave
  const shares = computed(() => mainShares(layout.value, onPage))
  const share = (id: string) => shares.value.get(id) ?? { fixed: 0, share: 1, rowFixed: [] }
  // No panel is left in the side column, so the main area has the page
  const sideEmpty = computed(() => layoutSideEmpty(layout.value))
  // A main panel that has been moved to the side column
  const inSide = (id: string) => layout.value.side.includes(id)
  // The last of a row of fixed panels, which holds the room the row has left
  const rowEnds = computed(() => fixedRowEnds(layout.value, onPage))
  const endsFixedRow = (id: string) => rowEnds.value.has(id)
  // A side panel that has been moved to the main area
  const inMain = (id: string) => layout.value.main.some((tile) => tile.id === id)

  // A height being dragged, not yet saved
  const resizing = ref<{ ids: string[]; height: number } | null>(null)
  const beside = (id: string) => [id, ...mates(id)]
  // Those in a row have one height: the taller, where each was given its own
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
  // One opened or shut takes the panels beside it along
  function toggle(entry: PanelEntry) {
    setCollapsed([entry, ...mates(entry.panel).flatMap(showing)], !collapsed(entry))
  }
  function expand(entry: PanelEntry) {
    if (collapsed(entry)) toggle(entry)
  }
  // Those in a row are open or shut together: open, if any is
  watch(
    () => rows.value.filter((row) => row.length > 1).map((row) => row.flatMap(showing)),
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

  // The address the page was opened by can ask for the window's whole width, whatever Settings holds
  const expanded = expandAsked(location.search)
  return {
    expanded,
    panels,
    layout,
    setLayout,
    register,
    onPage,
    rows,
    order,
    shared,
    share,
    inMain,
    inSide,
    endsFixedRow,
    sideEmpty,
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
