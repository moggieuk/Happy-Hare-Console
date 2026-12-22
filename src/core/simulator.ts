/*
 * Happy Hare Console
 * Simulator interface
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The only place that knows the simulator's sim.console.* RPCs
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// A printer does not provide them, so the console probes on connect and treats a probe refused as unknown as a live
// machine.
import type { Setup } from './store.ts'
import { RpcError, type Rpc } from './transport.ts'
import { t } from './i18n.ts'

const liveMachineSetup = (): Setup => ({ connection_kind: 'live_machine', units: [], parameters: [], profiles: [] })
const said = (error: unknown) => (error as { message?: string } | null)?.message || ''

export const simulatorApi = (rpc: Rpc) => ({
  setup: (unit: number) => rpc<Setup>('sim.console.setup', { unit }),
  restart: (options: object) => rpc('sim.console.restart', options),
  sensor: (name: string, change: { enabled?: boolean; triggered?: boolean; follow?: true }) =>
    rpc<{ enabled?: boolean; triggered?: boolean }>('sim.console.sensor', { name, ...change }),
  realtime: (factor: number) => rpc<{ realtime: number }>('sim.console.realtime', { factor }),
})

// The speed slider is even steps: real time (x1) at 0, up to x10, then instant at its far end
export const REALTIME_STOPS = 10

export const realtimeSpeed = (factor: number) => (factor > 0 ? Math.round(10 / Math.min(factor, 1)) / 10 : Infinity)
export const realtimeStop = (factor: number) =>
  factor > 0 ? Math.round(Math.min(realtimeSpeed(factor), REALTIME_STOPS)) - 1 : REALTIME_STOPS
export const stopFactor = (stop: number) => (stop < REALTIME_STOPS ? 1 / (stop + 1) : 0)

// An uploaded folder is a configuration only if it holds mmu.cfg, at any depth
export const hasMmuConfig = (names: string[]) => names.some((name) => /(^|\/)mmu\.cfg$/.test(name))

const PROBE_TRIES = 5,
  PROBE_PAUSE_MS = 1000
export async function detectConnection(
  rpc: Rpc,
  unit = 0,
  pause: () => Promise<unknown> = () => new Promise((resolve) => setTimeout(resolve, PROBE_PAUSE_MS)),
): Promise<Setup> {
  for (let failures = 0; ;) {
    try {
      const setup = await simulatorApi(rpc).setup(unit)
      return { ...setup, connection_kind: setup.connection_kind || 'simulator' } // Older responses are simulator-only
    } catch (error) {
      const reason = said(error)
      // A printer answers that it has no such method, and a connection that has gone answers nothing more
      const gaveUp = error instanceof RpcError ? error.reason : null
      if (/method not found/i.test(reason) || (gaveUp && gaveUp !== 'timeout')) return liveMachineSetup()
      // No answer in time says nothing: a simulator in the middle of a command or a restart is busy, so ask again
      if (gaveUp === 'timeout') continue
      // A unit left selected from another profile: every simulator has a first
      if (/Unknown MMU unit/.test(reason) && unit !== 0) {
        unit = 0
        continue
      }
      // Anything else is a simulator that failed, which may be for a moment
      if (++failures >= PROBE_TRIES) return liveMachineSetup()
      await pause()
    }
  }
}

// Moonraker lists the components it loaded; the simulator always streams.
export async function telemetryAvailable(rpc: Rpc, kind: string | undefined) {
  if (kind === 'simulator') return true
  try {
    return ((await rpc<{ components?: string[] }>('server.info')).components || []).includes('mmu_telemetry')
  } catch {
    return false
  }
}

// The oldest Happy Hare this Console works with
const REQUIRED_VERSION = '4.3.0'
export function versionAtLeast(found: unknown, needed: string) {
  const parts = (text: unknown) =>
    String(text)
      .split('.')
      .map((part) => parseInt(part, 10) || 0)
  const a = parts(found),
    b = parts(needed)
  for (let i = 0; i < Math.max(a.length, b.length); i++)
    if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0)
  return true
}
// Why this printer or simulator cannot be used, or null. A printer that cannot list its objects
// (Klipper starting or stopped) is left to connect as it always has.
export async function versionProblem(rpc: Rpc) {
  let objects
  try {
    objects = (await rpc<{ objects?: string[] }>('printer.objects.list')).objects || []
  } catch {
    return null
  }
  type Version = { status?: { mmu_machine?: { happy_hare_version?: string } } }
  const found = objects.includes('mmu_machine')
    ? (await rpc<Version>('printer.objects.query', { objects: { mmu_machine: ['happy_hare_version'] } })).status
        ?.mmu_machine?.happy_hare_version
    : null
  if (!found) return t('Errors.HappyHareMissing', { needed: REQUIRED_VERSION })
  return versionAtLeast(found, REQUIRED_VERSION) ? null : t('Errors.HappyHareOld', { found, needed: REQUIRED_VERSION })
}
// The speed to ask of a simulator just connected to: the one saved here, where it runs at another
export const savedRealtime = (saved: number, running: number | undefined) =>
  saved >= 0 && saved <= 1 && Math.abs(saved - (running ?? 1)) > 1e-6 ? saved : null
