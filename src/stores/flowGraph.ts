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
import type { FlowHistory, FlowView, TraceName } from '../core/flow-history.ts'
import { clampRange, cursorIndex, duration, flowReadout, zoomRange } from '../core/flow-graph.ts'
import type { TimeRange } from '../core/flow-graph.ts'
import { flowLogText, isFlowLog, parseFlowLog } from '../core/flow-log.ts'
import { isFlowFile, isTelemetryFile, parseFlowFile } from '../core/flow-stream.ts'
import type { StreamFlow } from '../core/flow-stream.ts'
import { gateSummary } from '../core/file-summary.ts'
import { usePage } from './page'

// The most of a log that is read to tell what it is
const SNIFF_BYTES = 4096
// How often the graph is told of what a printer has said since, in milliseconds
const LIVE_INTERVAL = 500

// What the graph of a printer is drawn from: its status, or the sync controller's own updates in its telemetry
export type FlowSource = 'status' | 'stream'
// Readings that say when they have changed. Those of the telemetry are kept a gate at a time
interface Readings {
  version: number
  history(gate?: number | null, view?: FlowView): FlowHistory
  current?: number | null
  gates?(): number[]
  gateFrom?(stamp: number): number | null
  fileText?(gate?: number | null): string
}

// Whether a file is for the graph alone, by how it starts: one gate's updates, or a log of Happy Hare's sync
// controller
export const isFlowLogFile = async (file: File | undefined) => {
  if (!file) return false
  const start = await file.slice(0, SNIFF_BYTES).text()
  return isFlowFile(start) || isFlowLog(start)
}

