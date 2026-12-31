/*
 * Happy Hare Console
 * Clog and tangle meters
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The encoder's clog meter and the sync-feedback FlowGuard meter, worked out from a scene state as dials to draw
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// The same two dials as the Happy Hare edition of Mainsail draws, from the same status. Nothing here touches the page.
import { finite, number } from './util.ts'
import { key, t } from './i18n.ts'
import type { FlowHistory } from './flow-history.ts'
import type { Store } from './store.ts'
import type { BufferDevice, FlowStatus, ReplayEvent, SceneState } from './types.ts'

// Both dials are drawn in a box this wide and high, around a ring of this radius
export const METER_SIZE = 140
export const METER_RADIUS = 50
export const CIRCUMFERENCE = 2 * Math.PI * METER_RADIUS
// The encoder's dial sweeps 300 degrees from the lower left, FlowGuard's 150 either way from the top
const ENCODER_SWEEP = 300,
  FLOWGUARD_SWEEP = 150,
  DIAL_START = 120
// How near its limit FlowGuard's level has been before the mark it leaves is a warning
export const DANGER = 0.8
// The encoder's detection modes
const DETECTION_OFF = 0,
  DETECTION_AUTO = 2
// The drive Happy Hare reports as `sync_mode`
const DRIVES = [
  key('Panels.FlowGuard.DriveGear'),
  key('Panels.FlowGuard.DriveGearExtruder'),
  key('Panels.FlowGuard.DriveExtruder'),
  key('Panels.FlowGuard.DriveSynced'),
]

interface Point {
  x: number
  y: number
}
// A point on a circle about the dial's center, by its angle clockwise from three o'clock
export const dialPoint = (degrees: number, radius: number): Point => ({
  x: METER_SIZE / 2 + radius * Math.cos((degrees * Math.PI) / 180),
  y: METER_SIZE / 2 + radius * Math.sin((degrees * Math.PI) / 180),
})

export interface EncoderMeter {
  dimmed: boolean
  heading: string
  value: string
  triggered: boolean
  // How the detection length is set, where detection is on
  mode: string
  length: number
  // The dash offset that leaves the dial's arc as long as the headroom used
  dash: number
  // The band at the dial's end that the headroom should stay out of
  headroom: { dash: number; rotate: number }
  // The least headroom there has been
  least: Point & { warning: boolean }
  tooltip: string
}
export interface FlowguardMeter {
  dimmed: boolean
  heading: string
  value: string
  triggered: boolean
  // Tangle prevention, while it is acting
  prevention: { text: string; boosted: boolean } | null
  dash: number
  // The furthest the level has been toward a clog and toward a tangle
  clog: Point & { warning: boolean }
  tangle: Point & { warning: boolean }
  tooltip: string
}
export interface FlowMeters {
  encoder: EncoderMeter | null
  flowguard: FlowguardMeter | null
}

type State = Pick<SceneState, 'unit' | 'object_status' | 'devices' | 'unit_layouts'> & { flow?: FlowStatus }

const upper = (text: string) => text.toLocaleUpperCase()
const paused = (flow: FlowStatus | undefined) => ['pause_locked', 'paused'].includes(flow?.print_state ?? '')
// The selected unit's encoder as status has it
const encoderStatus = (s: State) =>
  Object.entries(s.object_status || {}).find(([name, status]) => name.startsWith('mmu_encoder ') && status)?.[1] ?? null
const proportional = (s: State) => Boolean((s.devices?.[`${s.unit}:buffer`] as BufferDevice | undefined)?.proportional)
// Sync feedback is reported only for a unit with a buffer
const syncFeedback = (s: State) =>
  s.flow?.sync_feedback_state != null &&
  s.flow.sync_feedback_state !== 'unavailable' &&
  Boolean(s.unit_layouts?.find((unit) => unit.name === s.unit)?.buffer)

function encoderMeter(s: State): EncoderMeter | null {
  const status = encoderStatus(s)
  if (!status) return null
  const length = number(status.detection_length),
    desired = number(status.desired_headroom),
    least = number(status.min_headroom),
    enabled = status.enabled === true,
    // What it tripped on: FlowGuard's status says a trip of either detector, and which it was
    flowguard = s.flow?.flowguard,
    trigger = flowguard?.source === 'encoder' ? upper(String(flowguard.trigger ?? '')) : ''
  const mode = number(s.flow?.flowguard?.encoder_mode ?? status.detection_mode, DETECTION_OFF)
  // How much of the detection length has gone, as a fraction of the dial
  const used = (headroom: number) => (length ? Math.min(Math.max(0, length - headroom), length) / length : 1)
  const band = length ? desired / length : 0
  const analog = (status.analog as { value?: unknown } | undefined)?.value
  return {
    dimmed: mode === DETECTION_OFF || (!enabled && !trigger && !paused(s.flow)),
    heading: upper(enabled && !trigger ? t('Panels.FlowGuard.Flowrate') : t('Panels.FlowGuard.Name')),
    value:
      trigger ||
      (enabled ? t('Panels.FlowGuard.Percent', { value: number(status.flow_rate) }) : upper(t('Panels.FlowGuard.Off'))),
    triggered: Boolean(trigger),
    mode:
      mode === DETECTION_OFF
        ? ''
        : mode === DETECTION_AUTO
          ? t('Panels.FlowGuard.EncoderAuto')
          : t('Panels.FlowGuard.EncoderStatic'),
    length,
    dash: CIRCUMFERENCE * (1 - (used(number(status.headroom)) * ENCODER_SWEEP) / 360),
    headroom: {
      dash: CIRCUMFERENCE * (1 - (band * ENCODER_SWEEP) / 360),
      rotate: DIAL_START + ENCODER_SWEEP * (1 - band),
    },
    least: { ...dialPoint(DIAL_START + used(least) * ENCODER_SWEEP, 64), warning: least < desired },
    tooltip: finite(analog) ? t('Panels.FlowGuard.EncoderAnalog', { value: analog.toFixed(2) }) : '',
  }
}

function flowguardMeter(s: State): FlowguardMeter | null {
  if (!syncFeedback(s)) return null
  const flow = s.flow as FlowStatus,
    flowguard = flow.flowguard || {},
    prevention = flow.tangle_prevention
  const active = flowguard.active === true,
    // A trip the encoder made is its dial's, not this one's
    trigger = flowguard.source === 'encoder' ? '' : upper(String(flowguard.trigger ?? '')),
    sensed = proportional(s)
  const flowrate = active && !trigger && sensed
  const percent = (value: number) => t('Panels.FlowGuard.Percent', { value: Math.round(value * 10) / 10 })
  const lines: string[] = []
  const drive = DRIVES[flow.sync_mode ?? -1]
  if (drive) lines.push(t(drive))
  if (sensed) {
    if (finite(flow.sync_feedback_rd_correction))
      lines.push(t('Panels.FlowGuard.RdCorrection', { value: percent(flow.sync_feedback_rd_correction) }))
    if (finite(flow.sync_feedback_flow_rate_calibrated))
      lines.push(t('Panels.FlowGuard.FlowRateCalibrated', { value: percent(flow.sync_feedback_flow_rate_calibrated) }))
  }
  // A level from -1, a tangle, to 1, a clog, as its angle around the dial
  const mark = (level: number) => ({
    ...dialPoint(DIAL_START + FLOWGUARD_SWEEP * (1 + level), 59),
    warning: Math.abs(level) > DANGER,
  })
  return {
    dimmed: !flowguard.enabled || (!active && !trigger && !paused(flow)),
    heading: upper(flowrate ? t('Panels.FlowGuard.Flowrate') : t('Panels.FlowGuard.Name')),
    // What tripped it is Happy Hare's own word
    value:
      trigger ||
      (flowrate
        ? t('Panels.FlowGuard.Percent', { value: Math.round(number(flow.sync_feedback_flow_rate, 100)) })
        : upper(active ? t('Panels.FlowGuard.Active') : t('Panels.FlowGuard.Off'))),
    triggered: Boolean(trigger),
    prevention: prevention?.active
      ? {
          text: upper(
            prevention.boosted
              ? t('Panels.FlowGuard.TanglePreventionBoosted')
              : t('Panels.FlowGuard.TanglePreventionOn'),
          ),
          boosted: prevention.boosted === true,
        }
      : null,
    dash: CIRCUMFERENCE * (1 - (Math.max(-1, Math.min(1, number(flowguard.level))) * FLOWGUARD_SWEEP) / 360),
    clog: mark(Math.abs(number(flowguard.max_clog))),
    tangle: mark(-Math.abs(number(flowguard.max_tangle))),
    tooltip: lines.join('\n'),
  }
}

// What status would have said of FlowGuard at one sample of the stream's updates, for the dial to be drawn of a
// recording, which has no status. Null where the history is not of those updates
export function dialStatus(history: FlowHistory, index: number | null): FlowStatus | null {
  const dial = history.dial
  if (!dial || index === null || index < 0 || index >= history.t.length) return null
  // Each detector's trip is its own, whichever of the gate's graphs is drawn, and is said as status says it: one
  // trip, with the detector it was
  const buffer = (history.tripped?.buffer ?? history.triggers)?.[index] ?? '',
    source = buffer ? 'buffer' : history.tripped?.encoder[index] ? 'encoder' : '',
    trigger = buffer || (history.tripped?.encoder[index] ?? ''),
    trip = trigger
      ? [...history.trips, ...(history.otherTrips ?? [])].findLast(
          (tripped) => tripped.index <= index && (tripped.source === 'encoder') === (source === 'encoder'),
        )
      : undefined
  // A gate with an encoder alone has nothing of FlowGuard's own but the trip
  if (history.views && !history.views.includes('buffer'))
    return {
      flowguard: {
        enabled: true,
        active: history.watching?.encoder[index] === true,
        trigger,
        reason: trip?.reason ?? '',
        source,
      },
    }
  const value = (name: keyof typeof dial) => dial[name][index] ?? undefined
  return {
    sync_feedback_state: 'active',
    sync_feedback_flow_rate: value('flow_rate'),
    sync_feedback_rd_correction: history.traces.correction?.[index] ?? undefined,
    flowguard: {
      enabled: true,
      active: (history.watching?.buffer ?? history.active)[index] === true,
      trigger,
      reason: trip?.reason ?? '',
      source,
      level: value('level'),
      max_clog: value('max_clog'),
      max_tangle: value('max_tangle'),
    },
  }
}

// What status would have said of the encoder at one sample of the stream's updates, as the `mmu_encoder` object
// has it, with the name of that object. Null where the updates have nothing of an encoder
export function encoderDialStatus(
  history: FlowHistory,
  index: number | null,
): { name: string; status: Record<string, unknown> } | null {
  const values = history.encoder
  if (!values || index === null || index < 0 || index >= history.t.length) return null
  const { name = 'encoder', desired_headroom: desired, detection_mode: mode } = history.header.encoder ?? {}
  const flow = values.enc_flow_rate[index]
  return {
    name: `mmu_encoder ${name}`,
    status: {
      detection_length: values.enc_detection_length[index],
      headroom: values.enc_headroom[index],
      min_headroom: values.enc_min_headroom[index],
      desired_headroom: desired,
      detection_mode: mode,
      enabled: history.watching?.encoder[index] === true,
      flow_rate: flow === null ? 0 : Math.round(Math.min(flow, 1) * 100),
    },
  }
}

// The meters a state has: the clog meter for a unit with an encoder, FlowGuard's for one with a sync-feedback buffer
export function flowMeters(state: State | null | undefined): FlowMeters {
  if (!state) return { encoder: null, flowguard: null }
  return { encoder: encoderMeter(state), flowguard: flowguardMeter(state) }
}

// The state the meters are read from. A step's frames on the way to its end are not it: a gate change in another unit
// is drawn from the gate it left, which would take that unit's meter away and bring it back. Following a printer, the
// meters are its own latest status, which a recording of telemetry has only the encoder's part of
export function meteredState(
  store: Pick<Store, 'viewMode' | 'offline' | 'live' | 'paused' | 'liveLatest'>,
  view: { state: State; event: Partial<Pick<ReplayEvent, 'state' | 'settled_state'>> },
): State {
  if (store.viewMode !== 'playback') return view.state
  const following = !store.offline && store.live && !store.paused
  return (following && store.liveLatest) || view.event.settled_state || view.event.state || view.state
}
