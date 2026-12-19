/*
 * Happy Hare Console
 * Status replay
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Replay of the status updates a subscription has delivered: the steps the Status capture panel lists, and
 *       those it has since let go, each kept with the scene it produced
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// Nothing is recorded by the printer; this is only what this page has seen.
import { liveDuration, liveFrame, gateChanged, liveTransition, purgeDuration, homedSensor } from './live-state.ts'
import { cuts, PRESSED_MS } from './live-action.ts'
import { clamp } from './util.ts'
import { t } from './i18n.ts'
import type { LiveScene } from './types.ts'

// One update kept: the state it left, and when
interface ReplayEntry {
  seq: number
  time: number
  state: LiveScene
}
interface Marker {
  index: number
  label: string
}
// A step being played from one update to the next, or back
interface Step {
  from: number
  to: number
  start: number
  once: boolean
  duration: number
  hold: number
  rested: boolean
  held?: boolean
}

// A toolchange as status shows it: Happy Hare counts one, or the selected tool changes. Selecting another tool with
// nothing loaded only moves the selector
const toolchanged = (before: LiveScene | undefined, after: LiveScene) =>
  !!before &&
  ((after.num_toolchanges ?? NaN) > (before.num_toolchanges ?? NaN) ||
    (after.tool !== before.tool && before.tool >= 0 && after.tool >= 0 && after.filament_pos !== 0))
const busy = (state: LiveScene) => Boolean(state.action) && state.action !== 'Idle'
const toolLabel = (state: LiveScene) => (state.tool >= 0 ? `T${state.tool}` : t('Trace.Marks.UnknownTool'))
// What an operation did, labelled as the telemetry timeline labels its commands: the tool a load or a
// toolchange ended on, or U for an unload. One that left the filament where it was is not marked.
function operationLabel(before: LiveScene, after: LiveScene) {
  const from = before.filament_pos,
    to = after.filament_pos
  if (toolchanged(before, after)) return toolLabel(after)
  if (!(from >= 0) || !(to >= 0)) return null
  return to < from ? t('Trace.Marks.Unload') : to > from ? toolLabel(after) : null
}
// Status has no commands, so an operation is the run of updates in which Happy Hare is not idle, marked where
// it starts. One still under way is labelled by the tool Happy Hare says it is changing to, else by how far it has
// got. A toolchange reported with no such run is marked too.
function operationMarkers(entries: ReplayEntry[]) {
  const markers: Marker[] = []
  for (let i = 1; i < entries.length; i++) {
    const before = entries[i - 1].state,
      state = entries[i].state
    if (busy(before)) continue
    if (!busy(state)) {
      if (toolchanged(before, state)) markers.push({ index: i, label: toolLabel(state) })
      continue
    }
    let end = i
    while (end + 1 < entries.length && busy(entries[end + 1].state)) end++
    const latest = (entries[end + 1] || entries[end]).state
    const label =
      !entries[end + 1] && (latest.next_tool ?? NaN) >= 0 ? `T${latest.next_tool}` : operationLabel(before, latest)
    if (label) markers.push({ index: i, label })
    i = end
  }
  return markers.map((marker) => (markers.length < 30 ? marker : { ...marker, label: '' }))
}

export class StatusReplay {
  limit: number
  entries: ReplayEntry[] = []
  sequence = 0
  following = true
  cursor = 0
  playing: Step | null = null
  homed: ReturnType<typeof homedSensor> = null
  marked?: { key: string; markers: Marker[] }
  constructor(limit = 5000) {
    this.limit = limit
  }
  get count() {
    return this.entries.length
  }
  get index() {
    return this.following ? Math.max(0, this.count - 1) : this.playing ? this.playing.from : this.cursor
  }
  // The update whose state is shown, or is being played: applied going forward, undone going back
  get applying() {
    return this.playing && !this.following ? Math.max(this.playing.from, this.playing.to) : this.index
  }
  // A step is being played: playing it again would only start it over
  get stepping() {
    return Boolean(this.playing) && !this.following
  }
  record(state: LiveScene, time: number) {
    const entry: ReplayEntry = { seq: ++this.sequence, time, state }
    this.entries.push(entry)
    this.resize(this.limit)
    return entry
  }
  resize(limit: number) {
    this.limit = limit
    const first = this.entries.at(-limit)
    if (first && this.count > limit) this.trim(first.seq)
  }
  trim(oldest: number) {
    const dropped = this.entries.findIndex((entry) => entry.seq >= oldest)
    if (dropped <= 0) return
    this.entries.splice(0, dropped)
    this.cursor = Math.max(0, this.cursor - dropped)
    if (this.playing)
      this.playing = {
        ...this.playing,
        from: Math.max(0, this.playing.from - dropped),
        to: Math.max(0, this.playing.to - dropped),
      }
  }
  toolchange(direction: number) {
    const at = this.index,
      marks = this.markers().map((marker) => marker.index)
    return (direction > 0 ? marks.find((index) => index > at) : marks.findLast((index) => index < at)) ?? -1
  }
  // Worked out again only when the updates kept have changed: the controls ask on every frame
  markers() {
    const key = `${this.sequence}:${this.entries[0]?.seq}`
    if (this.marked?.key !== key) this.marked = { key, markers: operationMarkers(this.entries) }
    return this.marked.markers
  }
  seek(index: number) {
    if (!this.count) return
    const at = clamp(index, 0, this.count - 1)
    if (at === this.count - 1) return this.follow() // The end is the printer as it is now
    this.following = false
    this.playing = null
    this.cursor = at
  }
  follow() {
    this.following = true
    this.playing = null
  }
  // One step from the cursor, forwards or back; `once` stops after it, otherwise forward play carries on (`through`)
  play(now: number, { reverse = false, once = false, through = false } = {}) {
    const from = this.index,
      to = from + (reverse ? -1 : 1)
    if (to < 0) return
    if (to >= this.count) return this.follow() // Caught up: back to the printer
    const rested = !through && !reverse && this.cutAt(from)
    this.following = false
    this.cursor = from
    const [before, after] = [this.entries[Math.min(from, to)], this.entries[Math.max(from, to)]]
    this.playing = {
      from,
      to,
      start: now,
      once: once || reverse,
      duration: stepDuration(before, after),
      hold: stepHold(before, after),
      rested,
    }
  }
  // Only a pause holds the replay on the latest update
  pause() {
    if (this.playing) {
      this.playing.once = this.playing.held = true
      return
    }
    this.cursor = this.index
    this.following = false
  }
  // Whether the filament had already been moved by the action an update reports, in the updates before it
  moved(index: number) {
    const action = this.entries[index].state.action,
      reported = (i: number) => this.entries[i].state.filament_position_live
    for (let i = index; i > 0 && this.entries[i - 1].state.action === action; i--)
      if (reported(i) !== reported(i - 1)) return true
    return false
  }
  // Status has no update for a cut: it is made in the pause after the filament was fed to the blade. The update before
  // that pause is where the replay shows it when stopped there
  cutAt(index = this.cursor) {
    if (this.following || this.playing) return false
    const entry = this.entries[index],
      next = this.entries[index + 1]
    return (
      Boolean(entry && next) &&
      cuts(entry.state.action) &&
      next.state.action === entry.state.action &&
      stepHold(entry, next) > 0 &&
      this.moved(index)
    )
  }
  // The action reported by the update a step being played applies. Nothing is under way while paused, but a cut
  // stopped on
  get action() {
    const step = this.playing
    if (!step) return this.cutAt() ? this.entries[this.cursor].state.action : null
    return this.entries[Math.max(step.from, step.to)].state.action || null
  }
  // For the step being played: whether its action had already moved the filament in the updates before it, and
  // how long the filament has been at rest in it. Read from the updates, so a step played by itself knows as much
  // as one reached by playing through
  still(now: number) {
    const step = this.playing
    if (!step) return this.cutAt() ? { moved: true, ms: Infinity } : null
    const first = Math.min(step.from, step.to),
      moved =
        this.entries[first].state.action === this.entries[Math.max(step.from, step.to)].state.action &&
        this.moved(first)
    const elapsed = clamp(now - step.start, 0, step.duration),
      at = step.to < step.from ? step.duration - elapsed : elapsed,
      hold = step.hold || 0
    // A step on from a cut the replay was stopped on begins with the blade already down
    return { moved, ms: at < hold ? (step.rested ? Infinity : step.to < step.from ? hold - at : at) : 0 }
  }
  // The scene to draw at `now`, advancing the replay as steps finish
  frame(now: number): LiveScene | null {
    if (this.following || !this.count) return null
    const step = this.playing
    if (!step) return this.entries[this.cursor].state
    const fraction = Math.min(1, (now - step.start) / step.duration)
    // A step back is the step forward run backward, so what it did is undone as it was done
    if (fraction < 1) {
      const [before, after] = [Math.min(step.from, step.to), Math.max(step.from, step.to)].map(
        (i) => this.entries[i].state,
      )
      // Nothing was reported through a gap, so nothing moves in it: the movement is the end of the step
      const at = (step.to < step.from ? 1 - fraction : fraction) * step.duration,
        hold = step.hold || 0
      const frame = liveFrame(
        before,
        after,
        clamp((at - hold) / (step.duration - hold), 0, 1),
        step.rested || at >= Math.min(hold, PRESSED_MS),
      )
      // The update that ends a homing move is the filament reaching the sensor: it is homing until then
      return before.homing && !after.homing ? { ...frame, homing: before.homing } : frame
    }
    if (step.to > step.from) this.homed = homedSensor(this.entries[step.from].state, this.entries[step.to].state)
    this.cursor = step.to
    this.playing = null
    if (!step.once || (!step.held && step.to === this.count - 1)) this.play(now, { through: true })
    return this.entries[this.cursor].state
  }
}
// As long as the updates were apart, within what is watchable, and long enough for a purge to come out and fall
export const stepDuration = (a: ReplayEntry, b: ReplayEntry) =>
  gateChanged(a.state, b.state) || liveTransition(a.state, b.state)
    ? liveDuration(a.state, b.state)
    : Math.max(clamp((b.time - a.time) * 1000, 150, 1500), purgeDuration(a.state, b.state))
// Status is sent only when something changes, so updates further apart than it is polled had a pause between them:
// how much of the step is that pause, before what the later update reports is played
const GAP_MS = 600,
  MOVE_MS = 300
const stepHold = (a: ReplayEntry, b: ReplayEntry) => {
  const gap = (b.time - a.time) * 1000
  if (
    gap <= GAP_MS ||
    gateChanged(a.state, b.state) ||
    liveTransition(a.state, b.state) ||
    purgeDuration(a.state, b.state)
  )
    return 0
  return stepDuration(a, b) - MOVE_MS
}
