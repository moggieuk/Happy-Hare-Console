/*
 * Happy Hare Console
 * Movement trace store
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The Movement trace as it is listed: a row for each step, the marks on its timeline and the step shown
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { defineStore } from 'pinia'
import { ref, shallowRef } from 'vue'
import { timelineMarkers, orderedSteps } from '../core/steps.ts'
import { traceRowKey, traceRowModel, tickMarks } from '../core/trace-rows.ts'
import type { Store } from '../core/store.ts'
import type { TelemetryRecord } from '../core/types.ts'

export interface Listed {
  changes?: [string, string[][]][]
  json?: string
}
export interface TraceRow {
  key: string
  seq: number
  internal: boolean
  lead: string
  kind: string
  type: string
  tooltip: string
  heading?: string
  details?: string
  toolhead?: string
  text?: string
  body?: Listed
  telemetry?: Listed
}
export interface Tick {
  left: string
  label: string
  above: boolean
}

export const useTrace = defineStore('trace', () => {
  const rows = shallowRef<TraceRow[]>([])
  const ticks = shallowRef<Tick[]>([])
  const selected = ref<number | undefined>()
  // Every record, the diagnostic ones included
  const showDetails = ref(false)
  let kept = new Map<number, TraceRow>()
  function follow(store: Pick<Store, 'events' | 'currentIndex'>) {
    selected.value = store.events[store.currentIndex]?.seq
  }
  // Most steps are unchanged from one batch to the next: their rows are kept, and only new or changed ones made
  function render(store: Store, compressed: boolean) {
    ticks.value = tickMarks(timelineMarkers(store.events), store.events.length - 1)
    const details = showDetails.value
    const records = new Map<number | undefined, TelemetryRecord>(
      details ? store.sourceRecords.map((record: TelemetryRecord) => [record.sequence, record]) : [],
    )
    const next = new Map<number, TraceRow>()
    for (const event of details ? orderedSteps(store.rawEvents) : store.events) {
      const key = traceRowKey(event, details, compressed),
        row = kept.get(event.seq)
      next.set(
        event.seq,
        row?.key === key ? row : { key, ...traceRowModel(event, { showDetails: details, records, compressed }) },
      )
    }
    kept = next
    rows.value = [...next.values()]
    follow(store)
  }
  return { rows, ticks, selected, showDetails, render, follow }
})
