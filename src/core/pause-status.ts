/*
 * Happy Hare Console
 * Pause status
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: What a pause shows: its reason, the time left before the heaters go off, and what can be pressed
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { finite } from './util.ts'
import type { PrinterObjects } from './types.ts'

// When the pause and the idle timeout in force were first seen
export interface PauseMemory {
  paused: boolean
  since?: number
  observed?: boolean
  timeout?: number
  timeoutSince?: number
  active?: boolean
}

export const clock = (seconds: number) => {
  const s = Math.max(0, Math.round(seconds)),
    h = Math.floor(s / 3600),
    m = Math.floor((s % 3600) / 60)
  return h
    ? `${h}:${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
    : `${m}:${String(s % 60).padStart(2, '0')}`
}
const degrees = (value: number) => `${Math.round(value)}°C`

// What an MMU pause means for the printer, from subscribed status. Klipper publishes neither timer's deadline, so the
// countdowns run from when the pause (or a change of the idle timeout) was seen here: `memory` carries those moments,
// and a pause already under way when the view connected can only be given its limits. `now` is in seconds.
// Happy Hare may publish both deadlines (mmu.hotend_off_time, mmu.idle_timeout_time) on Klipper's clock (`klipperNow`),
// which makes the countdowns exact.
export function pauseStatus(
  objects: PrinterObjects,
  extruder: string,
  memory: PauseMemory | null | undefined,
  now: number,
  klipperNow: number | null = null,
): { memory: PauseMemory; text: string; locked?: boolean } {
  const mmu = objects.mmu,
    state = mmu?.print_state
  if (!mmu || !['paused', 'pause_locked'].includes(state ?? '')) return { memory: { paused: false }, text: '' }
  const settings = { ...objects.configfile?.settings?.mmu_parameters, ...mmu.config_changes?.mmu_parameters }
  const idle = objects.idle_timeout || {},
    heater = objects[extruder] || {}
  const locked = state === 'pause_locked'
  // Happy Hare sets timeout_pause while locked; an older Klipper does not publish the timeout in force
  const timeout = (idle.idle_timeout as number | undefined) ?? (locked ? Number(settings.timeout_pause) : undefined)
  const seen: PauseMemory = memory?.paused
    ? memory
    : { paused: true, since: now, observed: memory?.paused === false, timeout, timeoutSince: now }
  // Klipper is 'Idle' before anything has run as well as after the timeout, so only a change to it is an expiry
  const next: PauseMemory = {
    ...seen,
    active: seen.active || idle.state !== 'Idle',
    ...(timeout === seen.timeout ? {} : { timeout, timeoutSince: now }),
  }
  const lines = [`MMU paused: ${mmu.reason_for_pause || 'no reason given'}`]
  if (mmu.pause_hint) lines.push(mmu.pause_hint)
  lines.push(locked ? 'Locked: MMU_UNLOCK restores the extruder temperature' : 'Unlocked: RESUME continues the print')
  const target = heater.target,
    temperature = heater.temperature,
    off = Number(settings.disable_heater)
  const since = next.since ?? NaN,
    timeoutSince = next.timeoutSince ?? NaN
  if (finite(target)) {
    const reading = finite(temperature) ? ` (now ${degrees(temperature)})` : ''
    if (target <= 0) lines.push(`Extruder heater is off${reading}`)
    else if (!locked)
      lines.push(
        finite(temperature) && temperature < target - 2
          ? `Extruder heating to ${degrees(target)}${reading}`
          : `Extruder at ${degrees(target)}`,
      )
    else if (finite(mmu.hotend_off_time) && finite(klipperNow))
      lines.push(`Extruder heater off in ${clock(mmu.hotend_off_time - klipperNow)}`)
    else if (finite(off))
      lines.push(
        next.observed
          ? `Extruder heater off in ${clock(off - (now - since))}`
          : `Extruder heater off within ${clock(off)}`,
      )
  }
  if (finite(mmu.idle_timeout_time) && finite(klipperNow))
    lines.push(`Idle timeout in ${clock(mmu.idle_timeout_time - klipperNow)}`)
  else if (idle.state === 'Idle') {
    if (next.active) lines.push('Idle timeout has expired')
  } else if (finite(next.timeout))
    lines.push(
      next.observed || timeoutSince > since
        ? `Idle timeout in about ${clock(next.timeout - (now - timeoutSince))}`
        : `Idle timeout within ${clock(next.timeout)}`,
    )
  return { memory: next, text: lines.join('\n'), locked }
}
