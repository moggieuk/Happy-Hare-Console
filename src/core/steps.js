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

import { gateTransition, withGate } from './filament-motion.js'

// An eject may report its gate empty only once its move is over: the update that follows the move at once
const ejectedAfter = (moved, before, record) =>
  Boolean(moved) &&
  record.time - moved.time < 0.5 &&
  gateTransition(before, record.state)?.kind === 'ejected' &&
  gateTransition(before, record.state).gate === moved.gate
const emptiedStep = (record, gate, before, state) => ({
  seq: record.seq,
  time: record.time,
  kind: 'gate_emptied',
  label: `Gate ${gate} emptied`,
  gate_transition: { gate, kind: 'ejected' },
  before,
  state,
  telemetry: record.telemetry,
})

// A move that jogs a gate's filament to bring its spool's tag to the NFC reader: {gate, reverse}, else null
export function nfcScan(event) {
  if (event?.kind !== 'movement' || !(/\bNFC\b/.test(event.label || '') || /nfc/i.test(event.endstop || '')))
    return null
  return { gate: event.state.gate, reverse: (event.requested ?? event.distance ?? 0) < 0 }
}

// The spool turns through a whole scan: its NFC moves (when the tag also pulses), and the moves that follow at once
// to park the filament again. {gate, reverse, pulse} for a move of `events` that belongs to a scan, else null.
export function scanMove(events, event) {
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

export function timelineMarkers(events) {
  const markers = events.flatMap((event, index) => (event.kind === 'toolchange' ? [{ event, index }] : []))
  return markers.map(({ event, index }, i) => {
    const record = event.telemetry || {},
      command = String(record.command || event.label || '').toUpperCase()
    const requested = String(record.label || event.label || '').match(/\bTOOL\s*=\s*["']?(\d+)/i)
    let tool = requested ? Number(requested[1]) : (record.tool ?? event.state?.tool)
    if (command.startsWith('MMU_CHANGE_TOOL') && !requested)
      tool = events[(markers[i + 1]?.index ?? events.length) - 1]?.state?.tool ?? tool
    const label = command.startsWith('MMU_UNLOAD') ? 'U' : Number.isInteger(tool) && tool >= 0 ? `T${tool}` : 'T?'
    return { index, label: markers.length < 30 ? label : '' }
  })
}

export function toolchangeIndex(events, index, direction) {
  for (let i = index + direction; i >= 0 && i < events.length; i += direction)
    if (events[i].kind === 'toolchange') return i
  return -1
}

export function annotatedStep(events, event, navigating) {
  if (navigating) return event
  const animated = (item) =>
    ['movement', 'gate_changed', 'gate_emptied', 'toolchange', 'selector_move'].includes(item.kind)
  return animated(event) ? event : events.findLast((item) => item.seq <= event.seq && animated(item)) || event
}

export function isInternalUpdate(record) {
  return Boolean(record.internal || (record.kind === 'state' && record.label === 'State changed' && !record.telemetry))
}

// Resolve a move before exposing its start, so live playback cannot pass an unfinished pair.
// The result supplies travel once; callbacks retain their original sequence and activity state.
export function orderedSteps(records) {
  const outcomes = new Map(
    records.filter((e) => e.kind === 'movement' && e.telemetry?.outcome).map((e) => [e.telemetry.start.sequence, e]),
  )
  // Selector moves are anchored the same way. Pairs inside a filament move stay internal bookkeeping.
  const selectors = records.filter((e) => e.kind === 'selector_move' && e.telemetry?.start)
  const selectorSteps = new Map(selectors.filter((e) => !e.internal).map((e) => [e.telemetry.start.sequence, e]))
  const selectorSeen = new Set(selectors.map((e) => e.telemetry.start.sequence))
  const anchored = new Set()
  const steps = []
  let motion = null,
    held = null,
    moved = null // `held`: the move's end state with a gate's contents as they were, until its emptying is met
  for (const record of records) {
    if (!motion && record.kind === 'selector' && record.telemetry?.event === 'selector_movement_start') {
      const step = selectorSteps.get(record.seq)
      if (step) {
        anchored.add(record.seq)
        steps.push({ ...step, seq: record.seq, time: record.time })
      } else if (!selectorSeen.has(record.seq))
        break // Unfinished: hold it back until its outcome arrives
      else steps.push(record)
    } else if (record.kind === 'selector_move' && anchored.has(record.telemetry.start.sequence)) {
      steps.push({
        seq: record.seq,
        time: record.time,
        kind: 'selector_completed',
        internal: true,
        during_move: true,
        label: 'Selector move completed',
        state: record.state,
        telemetry: record.telemetry.outcome,
      })
    } else if (record.kind === 'pending_move') {
      motion = outcomes.get(record.seq)
      if (!motion) break
      // A gate emptied during the move keeps its filament to the end of it: the emptying plays as its own step.
      // One preloaded during it has its filament from the start, so the move shows it come in as the spool appears.
      const change = gateTransition(motion.before, motion.state)
      held =
        change?.kind === 'ejected'
          ? { gate: change.gate, state: withGate(motion.state, motion.before, change.gate) }
          : null
      steps.push({
        ...motion,
        seq: record.seq,
        time: record.time,
        ...(change?.kind === 'preloaded'
          ? { before: withGate(motion.before, motion.state, change.gate), gate_preloading: change.gate }
          : {}),
        state: { ...(held?.state || motion.state), espoolers: motion.before.espoolers },
      })
    } else if (motion && record.seq === motion.seq) {
      const completed = {
        seq: record.seq,
        time: record.time,
        kind: 'move_completed',
        internal: true,
        during_move: true,
        label: motion.homing ? (motion.homed ? 'Homing completed' : 'Homing did not trigger') : 'Move completed',
        state: motion.state,
        telemetry: motion.telemetry.outcome,
      }
      steps.push(
        held
          ? emptiedStep(completed, held.gate, { ...held.state, espoolers: steps.at(-1).state.espoolers }, motion.state)
          : completed,
      )
      moved = { gate: motion.state.gate, time: record.time }
      motion = held = null
    } else if (motion && held && record.kind === 'state' && record.state.gate_status?.[held.gate] === 0) {
      steps.push(
        emptiedStep(
          record,
          held.gate,
          { ...held.state, espoolers: steps.at(-1).state.espoolers },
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
    } else if (record.kind === 'state' && ejectedAfter(moved, steps.at(-1)?.state, record)) {
      steps.push(emptiedStep(record, moved.gate, steps.at(-1).state, record.state))
    } else steps.push(record) // With no move behind it the gate map was edited: it just switches
  }
  return steps
}

// Fold idle bookkeeping into the preceding step; in-move updates belong to its outcome.
export function visibleSteps(records) {
  const steps = []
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
