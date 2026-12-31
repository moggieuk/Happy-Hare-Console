/*
 * Happy Hare Console
 * FlowGuard panel tests
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Check what the FlowGuard panel does when it is folded away
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */
import { expect, test, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import FlowGraphPanel from './FlowGraphPanel.vue'
import { StreamFlow } from '../core/flow-stream.ts'
import { useFlowGraph } from '../stores/flowGraph.ts'
import { publishFrame, type Frame } from '../composables/useFrame.ts'

test('folded away, the panel follows the loaded gate again and still says which it draws', async () => {
  const pinia = createPinia()
  const wrapper = mount(FlowGraphPanel, { attachTo: document.body, global: { plugins: [pinia] } })
  const graph = useFlowGraph(pinia),
    flow = new StreamFlow()
  for (const gate of [0, 1]) {
    const reset = {
      event: 'sync_feedback_reset',
      unit: 'unit0',
      gate,
      tool: gate,
      timestamp: 100 + gate * 10,
      hard: true,
      columns: [],
    }
    const update = { event: 'sync_feedback', unit: 'unit0', gate, timestamp: 101 + gate * 10, v: [] }
    flow.accept(reset)
    flow.accept(update)
  }
  graph.followPrinter(flow, 60_000, 'stream')
  await wrapper.get('.collapse-toggle').trigger('click')
  expect(wrapper.classes()).not.toContain('collapsed')
  graph.choose(0)
  expect(graph.gate).toBe(0)
  await wrapper.get('.collapse-toggle').trigger('click')
  expect(wrapper.classes()).toContain('collapsed')
  expect(graph.chosen).toBe(null)
  expect(graph.gate).toBe(1)
  expect(wrapper.get('.flow-summary').text()).toContain('Gate 1')
  wrapper.unmount()
})

test('what tripped FlowGuard is said only while the trip is pointed at, under the legend', async () => {
  // The graph watches its own size, which the test's page has no means of
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  const pinia = createPinia()
  const wrapper = mount(FlowGraphPanel, { attachTo: document.body, global: { plugins: [pinia] } })
  const graph = useFlowGraph(pinia),
    flow = new StreamFlow()
  const reset = {
    event: 'sync_feedback_reset',
    unit: 'unit0',
    gate: 0,
    tool: 0,
    timestamp: 100,
    hard: true,
    columns: [],
  }
  flow.accept(reset)
  for (const [timestamp, marks] of [
    [101, {}],
    [150, { trigger: 'clog', reason: 'stuck' }],
    [200, {}],
  ] as const) {
    const update = { event: 'sync_feedback', unit: 'unit0', gate: 0, timestamp, v: [], ...marks }
    flow.accept(update)
  }
  graph.followPrinter(flow, 60_000, 'stream')
  await wrapper.get('.collapse-toggle').trigger('click')
  expect(graph.history.trips.length).toBe(1)
  expect(wrapper.find('.flow-banner').exists()).toBe(false)
  const plot = wrapper.getComponent({ name: 'FlowGraph' })
  const tripped = graph.history.t[graph.history.trips[0].index]
  // A pixel is a second here: 12 of them is near enough, and 20 is not
  plot.vm.$emit('hover', tripped + 10, 1)
  await wrapper.vm.$nextTick()
  expect(wrapper.get('.flow-banner').text()).toMatch(/^CLOG\s+stuck$/)
  expect(wrapper.get('.flow-legend').element.compareDocumentPosition(wrapper.get('.flow-banner').element)).toBe(
    Node.DOCUMENT_POSITION_FOLLOWING,
  )
  plot.vm.$emit('hover', tripped + 20, 1)
  await wrapper.vm.$nextTick()
  expect(wrapper.find('.flow-banner').exists()).toBe(false)
  wrapper.unmount()
  vi.unstubAllGlobals()
})

test('a trip the printer says is said of its own status and its own gate, whatever step is played or gate chosen', async () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  const pinia = createPinia()
  const wrapper = mount(FlowGraphPanel, { attachTo: document.body, global: { plugins: [pinia] } })
  const graph = useFlowGraph(pinia),
    flow = new StreamFlow()
  for (const gate of [0, 1]) {
    const reset = {
      event: 'sync_feedback_reset',
      unit: `unit${gate}`,
      gate,
      tool: gate,
      timestamp: 100 + gate * 10,
      hard: true,
      columns: [],
    }
    const update = { event: 'sync_feedback', unit: `unit${gate}`, gate, timestamp: 101 + gate * 10, v: [] }
    flow.accept(reset)
    flow.accept(update)
    const next = { ...update, timestamp: update.timestamp + 1 }
    flow.accept(next)
  }
  graph.followPrinter(flow, 60_000, 'stream')
  // Open, whichever way an earlier test left it
  if (wrapper.classes().includes('collapsed')) await wrapper.get('.collapse-toggle').trigger('click')
  // The step of telemetry being played has nothing of FlowGuard's status: the printer's latest has, as the dials do
  const reason = 'Encoder saw no movement (triggering parameter: flowguard_encoder_max_motion)'
  const frame = {
    state: {
      unit_layouts: [
        { name: 'unit0', gates: [0] },
        { name: 'unit1', gates: [1] },
      ],
    },
    metered: { flow: { flowguard: { trigger: 'clog', reason, source: 'encoder' } }, unit: 'unit0' },
  }
  publishFrame(frame as unknown as Frame)
  await wrapper.vm.$nextTick()
  expect(wrapper.get('.flow-banner').text()).toContain('CLOG')
  expect(wrapper.get('.flow-parameter').attributes('data-unit')).toBe('0')
  // Another unit's gate is looked at: the trip is still unit 0's, and so is the parameter its link is to
  graph.choose(1)
  await wrapper.vm.$nextTick()
  expect(graph.gate).toBe(1)
  expect(wrapper.get('.flow-banner').text()).toContain('CLOG')
  expect(wrapper.get('.flow-parameter').attributes('data-unit')).toBe('0')
  wrapper.unmount()
  publishFrame(null as unknown as Frame)
  vi.unstubAllGlobals()
})