export const useFlowGraph = defineStore('flowGraph', () => {
  // The printer's own readings, or a recording's, and a file's once one is loaded
  const live = shallowRef<FlowHistory>(emptyHistory()),
    log = shallowRef<FlowHistory | null>(null)
  // The updates a loaded file held, where it is one gate's and not a log
  let file: StreamFlow | null = null
  const logName = ref('')
  const showingLog = computed(() => log.value !== null)
  const history = computed(() => log.value ?? live.value)
  // The stretch in view: all of it, unless zoomed in
  const zoom = ref<TimeRange | null>(null)
  const range = computed<TimeRange>(() => clampRange(history.value, zoom.value ?? { from: 0, to: Infinity }))
  // While zoomed in on a printer, the stretch in view keeps up with its newest reading
  const follow = ref(true)
  const hidden = ref<TraceName[]>([])
  const signed = ref(false)
  // Of a gate with both a sync-feedback buffer and an encoder, the one whose graph is wanted. It is kept from
  // gate to gate, and is the buffer's again for a file or for telemetry newly begun
  const wanted = ref<FlowView>('buffer')
  // Counts the files loaded, for the panel to open itself for one
  const loaded = ref(0)
  const source = ref<FlowSource>('status')
  // The gates the telemetry has updates of, the one chosen to be drawn (none: the one loaded), and the one drawn
  const gates = shallowRef<number[]>([]),
    chosen = ref<number | null>(null),
    loadedGate = ref<number | null>(null)
  const gate = computed(() =>
    showingLog.value ? (log.value!.header.gate ?? null) : (chosen.value ?? loadedGate.value),
  )
  // Where a recording is being played, on the printer's clock, and the time on the graph that is pointed at
  const playing = ref<number | null>(null),
    pointed = ref<number | null>(null)

  function setRange(next: TimeRange | null) {
    const whole = !next || next.to - next.from >= duration(history.value) - 1e-6
    zoom.value = whole ? null : clampRange(history.value, next)
    follow.value = whole || range.value.to >= duration(history.value) - 1e-6
  }
  const zoomBy = (factor: number, about = (range.value.from + range.value.to) / 2) =>
    setRange(zoomRange(history.value, range.value, factor, about))
  const pan = (seconds: number) =>
    zoom.value && setRange({ from: range.value.from + seconds, to: range.value.to + seconds })

  // A file of the graph's own: it is looked at alone, and is gone once the graph is of the printer or a recording again
  async function load(chosenFile: File) {
    try {
      const text = await chosenFile.text()
      let parsed: FlowHistory
      let read: StreamFlow | null = null
      if (isFlowFile(text)) {
        read = parseFlowFile(text)
        parsed = read.history(read.gates()[0] ?? null, 'buffer')
      } else {
        parsed = parseFlowLog(text)
        // Happy Hare names the log for its gate
        const named = /sync_(\d+)\.jsonl?$/i.exec(chosenFile.name)
        if (named) parsed.header.gate = Number(named[1])
      }
      if (!parsed.t.length) {
        const name = chosenFile.name
        throw Error(
          isTelemetryFile(text) ? t('Panels.FlowGraph.IsRecording', { name }) : t('Panels.FlowGraph.NotALog', { name }),
        )
      }
      // What it holds is said first, and it is drawn only if that is accepted
      const gateRead = read?.gates()[0] ?? null,
        all = read ? read.views(gateRead).map((view) => read!.history(gateRead, view)) : [parsed]
      if (!(await usePage().confirmFile(gateSummary(chosenFile.name, parsed, !read, all)))) return
      file = read
      wanted.value = 'buffer'
      log.value = parsed
      logName.value = chosenFile.name
      zoom.value = null
      pointed.value = null
      loaded.value++
    } catch (failure) {
      // Nothing was loaded and the graph is as it was: the page says why, once
      usePage().fileError = (failure as Error).message
    }
  }
  function closeFile() {
    if (!log.value) return
    log.value = null
    file = null
    zoom.value = null
    pointed.value = null
    follow.value = true
  }

  let told = 0,
    version = -1,
    followed: Readings | null = null,
    drawn: number | null = null,
    following: number | null = null,
    late: ReturnType<typeof setTimeout> | null = null
  // The engine's readings, taken up no more often than the graph need be drawn, unless at once. `stamp` is where a
  // recording is being played, and `selected` the gate that is selected there, or on the printer: that is the gate
  // drawn. Where it is not said, or the readings have nothing of it, the gate is the one the readings are nearest to
  function followPrinter(
    readings: Readings,
    now: number,
    from: FlowSource = 'status',
    atOnce = false,
    stamp: number | null = null,
    selected: number | null = null,
  ) {
    // A recording newly loaded takes the place of a file
    if (atOnce) closeFile()
    const other = readings !== followed
    playing.value = stamp
    following = selected
    const nearest = stamp !== null ? (readings.gateFrom?.(stamp) ?? null) : (readings.current ?? null),
      there = selected !== null && readings.gates?.().includes(selected) ? selected : nearest,
      shown = chosen.value ?? there,
      moved = shown !== drawn
    if (!other && !moved && readings.version === version) return void (loadedGate.value = there)
    if (!other && !moved && !atOnce && now - told < LIVE_INTERVAL) {
      // What arrives inside the interval is drawn at its end, though nothing more may arrive: a print that has
      // paused sends no more
      late ??= setTimeout(
        () => {
          late = null
          followPrinter(readings, told + LIVE_INTERVAL, from, false, playing.value, following)
        },
        LIVE_INTERVAL - (now - told),
      )
      return
    }
    if (late) clearTimeout(late)
    late = null
    told = now
    if (other) wanted.value = 'buffer'
    followed = readings
    version = readings.version
    source.value = from
    loadedGate.value = there
    drawn = shown
    gates.value = readings.gates?.() ?? []
    // A gate chosen that the readings no longer have is let go
    if (chosen.value !== null && !gates.value.includes(chosen.value)) chosen.value = null
    const ended = duration(live.value)
    live.value = readings.history(chosen.value ?? there, wanted.value)
    if (showingLog.value) return
    if (other || moved) {
      zoom.value = null
      pointed.value = null
    }
    if (!zoom.value) return
    const span = zoom.value.to - zoom.value.from
    // The same stretch of time, moved along to the newest reading, or left where it was put
    if (follow.value) zoom.value = { from: duration(live.value) - span, to: duration(live.value) }
    else if (duration(live.value) < ended) zoom.value = null
  }
  // What is followed, drawn again now for a choice just made: that does not wait for the interval to pass
  function redraw() {
    if (!followed) return
    const now = told
    told = -Infinity
    followPrinter(followed, now, source.value, false, playing.value, following)
  }
  // The gate to draw: one of those the telemetry has, or none for the one that is loaded
  function choose(next: number | null) {
    chosen.value = next
    redraw()
  }

  // The other of a gate's two graphs: the same gate and the same stretch of time
  function setView(next: FlowView) {
    if (next === wanted.value) return
    wanted.value = next
    pointed.value = null
    if (log.value && file) log.value = file.history(file.gates()[0] ?? null, next)
    else if (followed) {
      const kept = zoom.value
      version = -1
      redraw()
      zoom.value = kept
    }
  }

  const toggle = (name: TraceName) => {
    hidden.value = hidden.value.includes(name)
      ? hidden.value.filter((other) => other !== name)
      : [...hidden.value, name]
  }
  // One gate's updates are saved as the records they came as. What is drawn of status has only a log's shape
  const streamed = computed(() => (showingLog.value ? file !== null : source.value === 'stream'))
  const saved = () =>
    showingLog.value
      ? (file?.fileText(gate.value) ?? flowLogText(history.value))
      : source.value === 'stream'
        ? (followed?.fileText?.(gate.value) ?? '')
        : flowLogText(history.value)
  const savedName = computed(() =>
    showingLog.value
      ? logName.value
      : streamed.value && gate.value !== null
        ? `mmu-sync-gate${gate.value}.jsonl`
        : 'happy-hare-flowguard.jsonl',
  )

  // The sample the dial of a recording shows: the one pointed at, or failing that the last of the run being played
  const dialIndex = computed(() => {
    const drawnHistory = history.value
    if (!drawnHistory.dial) return null
    if (pointed.value !== null) return flowReadout(drawnHistory, pointed.value, false)?.index ?? null
    const at = cursorIndex(drawnHistory, playing.value),
      runs = drawnHistory.runs ?? []
    if (at === null || showingLog.value) return drawnHistory.t.length - 1
    const next = runs.find((run) => run.index > at)
    return (next ? next.index : drawnHistory.t.length) - 1
  })

  return {
    history,
    showingLog,
    logName,
    source,
    streamed,
    gates,
    gate,
    chosen,
    view: computed<FlowView>(() => history.value.view ?? 'buffer'),
    views: computed<FlowView[]>(() => history.value.views ?? []),
    setView,
    cursor: computed(() => (showingLog.value || gate.value !== loadedGate.value ? null : playing.value)),
    pointed,
    dialIndex,
    range,
    zoomed: computed(() => zoom.value !== null),
    follow,
    hidden,
    signed,
    opened: loaded,
    setRange,
    zoomBy,
    pan,
    load,
    closeFile,
    choose,
    followPrinter,
    toggle,
    saved,
    savedName,
  }
})
