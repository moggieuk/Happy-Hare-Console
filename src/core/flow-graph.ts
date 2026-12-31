/*
 * Happy Hare Console
 * FlowGuard graph
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Works a FlowGuard history out into a drawing of it between two times: the graph Happy Hare's
 *       `make plot_sync` draws, with the same lines, marks and scales. Nothing here touches the page
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { key, t } from './i18n.ts'
import type { MessageKey } from './i18n.ts'
import { tracesOf } from './flow-history.ts'
import type { FlowHistory, FlowTrip, Series, TraceName } from './flow-history.ts'
import { clamp, finite } from './util.ts'

// The scale a trace is drawn against: the rotation distance's on the left, the sensor's on the right, and beyond
// that the simulator's spring. An encoder's clog detection is in mm on the left and its flow in percent on the right
type Axis = 'left' | 'sensor' | 'spring' | 'percent'
interface TraceInfo {
  axis: Axis
  // Happy Hare's own name for it, or the message that names it
  text?: string
  label?: MessageKey
  // What it is, said when it is pointed at in the legend
  tip: MessageKey
  // One of the controller's workings, or something only Happy Hare's simulator knows: shown only when asked for
  debug?: boolean
}
export const TRACE_INFO: Record<TraceName, TraceInfo> = {
  rd: { axis: 'left', label: key('Panels.FlowGraph.TraceRd'), tip: key('Panels.FlowGraph.Tips.Rd') },
  rd_tuned: { axis: 'left', label: key('Panels.FlowGraph.TraceRdTuned'), tip: key('Panels.FlowGraph.Tips.RdTuned') },
  rd_true: {
    axis: 'left',
    label: key('Panels.FlowGraph.RdTrue'),
    tip: key('Panels.FlowGraph.Tips.RdTrue'),
    debug: true,
  },
  rd_ref: { axis: 'left', text: 'rd_ref', tip: key('Panels.FlowGraph.Tips.RdRef'), debug: true },
  rd_ref_smoothed: {
    axis: 'left',
    text: 'rd_ref_smoothed',
    tip: key('Panels.FlowGraph.Tips.RdRefSmoothed'),
    debug: true,
  },
  rd_target: { axis: 'left', text: 'rd_target', tip: key('Panels.FlowGraph.Tips.RdTarget'), debug: true },
  correction: { axis: 'left', label: key('Panels.FlowGraph.Correction'), tip: key('Panels.FlowGraph.Tips.Correction') },
  sensor: { axis: 'sensor', label: key('Panels.FlowGraph.TraceSensor'), tip: key('Panels.FlowGraph.Tips.Sensor') },
  sensor_ui: {
    axis: 'sensor',
    label: key('Panels.FlowGraph.TraceSensorUi'),
    tip: key('Panels.FlowGraph.Tips.SensorUi'),
  },
  x_est: { axis: 'sensor', text: 'x_est', tip: key('Panels.FlowGraph.Tips.XEst'), debug: true },
  c_est: { axis: 'sensor', text: 'c_est', tip: key('Panels.FlowGraph.Tips.CEst'), debug: true },
  headroom: { axis: 'sensor', label: key('Panels.FlowGraph.Headroom'), tip: key('Panels.FlowGraph.Tips.Headroom') },
  level: { axis: 'sensor', label: key('Panels.FlowGraph.Level'), tip: key('Panels.FlowGraph.Tips.Level') },
  spring: {
    axis: 'spring',
    label: key('Panels.FlowGraph.Spring'),
    tip: key('Panels.FlowGraph.Tips.Spring'),
    debug: true,
  },
  enc_headroom: {
    axis: 'left',
    label: key('Panels.FlowGraph.EncHeadroom'),
    tip: key('Panels.FlowGraph.Tips.EncHeadroom'),
  },
  enc_least: { axis: 'left', label: key('Panels.FlowGraph.EncLeast'), tip: key('Panels.FlowGraph.Tips.EncLeast') },
  enc_length: { axis: 'left', label: key('Panels.FlowGraph.EncLength'), tip: key('Panels.FlowGraph.Tips.EncLength') },
  enc_flow: { axis: 'percent', label: key('Panels.FlowGraph.EncFlow'), tip: key('Panels.FlowGraph.Tips.EncFlow') },
}
// How many decimal places a trace's value is read to
export const tracePlaces = (name: TraceName) =>
  name === 'enc_flow'
    ? 0
    : name.startsWith('enc_') || name === 'correction'
      ? 1
      : TRACE_INFO[name].axis === 'sensor'
        ? 3
        : 4

// What tripped FlowGuard, as Happy Hare worded it, with the parameter it names set apart so that it can be a link to
// that parameter
export interface ReasonPart {
  text: string
  parameter?: string
}
// Which of a machine's units holds a gate, as its place among them, or -1 where none does: the unit whose parameters
// a trip's link is to
export const gateUnit = (units: { gates: number[] }[] | null | undefined, gate: number | null | undefined) =>
  gate == null ? -1 : (units ?? []).findIndex((unit) => unit.gates.includes(gate))
// The trip nearest a time and within reach of it, the gate's other detector's among them (`other`): the one that
// is said under the graph while it is pointed at
export function tripNear(history: FlowHistory, time: number, reach: number): (FlowTrip & { other: boolean }) | null {
  const all = [
    ...history.trips.map((trip) => ({ ...trip, other: false })),
    ...(history.otherTrips ?? []).map((trip) => ({ ...trip, other: true })),
  ]
  const away = (trip: FlowTrip) => Math.abs((history.t[trip.index] ?? Infinity) - time)
  const nearest = all.reduce<(typeof all)[number] | null>(
    (best, trip) => (!best || away(trip) < away(best) ? trip : best),
    null,
  )
  return nearest && away(nearest) <= reach ? nearest : null
}
export function reasonParts(reason: string): ReasonPart[] {
  const named = /triggering parameter: (\w+)/.exec(reason)
  if (!named) return [{ text: reason }]
  const at = named.index + named[0].length - named[1].length
  return [
    { text: reason.slice(0, at) },
    { text: named[1], parameter: named[1] },
    { text: reason.slice(at + named[1].length) },
  ]
}

// What FlowGuard watches: drawn solid where it was watching, and fainter and dashed where it was not
export const WATCHED: TraceName[] = ['headroom', 'level', 'enc_headroom']
// The sensor's scale, as the plot has it: room above 1 for the legend
const SENSOR_MIN = -1.1,
  SENSOR_MAX = 1.3
// The scale of an encoder's flow, in percent, with the same room above
const PERCENT: [number, number] = [0, 130]
// The room about the plot for its scales
const MARGIN = { left: 44, right: 40, top: 30, bottom: 24, spring: 56 }
// About how many marks a scale has
const TIME_TICKS = 8,
  DISTANCE_TICKS = 10,
  VALUE_TICKS = 6,
  SPRING_STEP = 2,
  SPRING_TICKS = 16
// The least room between two marks of the distance scale, in pixels
const DISTANCE_GAP = 34
// The shortest stretch of time the graph zooms in to, in seconds
export const MIN_SPAN = 2

export interface TimeRange {
  from: number
  to: number
}
export interface GraphOptions extends TimeRange {
  width: number
  height: number
  hidden: ReadonlySet<TraceName>
  debug: boolean
  // The extruder's distance forward less back, in place of the distance in all
  signed: boolean
  // Where a recording is being played, as a time on the printer's clock
  cursor?: number | null
}
interface Point {
  x: number
  y: number
}
export interface Tick {
  // Where along its scale, in pixels
  at: number
  label: string
}
export interface FlowDrawing {
  width: number
  height: number
  plot: { left: number; right: number; top: number; bottom: number }
  // A trace, and of what FlowGuard watches the part it was not watching for, which is drawn apart
  lines: { name: TraceName; path: string; inactive?: boolean }[]
  autotune: (Point & { rd: number; note: string })[]
  notes: (Point & { note: string })[]
  // Where FlowGuard tripped. One the gate's other detector made, whose graph is not this one, is marked as its
  otherTrips: { x: number; kind: string }[]
  trips: { x: number; kind: string }[]
  resets: number[]
  // Where each run of the gate begins, and what it is called: said when the line there is pointed at
  runs: { x: number; label: string }[]
  // Where a recording is being played
  cursor: number | null
  // When the extruder moved
  moves: number[]
  time: Tick[]
  distance: Tick[]
  left: Tick[]
  sensor: Tick[]
  spring: Tick[]
  // What the left scale measures: the rotation distance in mm, its correction in percent, or the extrusion an
  // encoder has left before it declares a clog, in mm
  leftKind: 'rd' | 'correction' | 'encoder' | null
  // What the right scale measures, whose marks are `sensor`: the sensor, or an encoder's flow in percent
  right: 'sensor' | 'percent'
  // The headroom an encoder is meant to keep, as the heights it lies between
  band: { top: number; bottom: number } | null
  // The heights FlowGuard trips at
  limits: number[]
}

// The step between a scale's marks: 1, 2 or 5 times a power of ten
export function niceStep(size: number): number {
  if (!(size > 0)) return 1
  const power = 10 ** Math.floor(Math.log10(size)),
    part = size / power
  return (part <= 1 ? 1 : part <= 2 ? 2 : part <= 5 ? 5 : 10) * power
}
const decimals = (step: number) => Math.max(0, -Math.floor(Math.log10(step) + 1e-9))
const CLOCK_STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 10800, 21600]
const clockStep = (size: number) =>
  size < 1 ? niceStep(size) : (CLOCK_STEPS.find((step) => step >= size) ?? niceStep(size / 3600) * 3600)
function scaleMarks(
  min: number,
  max: number,
  count: number,
  step = niceStep((max - min) / count),
): { values: number[]; step: number } {
  const values: number[] = []
  for (let value = Math.ceil(min / step - 1e-9) * step; value <= max + step * 1e-9; value += step) values.push(value)
  return { values, step }
}

// A time as it is read on the scale: seconds while they are few, then minutes and hours
function timeLabel(seconds: number, step: number, clock: boolean): string {
  const places = decimals(step)
  if (!clock) return seconds.toFixed(places)
  const whole = Math.floor(seconds + 1e-9),
    pad = (value: number) => String(value).padStart(2, '0'),
    hours = Math.floor(whole / 3600),
    minutes = Math.floor((whole % 3600) / 60),
    // The seconds keep the part of one that the step has
    rest = (seconds - whole + (whole % 60)).toFixed(places).padStart(places ? places + 3 : 2, '0')
  return hours ? `${hours}:${pad(minutes)}:${rest}` : `${minutes}:${rest}`
}

// The first index whose value is not below the one asked for
function lowerBound(values: number[], value: number): number {
  let low = 0,
    high = values.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (values[middle] < value) low = middle + 1
    else high = middle
  }
  return low
}
// A column's value where another column reaches a value, between the samples either side
function interpolate(from: number[], to: number[], value: number): number {
  if (!from.length) return 0
  const index = lowerBound(from, value)
  if (index <= 0) return to[0]
  if (index >= from.length) return to[to.length - 1]
  const span = from[index] - from[index - 1]
  return span > 0 ? to[index - 1] + ((value - from[index - 1]) / span) * (to[index] - to[index - 1]) : to[index]
}

export const duration = (history: FlowHistory) => history.t.at(-1) ?? 0
// A range kept inside the history, and no shorter than the graph zooms to
export function clampRange(history: FlowHistory, range: TimeRange): TimeRange {
  const end = Math.max(duration(history), MIN_SPAN),
    span = clamp(range.to - range.from, Math.min(MIN_SPAN, end), end),
    from = clamp(range.from, 0, end - span)
  return { from, to: from + span }
}
// A range made `factor` times as long about one of its times, which stays where it is
export function zoomRange(history: FlowHistory, range: TimeRange, factor: number, about: number): TimeRange {
  const end = Math.max(duration(history), MIN_SPAN),
    span = clamp((range.to - range.from) * factor, Math.min(MIN_SPAN, end), end),
    share = (about - range.from) / (range.to - range.from || 1)
  return clampRange(history, { from: about - share * span, to: about + (1 - share) * span })
}

const spread = (series: Series | undefined): [number, number] | null => {
  let min = Infinity,
    max = -Infinity
  for (const value of series ?? [])
    if (value !== null) {
      if (value < min) min = value
      if (value > max) max = value
    }
  return min <= max ? [min, max] : null
}

// The three scales, which are the same however far the graph is zoomed in
interface Scales {
  leftKind: FlowDrawing['leftKind']
  left: [number, number]
  spring: [number, number] | null
  // The most headroom there was: the headroom is drawn as its share of that, from -1, all of it, to 0, none
  headroom: number
}
function scales(history: FlowHistory, debug: boolean): Scales {
  const { traces } = history
  const rd = spread(traces.rd),
    correction = spread(traces.correction),
    // The simulator's own traces have a say in the scales only while they are drawn
    spring = debug ? spread(traces.spring) : null
  let left: [number, number] = [0, 1],
    leftKind: Scales['leftKind'] = null
  const length = spread(traces.enc_length),
    room = spread(traces.enc_headroom)
  if (length || room) {
    // From none to the longest the detection length was, and what it is meant to keep where that is more
    const most = Math.max(length?.[1] ?? 0, room?.[1] ?? 0, history.header.encoder?.desired_headroom ?? 0, 1)
    left = [0, most * 1.15]
    leftKind = 'encoder'
  } else if (rd) {
    // A quarter either side of where it started, and wider where it went further
    const start = traces.rd!.find((value) => value !== null) ?? history.header.rd_start ?? rd[0],
      truth = (debug ? spread(traces.rd_true) : null) ?? rd
    left = [Math.min(start * 0.75, rd[0], truth[0]), Math.max(start * 1.25, rd[1], truth[1])]
    if (left[0] === left[1]) left = [left[0] - 1, left[1] + 1]
    leftKind = 'rd'
  } else if (correction) {
    const reach = Math.max(5, Math.abs(correction[0]), Math.abs(correction[1])) * 1.1
    left = [-reach, reach]
    leftKind = 'correction'
  }
  const reach = spring && Math.max(Math.max(Math.abs(spring[0]), Math.abs(spring[1])) * 1.1, 0.5)
  return {
    leftKind,
    left,
    spring: reach ? [-reach, reach] : null,
    headroom: Math.max(spread(traces.headroom)?.[1] ?? 0, 1e-9),
  }
}

// The traces drawn of a history: those it has, less the controller's workings and the simulator's own unless they
// are asked for, and less
// the rotation distance's correction where the distance itself is there
export function shownTraces(history: FlowHistory, debug: boolean): TraceName[] {
  const has = tracesOf(history),
    shown = has.filter((name) => (debug || !TRACE_INFO[name].debug) && !(name === 'correction' && has.includes('rd')))
  // The usual ones first, as they are without the debug ones, and those after them
  return [...shown.filter((name) => !TRACE_INFO[name].debug), ...shown.filter((name) => TRACE_INFO[name].debug)]
}

const round = (value: number) => Math.round(value * 10) / 10

// Where a trace is broken: after the update that tripped FlowGuard, and after the one that follows it where that
// is the controller starting afresh at the same moment, which says again what the trip did. What comes next is of
// another run, and a line to it would be a change that never was
function tripCuts(history: FlowHistory): number[] {
  const cuts = new Set<number>()
  for (const { index } of history.trips) {
    cuts.add(index)
    if (history.resets.includes(index + 1) && history.t[index + 1] === history.t[index]) cuts.add(index + 1)
  }
  return [...cuts].sort((a, b) => a - b)
}
// A stretch of a trace drawn in the pieces its cuts leave
function cutPath(cuts: number[], from: number, to: number, path: (from: number, to: number) => string): string {
  let drawn = '',
    start = from
  for (const cut of cuts) {
    if (cut < start || cut >= to) continue
    drawn += path(start, cut)
    start = cut + 1
  }
  return drawn + path(start, to)
}

// A trace as an SVG path. Where there are more samples than pixels, each pixel column keeps its lowest and its
// highest, so that a spike one sample wide is still drawn
function linePath(
  times: number[],
  values: Series,
  first: number,
  last: number,
  x: (time: number) => number,
  y: (value: number) => number,
  columns: number,
): string {
  const parts: string[] = []
  let pen = false
  const point = (px: number, py: number) => {
    parts.push(`${pen ? 'L' : 'M'}${round(px)} ${round(py)}`)
    pen = true
  }
  if (last - first < columns * 2) {
    for (let index = first; index <= last; index++) {
      const value = values[index]
      if (value === null || value === undefined) pen = false
      else point(x(times[index]), y(value))
    }
    return parts.join('')
  }
  let column = NaN,
    low = 0,
    high = 0,
    lowFirst = true,
    open = false
  const flush = () => {
    if (!open) return
    const [a, b] = lowFirst ? [low, high] : [high, low]
    point(column, a)
    if (a !== b) point(column, b)
    open = false
  }
  for (let index = first; index <= last; index++) {
    const value = values[index]
    if (value === null || value === undefined) {
      flush()
      pen = false
      continue
    }
    const px = Math.round(x(times[index])),
      py = y(value)
    if (!open || px !== column) {
      flush()
      column = px
      low = high = py
      lowFirst = true
      open = true
    } else if (py < low) {
      low = py
      lowFirst = false
    } else if (py > high) {
      high = py
      lowFirst = true
    }
  }
  flush()
  return parts.join('')
}

// One place for each pixel column that any of the marks falls in
function columnsOf(indices: Iterable<number>, times: number[], x: (time: number) => number): number[] {
  const columns = new Set<number>()
  for (const index of indices) columns.add(Math.round(x(times[index])))
  return [...columns]
}

export function flowGraph(history: FlowHistory, options: GraphOptions): FlowDrawing {
  const { width, height, from, to } = options,
    scale = scales(history, options.debug),
    times = history.t
  const plot = {
    left: MARGIN.left,
    right: Math.max(MARGIN.left + 10, width - MARGIN.right - (scale.spring ? MARGIN.spring : 0)),
    top: MARGIN.top,
    bottom: Math.max(MARGIN.top + 10, height - MARGIN.bottom),
  }
  const span = to - from || 1,
    wide = plot.right - plot.left,
    tall = plot.bottom - plot.top
  const x = (time: number) => plot.left + ((time - from) / span) * wide
  const along = (range: [number, number]) => (value: number) =>
    plot.bottom - ((clamp(value, range[0], range[1]) - range[0]) / (range[1] - range[0])) * tall
  const y: Record<Axis, (value: number) => number> = {
    left: along(scale.left),
    sensor: along([SENSOR_MIN, SENSOR_MAX]),
    spring: along(scale.spring ?? [-1, 1]),
    percent: along(PERCENT),
  }
  const encoder = scale.leftKind === 'encoder',
    desired = history.header.encoder?.desired_headroom
  // The samples in view, and one either side so that a line runs to the plot's edge
  const first = Math.max(0, lowerBound(times, from) - 1),
    last = Math.min(times.length - 1, lowerBound(times, to))
  const inView = (index: number) => index >= first && index <= last && times[index] >= from && times[index] <= to
  const visible = function* () {
    for (let index = first; index <= last; index++) if (inView(index)) yield index
  }

  const cuts = tripCuts(history)
  const lines = shownTraces(history, options.debug)
    .filter((name) => !options.hidden.has(name))
    .flatMap((name): FlowDrawing['lines'] => {
      const info = TRACE_INFO[name]
      const value = name === 'headroom' ? (headroom: number) => y.sensor(-headroom / scale.headroom) : y[info.axis]
      const path = (from: number, to: number) =>
        cutPath(cuts, from, to, (start, end) => linePath(times, history.traces[name]!, start, end, x, value, wide))
      if (!WATCHED.includes(name)) return [{ name, path: path(first, last) }]
      // What FlowGuard watches is drawn in two: where it was watching, and where it was not. It was not from an
      // update that says so until the next, since status that says nothing new for a while leaves a gap
      const parts = { watching: '', idle: '' }
      for (let start = first; start < last;) {
        const idle = history.active[start] === false
        let end = start + 1
        while (end < last && (history.active[end] === false) === idle) end++
        parts[idle ? 'idle' : 'watching'] += path(start, end)
        start = end
      }
      return [
        { name, path: parts.watching },
        { name, path: parts.idle, inactive: true },
      ]
    })
    .filter((line) => line.path)

  const rd = history.traces.rd,
    rdShown = Boolean(rd) && !options.hidden.has('rd')
  const onRd = (index: number): Point | null =>
    rd && finite(rd[index]) ? { x: round(x(times[index])), y: round(y.left(rd[index])) } : null

  // Read as a clock once the history is long, and then marked at the steps a clock is read in
  const clock = duration(history) >= 600,
    time = scaleMarks(from, to, TIME_TICKS, clock ? clockStep((to - from) / TIME_TICKS) : undefined)
  // The distance scale: round distances, each drawn at the time the extruder reached it, so it is not an even one
  const distance: Tick[] = []
  if ((history.mm.at(-1) ?? 0) > 0) {
    const reached = (at: number) => interpolate(times, history.mm, at),
      marks = scaleMarks(reached(from), reached(to), DISTANCE_TICKS),
      places = decimals(marks.step)
    for (const mm of marks.values) {
      const at = interpolate(history.mm, times, mm)
      if (at < from || at > to) continue
      const label = options.signed ? interpolate(times, history.signed, at) : mm,
        place = round(x(at))
      // A fast stretch of extruding reaches many round distances in little room: those too near the last are left out
      if (distance.length && place - distance.at(-1)!.at < DISTANCE_GAP) continue
      distance.push({ at: place, label: label.toFixed(places) })
    }
  }
  const valueTicks = (range: [number, number], axis: Axis, unit = ''): Tick[] => {
    const marks = scaleMarks(range[0], range[1], VALUE_TICKS)
    return marks.values.map((value) => ({
      at: round(y[axis](value)),
      label: value.toFixed(decimals(marks.step)) + unit,
    }))
  }
  // The spring's scale is marked every 2 mm, as a buffer's travel is thought of, and more coarsely only where those
  // would crowd
  const springTicks = (range: [number, number]): Tick[] => {
    let step = SPRING_STEP
    while ((range[1] - range[0]) / step > SPRING_TICKS) step *= 2
    const ticks: Tick[] = []
    for (let value = Math.ceil(range[0] / step) * step; value <= range[1]; value += step)
      ticks.push({ at: round(y.spring(value)), label: String(value) })
    return ticks
  }
  const tripped = history.trips.filter((trip) => inView(trip.index))

  return {
    width,
    height,
    plot,
    lines,
    autotune: rdShown
      ? history.autotune
          .filter((point) => inView(point.index))
          .map((point) => ({
            x: round(x(times[point.index])),
            y: round(y.left(point.rd)),
            rd: point.rd,
            note: point.note,
          }))
      : [],
    notes: rdShown
      ? history.notes.flatMap((note) => {
          const at = inView(note.index) ? onRd(note.index) : null
          return at ? [{ ...at, note: note.note }] : []
        })
      : [],
    trips: tripped.map((trip) => ({ x: round(x(times[trip.index])), kind: trip.kind })),
    otherTrips: (history.otherTrips ?? [])
      .filter((trip) => inView(trip.index))
      .map((trip) => ({ x: round(x(times[trip.index])), kind: trip.kind })),
    resets: history.resets.filter(inView).map((index) => round(x(times[index]))),
    runs: (history.runs ?? []).flatMap((run, number) =>
      inView(run.index)
        ? [
            {
              x: round(x(times[run.index])),
              label:
                run.tool === undefined
                  ? t('Panels.FlowGraph.Run', { number: number + 1 })
                  : t('Panels.FlowGraph.RunTool', { number: number + 1, tool: run.tool }),
            },
          ]
        : [],
    ),
    cursor: cursorX(history, options.cursor, from, to, x),
    moves: columnsOf(
      (function* () {
        for (const index of visible()) if (history.moved[index]) yield index
      })(),
      times,
      x,
    ),
    time: time.values.map((value) => ({ at: round(x(value)), label: timeLabel(value, time.step, clock) })),
    distance,
    left: scale.leftKind ? valueTicks(scale.left, 'left', scale.leftKind === 'correction' ? '%' : '') : [],
    sensor: encoder
      ? [0, 25, 50, 75, 100].map((value) => ({ at: round(y.percent(value)), label: `${value}%` }))
      : [-1, -0.5, 0, 0.5, 1].map((value) => ({ at: round(y.sensor(value)), label: String(value) })),
    right: encoder ? 'percent' : 'sensor',
    band: encoder && finite(desired) && desired > 0 ? { top: round(y.left(desired)), bottom: round(y.left(0)) } : null,
    spring: scale.spring ? springTicks(scale.spring) : [],
    leftKind: scale.leftKind,
    // The headroom is gone at 0. The level trips at either end of its scale
    limits: encoder
      ? []
      : history.traces.headroom
        ? [round(y.sensor(0))]
        : history.traces.level
          ? [round(y.sensor(-1)), round(y.sensor(1))]
          : [],
  }
}

// The sample a time on the printer's clock falls at: the first at or after it, which for a toolchange being played
// is the start of the run it leads into. Null where the history does not say when its samples were
export function cursorIndex(history: FlowHistory, stamp: number | null | undefined): number | null {
  const stamps = history.stamps
  if (!stamps?.length || !finite(stamp)) return null
  return Math.min(stamps.length - 1, lowerBound(stamps, stamp))
}
function cursorX(
  history: FlowHistory,
  stamp: number | null | undefined,
  from: number,
  to: number,
  x: (time: number) => number,
): number | null {
  const index = cursorIndex(history, stamp)
  if (index === null) return null
  const time = history.t[index]
  return time >= from && time <= to ? round(x(time)) : null
}

export interface FlowReadout {
  index: number
  time: number
  mm: number
  signed: number
  active: boolean | null
  values: { name: TraceName; value: number }[]
}
// What the history says nearest a time
export function flowReadout(history: FlowHistory, time: number, debug: boolean): FlowReadout | null {
  const times = history.t
  if (!times.length) return null
  const after = Math.min(times.length - 1, lowerBound(times, time)),
    before = Math.max(0, after - 1),
    nearest = time - times[before] <= times[after] - time ? before : after,
    // A trip and the controller starting afresh after it are two updates at one moment: the trip is the one read
    tripped = [...history.trips, ...(history.otherTrips ?? [])].find((trip) => times[trip.index] === times[nearest]),
    index = tripped?.index ?? nearest
  return {
    index,
    time: times[index],
    mm: history.mm[index],
    signed: history.signed[index],
    active: history.active[index],
    values: shownTraces(history, debug).flatMap((name) => {
      const value = history.traces[name]![index]
      return finite(value) ? [{ name, value }] : []
    }),
  }
}

// The whole history in a strip, for the part in view to be marked on: what FlowGuard watches, and the sensor
export function flowOverview(history: FlowHistory, width: number, height: number) {
  const times = history.t,
    end = duration(history) || 1,
    scale = scales(history, false)
  const x = (time: number) => (time / end) * width,
    y = (value: number) =>
      height - ((clamp(value, SENSOR_MIN, SENSOR_MAX) - SENSOR_MIN) / (SENSOR_MAX - SENSOR_MIN)) * height
  const names: TraceName[] =
    scale.leftKind === 'encoder' ? ['enc_headroom'] : ['sensor', history.traces.headroom ? 'headroom' : 'level']
  // An encoder's headroom fills the strip from none to the most there was
  const share = (value: number) => height - (clamp(value / scale.left[1], 0, 1) * height * 0.9 + height * 0.05)
  return {
    x,
    lines: names
      .filter((name) => history.traces[name])
      .map((name) => ({
        name,
        path: cutPath(tripCuts(history), 0, times.length - 1, (start, end) =>
          linePath(
            times,
            history.traces[name]!,
            start,
            end,
            x,
            name === 'enc_headroom' ? share : name === 'headroom' ? (value) => y(-value / scale.headroom) : y,
            width,
          ),
        ),
      })),
    trips: history.trips.map((trip) => round(x(times[trip.index]))),
  }
}
