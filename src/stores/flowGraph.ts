/*
 * Happy Hare Console
 * FlowGuard graph store
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: What the FlowGuard graph shows: the history it draws, from a loaded log or the printer being followed,
 *       the stretch of it in view and which of its traces are drawn
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import { t } from '../core/i18n.ts'
import { emptyHistory } from '../core/flow-history.ts'
import type { FlowHistory, TraceName } from '../core/flow-history.ts'
import { clampRange, duration, zoomRange } from '../core/flow-graph.ts'
import type { TimeRange } from '../core/flow-graph.ts'
import { flowLogText, isFlowLog, parseFlowLog } from '../core/flow-log.ts'

// The most of a log that is read to tell what it is
const SNIFF_BYTES = 4096
// How often the graph is told of what a printer has said since, in milliseconds
const LIVE_INTERVAL = 500

// What the graph of a printer is drawn from: its status, or the sync controller's own updates in its telemetry
export type FlowSource = 'status' | 'stream'
// Readings that say when they have changed
interface Readings {
  version: number
  history(): FlowHistory
}

// Whether a file is a log of Happy Hare's sync controller, by how it starts
export const isFlowLogFile = async (file: File | undefined) =>
  Boolean(file) && isFlowLog(await file!.slice(0, SNIFF_BYTES).text())

export const useFlowGraph = defineStore('flowGraph', () => {
  // The printer's own readings, and a log's once one is loaded
  const live = shallowRef<FlowHistory>(emptyHistory()),
    log = shallowRef<FlowHistory | null>(null)
  const logName = ref('')
  const showingLog = ref(false)
  const history = computed(() => (showingLog.value && log.value ? log.value : live.value))
  // The stretch in view: all of it, unless zoomed in
  const zoom = ref<TimeRange | null>(null)
  const range = computed<TimeRange>(() => clampRange(history.value, zoom.value ?? { from: 0, to: Infinity }))
  // While zoomed in on a printer, the stretch in view keeps up with its newest reading
  const follow = ref(true)
  const hidden = ref<TraceName[]>([])
  const ticks = ref(false),
    signed = ref(false)
  const error = ref('')
  // Counts the logs loaded, for the panel to open itself for one
  const loaded = ref(0)

  function setRange(next: TimeRange | null) {
    const whole = !next || next.to - next.from >= duration(history.value) - 1e-6
    zoom.value = whole ? null : clampRange(history.value, next)
    follow.value = whole || range.value.to >= duration(history.value) - 1e-6
  }
  const zoomBy = (factor: number, about = (range.value.from + range.value.to) / 2) =>
    setRange(zoomRange(history.value, range.value, factor, about))
  const pan = (seconds: number) =>
    zoom.value && setRange({ from: range.value.from + seconds, to: range.value.to + seconds })

  async function load(file: File) {
    try {
      const parsed = parseFlowLog(await file.text())
      if (!parsed.t.length) throw Error(t('Panels.FlowGraph.NotALog', { name: file.name }))
      // Happy Hare names the log for its gate
      const gate = /sync_(\d+)\.jsonl?$/i.exec(file.name)
      if (gate) parsed.header.gate = Number(gate[1])
      log.value = parsed
      logName.value = file.name
      showingLog.value = true
      zoom.value = null
      error.value = ''
      loaded.value++
    } catch (failure) {
      error.value = (failure as Error).message
    }
  }
  function show(which: 'live' | 'log') {
    showingLog.value = which === 'log' && Boolean(log.value)
    zoom.value = null
    follow.value = true
  }

  const source = ref<FlowSource>('status')
  let told = 0,
    version = -1,
    followed: Readings | null = null
  // The engine's readings of the printer, taken up no more often than the graph need be drawn, unless at once
  function followPrinter(readings: Readings, now: number, from: FlowSource = 'status', atOnce = false) {
    const same = readings === followed && readings.version === version
    if (same || (!atOnce && readings === followed && now - told < LIVE_INTERVAL)) return
    told = now
    followed = readings
    version = readings.version
    source.value = from
    const ended = duration(live.value)
    live.value = readings.history()
    if (showingLog.value || !zoom.value) return
    const span = zoom.value.to - zoom.value.from
    // The same stretch of time, moved along to the newest reading, or left where it was put
    if (follow.value) zoom.value = { from: duration(live.value) - span, to: duration(live.value) }
    else if (duration(live.value) < ended) zoom.value = null
  }

  const toggle = (name: TraceName) => {
    hidden.value = hidden.value.includes(name)
      ? hidden.value.filter((other) => other !== name)
      : [...hidden.value, name]
  }
  const saved = () => flowLogText(history.value)

  return {
    history,
    showingLog,
    logName,
    hasLog: computed(() => Boolean(log.value)),
    source,
    range,
    zoomed: computed(() => zoom.value !== null),
    follow,
    hidden,
    ticks,
    signed,
    error,
    loaded,
    setRange,
    zoomBy,
    pan,
    load,
    show,
    followPrinter,
    toggle,
    saved,
  }
})
