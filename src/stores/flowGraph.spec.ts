/*
 * Happy Hare Console
 * Tests: flowGraph
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for flowGraph.ts
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { StreamFlow } from '../core/flow-stream.ts'
import { useFlowGraph } from './flowGraph'
import { usePage } from './page'

beforeEach(() => {
  setActivePinia(createPinia())
  vi.useFakeTimers()
})
afterEach(() => vi.useRealTimers())

const tick = (timestamp: number) => ({
  event: 'sync_feedback',
  unit: 'unit0',
  gate: 1,
  timestamp,
  v: [2, 0, 0, 20, 20, 20, 20, 0, 1, 0, 0, 0, 40, 1, 100, 0],
})

test('updates that arrive just after the graph was drawn are drawn though nothing follows them', () => {
  const flow = new StreamFlow(),
    graph = useFlowGraph()
  flow.accept(tick(100))
  graph.followPrinter(flow, 1000, 'stream')
  expect(graph.history.t.length).toBe(1)
  // The last of a history's batches, or the update that paused the print: the printer then goes quiet
  flow.accept(tick(101))
  flow.accept(tick(102))
  graph.followPrinter(flow, 1100, 'stream')
  expect(graph.history.t.length).toBe(1)
  vi.advanceTimersByTime(500)
  expect(graph.history.t.length).toBe(3)
})

test("a gate's other graph is drawn at once when it is chosen, however lately the graph was drawn", () => {
  const flow = new StreamFlow(),
    graph = useFlowGraph()
  const columns = ['d_mm', 'sensor', 'active', 'enc_headroom', 'enc_detection_length', 'enc_active']
  const reset = {
    event: 'sync_feedback_reset',
    unit: 'unit0',
    gate: 1,
    tool: 1,
    timestamp: 99,
    hard: true,
    columns,
    encoder: { name: 'encoder', desired_headroom: 6, detection_mode: 2 },
  }
  flow.accept(reset)
  for (const timestamp of [100, 101]) {
    const update = { event: 'sync_feedback', unit: 'unit0', gate: 1, timestamp, v: [2, 0, 1, 6, 12, 1] }
    flow.accept(update)
  }
  // A page that has been open a while: the graph was last drawn long after it opened
  graph.followPrinter(flow, 60_000, 'stream')
  expect(graph.views).toEqual(['buffer', 'encoder'])
  expect(graph.view).toBe('buffer')
  graph.setView('encoder')
  expect(graph.view).toBe('encoder')
  graph.setView('buffer')
  expect(graph.view).toBe('buffer')
  // The encoder's graph is kept from gate to gate, and telemetry newly begun starts on the buffer's again
  graph.setView('encoder')
  const other = { ...reset, gate: 2, timestamp: 110 }
  flow.accept(other)
  const moved = { event: 'sync_feedback', unit: 'unit0', gate: 2, timestamp: 111, v: [2, 0, 1, 6, 12, 1] }
  flow.accept(moved)
  graph.followPrinter(flow, 120_000, 'stream')
  expect([graph.gate, graph.view]).toEqual([2, 'encoder'])
  const begun = new StreamFlow()
  begun.accept(reset)
  const first = { event: 'sync_feedback', unit: 'unit0', gate: 1, timestamp: 100, v: [2, 0, 1, 6, 12, 1] }
  begun.accept(first)
  graph.followPrinter(begun, 180_000, 'stream')
  expect(graph.view).toBe('buffer')
})

test('the graph is of the gate that is selected, not of the gate whose updates come next', () => {
  const graph = useFlowGraph(),
    flow = new StreamFlow()
  for (const [gate, timestamp] of [
    [0, 100],
    [0, 101],
    [1, 200],
    [1, 201],
  ]) {
    const update = { ...tick(timestamp), gate }
    flow.accept(update)
  }
  // Gate 0 has had its last update and is being unloaded: it is still the one selected
  graph.followPrinter(flow, 60_000, 'stream', false, 150, 0)
  expect(graph.gate).toBe(0)
  graph.followPrinter(flow, 120_000, 'stream', false, 160, 1)
  expect(graph.gate).toBe(1)
  // A gate the readings have nothing of: the one whose updates come next
  graph.followPrinter(flow, 180_000, 'stream', false, 150, 3)
  expect(graph.gate).toBe(1)
  // A printer that is followed: the gate it has selected, not the one last heard of
  graph.followPrinter(flow, 240_000, 'stream', false, null, 0)
  expect(graph.gate).toBe(0)
})

test('a file with nothing for the graph is not loaded, and the page says what it is', async () => {
  const graph = useFlowGraph(),
    page = usePage()
  const file = (name: string, text: string) => Object.assign(new Blob([text]), { name }) as File
  await graph.load(file('mmu-telemetry.jsonl', '{"schema":"happy_hare.motion","version":1,"event":"session"}\n'))
  expect(page.fileError).toContain('mmu-telemetry.jsonl looks like a full telemetry log')
  expect(graph.showingLog).toBe(false)
  await graph.load(file('notes.txt', 'not a log\n'))
  expect(page.fileError).toBe('notes.txt does not contain FlowGuard telemetry for a single gate.')
})
