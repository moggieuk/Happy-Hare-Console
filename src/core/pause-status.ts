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
import { t } from './i18n.ts'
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
  const lines = [t('Scene.Pause.Paused', { reason: mmu.reason_for_pause || t('Scene.Pause.NoReason') })]
  if (mmu.pause_hint) lines.push(mmu.pause_hint)
  lines.push(
    locked ? t('Scene.Pause.Locked', { command: 'MMU_UNLOCK' }) : t('Scene.Pause.Unlocked', { command: 'RESUME' }),
  )
  const target = heater.target,
    temperature = heater.temperature,
    off = Number(settings.disable_heater)
  const since = next.since ?? NaN,
    timeoutSince = next.timeoutSince ?? NaN
  if (finite(target)) {
    if (target <= 0)
      lines.push(
        finite(temperature)
          ? t('Scene.Pause.HeaterOffNow', { now: Math.round(temperature) })
          : t('Scene.Pause.HeaterOff'),
      )
    else if (!locked)
      lines.push(
        finite(temperature) && temperature < target - 2
          ? t('Scene.Pause.Heating', { target: Math.round(target), now: Math.round(temperature) })
          : t('Scene.Pause.AtTarget', { target: Math.round(target) }),
      )
    else if (finite(mmu.hotend_off_time) && finite(klipperNow))
      lines.push(t('Scene.Pause.HeaterOffIn', { time: clock(mmu.hotend_off_time - klipperNow) }))
    else if (finite(off))
      lines.push(
        next.observed
          ? t('Scene.Pause.HeaterOffIn', { time: clock(off - (now - since)) })
          : t('Scene.Pause.HeaterOffWithin', { time: clock(off) }),
      )
  }
  if (finite(mmu.idle_timeout_time) && finite(klipperNow))
    lines.push(t('Scene.Pause.IdleIn', { time: clock(mmu.idle_timeout_time - klipperNow) }))
  else if (idle.state === 'Idle') {
    if (next.active) lines.push(t('Scene.Pause.IdleExpired'))
  } else if (finite(next.timeout))
    lines.push(
      next.observed || timeoutSince > since
        ? t('Scene.Pause.IdleInAbout', { time: clock(next.timeout - (now - timeoutSince)) })
        : t('Scene.Pause.IdleWithin', { time: clock(next.timeout) }),
    )
  return { memory: next, text: lines.join('\n'), locked }
}
