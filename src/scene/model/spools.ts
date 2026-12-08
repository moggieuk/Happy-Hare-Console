/*
 * Happy Hare Console
 * Scene model: spool motion
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: How the spools turn and their direction arrows fade, advanced every frame whether or not the scene is redrawn
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { espoolerActive } from '../spool.ts'
import type { SpoolMotion } from '../spool.ts'
import type { Memory } from './context.ts'

// Degrees a second a scanned spool turns without an espooler, and its tag's ring period
const SCAN_TURN = 70,
  SCAN_PULSE_MS = 900

export interface Espooler {
  output_power?: number
  direction?: string
}
type Espoolers = Record<string, Espooler | undefined> | null | undefined

export function spoolMotion(m: Memory, index: number, operation: Espooler | null | undefined): SpoolMotion {
  const active = espoolerActive(operation)
  const visibility = m.spoolArrowVisibility.get(index) ?? (active ? 1 : 0)
  return {
    rotation: m.spoolAngles.get(index) || 0,
    pulse: m.spoolScan?.gate === index ? m.spoolScan.phase : null,
    arrowOpacity: visibility * visibility * (3 - 2 * visibility),
    direction: active ? operation?.direction : m.spoolDirections.get(index),
  }
}

export function updateSpoolMotion(m: Memory) {
  const espoolers = m.renderedSpoolState?.espoolers as Espoolers
  for (const [index, renderer] of m.spoolRenderers) renderer.updateMotion(spoolMotion(m, index, espoolers?.[index]))
}

export function advanceSpools(
  m: Memory,
  now: number,
  {
    espoolers,
    running,
    session,
    scan,
    backward = false,
  }: {
    espoolers?: Espoolers
    running?: unknown
    session?: unknown
    scan?: { gate: number; reverse?: boolean; pulse?: unknown } | null
    backward?: boolean
  },
) {
  if (m.spoolSession !== session) {
    m.spoolAngles.clear()
    m.spoolLastFrame = null
    m.spoolArrowVisibility.clear()
    m.spoolDirections.clear()
    m.spoolSession = session
  }
  let spoolFading = false
  const fadeStep = m.spoolLastFrame === null ? 0 : Math.min(100, now - m.spoolLastFrame) / 450
  for (const [gate, operation] of Object.entries(espoolers || {})) {
    const index = Number(gate),
      active = espoolerActive(operation)
    if (active) m.spoolDirections.set(index, operation?.direction as string)
    const target = active ? 1 : 0,
      previous = m.spoolArrowVisibility.get(index) ?? (running ? 0 : target)
    const next = previous + Math.sign(target - previous) * Math.min(Math.abs(target - previous), fadeStep)
    m.spoolArrowVisibility.set(index, next)
    spoolFading ||= next !== previous
  }
  let spoolRotating = false
  if (running && m.spoolLastFrame !== null) {
    // A step played backward unwinds what it did
    const seconds = (Math.min(100, now - m.spoolLastFrame) / 1000) * (backward ? -1 : 1)
    for (const [gate, operation] of Object.entries(espoolers || {})) {
      if (!espoolerActive(operation)) continue
      const speed =
        (40 + 100 * Math.min(1, operation?.output_power as number)) * (operation?.direction === 'rewind' ? -1 : 1)
      m.spoolAngles.set(Number(gate), ((m.spoolAngles.get(Number(gate)) || 0) + seconds * speed) % 360)
      spoolRotating = true
    }
    // A scan jogs the filament, so the spool turns with it even where nothing drives the spool: as an espooler
    // would, assisting a forward move and rewinding a retract
    if (scan && !espoolerActive(espoolers?.[scan.gate])) {
      m.spoolAngles.set(
        scan.gate,
        ((m.spoolAngles.get(scan.gate) || 0) + seconds * SCAN_TURN * (scan.reverse ? -1 : 1)) % 360,
      )
      spoolRotating = true
    }
  }
  const scanned = Boolean(m.spoolScan)
  const reduced = m.settings.reducedMotion
  m.spoolScan =
    running && scan?.pulse ? { gate: scan.gate, phase: reduced ? 0.4 : (now % SCAN_PULSE_MS) / SCAN_PULSE_MS } : null
  m.spoolLastFrame = now
  return spoolFading || spoolRotating || scanned || Boolean(m.spoolScan)
}
