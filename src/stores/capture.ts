/*
 * Happy Hare Console
 * Status capture store
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The Status capture as it is listed: the updates, the marks on its timeline and the update shown
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { defineStore } from 'pinia'
import { ref, shallowRef } from 'vue'
import { captureAdded, tickMarks } from '../core/trace-rows.ts'
import type { Tick } from './trace'

export interface CaptureRow {
  heading: string
  fields: string[][]
  note: string | null
}
export interface CaptureGroup {
  seq: number | null
  initial: boolean
  time: string
  rows: CaptureRow[]
}

export const useCapture = defineStore('capture', () => {
  const groups = shallowRef<CaptureGroup[]>([])
  const ticks = shallowRef<Tick[]>([])
  const last = ref(0),
    index = ref(0),
    count = ref(0)
  const selected = ref<number | undefined>()
  // Whether the update shown is brought into view: not when it is simply the latest
  const reveal = ref(false)
  function add(delta: unknown, eventtime: number, initial = false, seq: number | null = null) {
    groups.value = (captureAdded as (...args: unknown[]) => CaptureGroup[])(
      groups.value,
      delta,
      eventtime,
      initial,
      seq,
    )
  }
  function clear() {
    groups.value = []
  }
  function timeline(replay: any) {
    last.value = Math.max(0, replay.count - 1)
    ticks.value = tickMarks(replay.markers(), last.value)
    index.value = replay.index
    count.value = replay.count
  }
  function show(replay: any, seq: number | undefined, revealed: boolean) {
    index.value = replay.index
    selected.value = seq
    reveal.value = revealed
  }
  return { groups, ticks, last, index, count, selected, reveal, add, clear, timeline, show }
})
