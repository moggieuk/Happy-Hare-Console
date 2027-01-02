/*
 * Happy Hare Console
 * Playback steps
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Telemetry records made into the steps that are played: their order, which are shown, and the marks on
 *       the timeline
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { gateTransition, withGate } from './filament-motion.ts'
import { t } from './i18n.ts'
import type { ReplayEvent, SceneState } from './types.ts'

// An eject may report its gate empty only once its move is over: the update that follows the move at once. So may
// a preload that picked nothing up, whose gate of unknown contents is then found empty
function ejectedAfter(
  moved: { gate: number; time: number } | null,
  before: SceneState | undefined,
  record: ReplayEvent,
) {
  if (moved === null || record.time - moved.time >= 0.5) return false
  const change = gateTransition(before, record.state)
  return (
    (change?.kind === 'ejected' && change.gate === moved.gate) ||
    (before?.gate_status?.[moved.gate] === -1 && record.state.gate_status?.[moved.gate] === 0)
  )
}
// A gate found empty that the same update has holding filament again was not emptied: a sensor still detects some
const refilled = (records: ReplayEvent[], emptied: ReplayEvent, gate: number) =>
  records.some(
    (later) => later.seq > emptied.seq && later.time === emptied.time && (later.state.gate_status?.[gate] ?? 0) !== 0,
  )
const emptiedStep = (
  record: Pick<ReplayEvent, 'seq' | 'time' | 'telemetry'>,
  gate: number,
  before: SceneState | undefined,
  state: SceneState,
): ReplayEvent => ({
  seq: record.seq,
  time: record.time,
  kind: 'gate_emptied',
  label: t('Trace.Steps.GateEmptied', { gate }),
  gate_transition: { gate, kind: 'ejected' },
  before,
  state,
  telemetry: record.telemetry,
})

// A move that jogs a gate's filament to bring its spool's tag to the NFC reader: {gate, reverse}, else null
export function nfcScan(event: ReplayEvent | null | undefined) {
  if (event?.kind !== 'movement' || !(/\bNFC\b/.test(event.label || '') || /nfc/i.test(event.endstop || '')))
    return null
  return { gate: event.state.gate, reverse: (event.requested ?? event.distance ?? 0) < 0 }
}

// The spool turns through a whole scan: its NFC moves (when the tag also pulses), and the moves that follow at once
// to park the filament again. {gate, reverse, pulse} for a move of `events` that belongs to a scan, else null.
export function scanMove(events: ReplayEvent[], event: ReplayEvent | null | undefined) {
  if (event?.kind !== 'movement') return null
  const gate = event.state.gate,
    reverse = (event.requested ?? event.distance ?? 0) < 0
  if (nfcScan(event)) return { gate, reverse, pulse: true }
  let later = event
  for (let i = events.indexOf(event) - 1; i >= 0; i--) {
    const earlier = events[i]
    if (earlier.kind !== 'movement') continue
    if (earlier.state.gate !== gate || later.time - earlier.time - (earlier.duration || 0) >= 1) return null
    if (nfcScan(earlier)) return { gate, reverse, pulse: false }
    later = earlier
  }
  return null
}

export function timelineMarkers(events: ReplayEvent[]) {
  const markers = events.flatMap((event, index) => (event.kind === 'toolchange' ? [{ event, index }] : []))
  return markers.map(({ event, index }, i) => {
    const record = event.telemetry || {},
      command = String(record.command || event.label || '').toUpperCase()
    const requested = String(record.label || event.label || '').match(/\bTOOL\s*=\s*["']?(\d+)/i)
    let tool: number | undefined = requested ? Number(requested[1]) : (record.tool ?? event.state?.tool)
    // Only the command's end, or a tool other than the one it began on, says which tool a gate was changed for
    if (command.startsWith('MMU_CHANGE_TOOL') && !requested) {
      const latest = events[(markers[i + 1]?.index ?? events.length) - 1]?.state?.tool
      tool = event.tool ?? (latest !== record.tool && Number(latest) >= 0 ? latest : undefined)
    }
    const label = command.startsWith('MMU_UNLOAD')
      ? t('Trace.Marks.Unload')
      : tool !== undefined && Number.isInteger(tool) && tool >= 0
        ? `T${tool}`
        : t('Trace.Marks.UnknownTool')
    return { index, label: markers.length < 30 ? label : '' }
  })
}

// The timeline's marks: each toolchange, named for its tool, and where a print starts and ends
export function timelineMarks(events: ReplayEvent[]): { index: number; label: string; kind?: string }[] {
  const prints = events.flatMap((event, index) => (event.print ? [{ index, label: '', kind: 'print' }] : []))
  return [...timelineMarkers(events), ...prints].sort((a, b) => a.index - b.index)
}

export function toolchangeIndex(events: ReplayEvent[], index: number, direction: number) {
  for (let i = index + direction; i >= 0 && i < events.length; i += direction)
    if (events[i].kind === 'toolchange') return i
  return -1
}

export function annotatedStep(events: ReplayEvent[], event: ReplayEvent, navigating: boolean) {
  if (navigating) return event
  // What is played for a while: a move, a selection, or a step called out over the scene
  const animated = (item: ReplayEvent) =>
    ['movement', 'gate_changed', 'gate_emptied', 'toolchange', 'selector_move'].includes(item.kind) ||
    Boolean(item.callout)
  return animated(event) ? event : events.findLast((item) => item.seq <= event.seq && animated(item)) || event
}

export const isInternalUpdate = (record: Pick<ReplayEvent, 'internal'>) => Boolean(record.internal)

// Resolve a move before exposing its start, so live playback cannot pass an unfinished pair.
// The result supplies travel once; callbacks retain their original sequence and activity state.
export function orderedSteps(records: ReplayEvent[]) {
  const started = (e: ReplayEvent) => e.telemetry?.start?.sequence
  const outcomes = new Map(
    records.filter((e) => e.kind === 'movement' && e.telemetry?.outcome).map((e) => [started(e), e]),
  )
  // Selector moves are anchored the same way. Pairs inside a filament move stay internal bookkeeping.
  const selectors = records.filter((e) => e.kind === 'selector_move' && e.telemetry?.start)
  const selectorSteps = new Map(selectors.filter((e) => !e.internal).map((e) => [started(e), e]))
  const selectorSeen = new Set(selectors.map(started))
  const anchored = new Set<number | undefined>()
  const placed = new Set<ReplayEvent>()
  const steps: ReplayEvent[] = []
  let motion: ReplayEvent | null | undefined = null,
    held: { gate: number; state: SceneState } | null = null,
    moved: { gate: number; time: number } | null = null // `held`: the move's end state with a gate's contents as they were, until its emptying is met
  // The state the last step so far leaves: there is one once a move has begun
  const last = () => steps[steps.length - 1].state
  for (const record of records) {
    if (!motion && record.kind === 'selector' && record.telemetry?.event === 'selector_movement_start') {
      const step = selectorSteps.get(record.seq)
      if (step) {
        anchored.add(record.seq)
        steps.push({ ...step, seq: record.seq, time: record.time })
      } else if (!selectorSeen.has(record.seq))
        break // Unfinished: hold it back until its outcome arrives
      else steps.push(record)
    } else if (record.kind === 'selector_move' && anchored.has(started(record))) {
      steps.push({
        seq: record.seq,
        time: record.time,
        kind: 'selector_completed',
        internal: true,
        during_move: true,
        label: t('Trace.Steps.SelectorCompleted'),
        state: record.state,
        telemetry: record.telemetry?.outcome,
      })
    } else if (record.kind === 'pending_move') {
      motion = outcomes.get(record.seq)
      if (!motion) break
      placed.add(motion)
      // A gate emptied during the move keeps its filament to the end of it: the emptying plays as its own step.
      // One preloaded during it has its filament from the start, so the move shows it come in as the spool appears.
      const change = gateTransition(motion.before, motion.state)
      held =
        change?.kind === 'ejected'
          ? { gate: change.gate, state: withGate(motion.state, motion.before ?? motion.state, change.gate) }
          : null
      steps.push({
        ...motion,
        seq: record.seq,
        time: record.time,
        ...(change?.kind === 'preloaded'
          ? { before: withGate(motion.before ?? motion.state, motion.state, change.gate), gate_preloading: change.gate }
          : {}),
        state: { ...(held?.state || motion.state), espoolers: (motion.before ?? motion.state).espoolers },
      })
    } else if (record !== motion && placed.has(record)) {
      // A move that ended when another began inside it: its late outcome changes nothing
      steps.push({
        seq: record.seq,
        time: record.time,
        kind: 'move_completed',
        internal: true,
        during_move: true,
        label: t('Trace.Steps.MoveCompleted'),
        state: last(),
        telemetry: record.telemetry?.outcome,
      })
    } else if (motion && record.seq === motion.seq) {
      const completed = {
        seq: record.seq,
        time: record.time,
        kind: 'move_completed',
        internal: true,
        during_move: true,
        label: motion.homing
          ? motion.homed
            ? t('Trace.Steps.HomingCompleted')
            : t('Trace.Steps.HomingNotTriggered')
          : t('Trace.Steps.MoveCompleted'),
        state: motion.state,
        telemetry: motion.telemetry?.outcome,
      }
      steps.push(
        held
          ? emptiedStep(completed, held.gate, { ...held.state, espoolers: last().espoolers }, motion.state)
          : completed,
      )
      moved = { gate: motion.state.gate, time: record.time }
      motion = held = null
    } else if (motion && held && record.kind === 'state' && record.state.gate_status?.[held.gate] === 0) {
      steps.push(
        emptiedStep(
          record,
          held.gate,
          { ...held.state, espoolers: last().espoolers },
          { ...motion.state, espoolers: record.state.espoolers },
        ),
      )
      held = null
    } else if (motion) {
      steps.push({
        ...record,
        internal: record.kind === 'espooler' ? false : record.internal,
        state: { ...(held?.state || motion.state), espoolers: record.state.espoolers },
        before: undefined,
      })
    } else if (
      moved &&
      record.kind === 'state' &&
      ejectedAfter(moved, steps.at(-1)?.state, record) &&
      !refilled(records, record, moved.gate)
    ) {
      steps.push(emptiedStep(record, moved.gate, steps.at(-1)?.state, record.state))
    } else steps.push(record) // With no move behind it the gate map was edited: it just switches
  }
  return steps
}

// Fold idle bookkeeping into the preceding step; in-move updates belong to its outcome.
export function visibleSteps(records: ReplayEvent[]) {
  const steps: ReplayEvent[] = []
  for (const record of orderedSteps(records)) {
    const internal = isInternalUpdate(record)
    if (internal) {
      const previous = steps.at(-1)
      // Gate deltas belong to the following selection animation, not the prior step.
      if (previous && !record.during_move && record.state.gate === previous.state.gate) {
        previous.settled_state = record.state
        previous.settled_time = record.time
      }
    } else {
      steps.push({ ...record })
    }
  }
  return steps
}
