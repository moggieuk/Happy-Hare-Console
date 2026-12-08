/*
 * Happy Hare Console
 * Scene model: sensor rings
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The rings drawn round a sensor: one closing in while a move homes to it, one spreading out as it changes
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { homingTarget } from '../../core/filament-motion.ts'
import type { Memory, View } from './context.ts'

export interface Ring {
  radius: number
  color: string
  opacity: number
}

// An inward ring marks active homing; the outward ring marks completion.
export function homingRing(m: Memory, name: string): Ring | null {
  const { viewMode, playing, homing } = m.view as View
  const active = viewMode === 'live' ? homing?.endstops.includes(name) : playing && homingTarget(playing.event) === name
  if (!active) return null
  const reduced = m.settings.reducedMotion
  const phase = ((m.hooks.now() - (viewMode === 'live' || !playing ? 0 : playing.start)) % 600) / 600
  const reverse =
    viewMode === 'live' || !playing ? !homing?.triggered : (playing.event.requested ?? playing.event.distance ?? 0) < 0
  return {
    radius: reduced ? 9 : 13 - 9 * phase,
    color: reverse ? '#48c982' : 'var(--sensor-clear-pulse)',
    opacity: reduced ? 0.55 : 0.6 * Math.min(1, phase * 8) * (1 - 0.35 * phase),
  }
}

// The ring that spreads from a sensor as it changes, for the 650ms it lasts
export function sensorPulseRing(m: Memory, pulse: View['sensorPulse'], name: string | undefined): Ring | null {
  if (!pulse || pulse.sensor !== name) return null
  const elapsed = (m.hooks.now() - pulse.start) / 650
  if (!(elapsed >= 0 && elapsed < 1)) return null
  return {
    radius: m.settings.reducedMotion ? 10 : 7 + elapsed * 15,
    color: pulse.reverse ? 'var(--sensor-clear-pulse)' : '#48c982',
    opacity: 1 - elapsed,
  }
}
