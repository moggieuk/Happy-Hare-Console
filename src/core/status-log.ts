/*
 * Happy Hare Console
 * Status log
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The status updates behind the replay steps, kept as they arrived so they can be saved and loaded again
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// The file is JSONL: a header with the MMU's startup configuration, then one {eventtime, status} per step, the first
// being a complete status with the tip memory it was resolved against when earlier steps have gone.
import { finite } from './util.ts'
import type { LiveMemory } from './live-state.ts'
import type { Parameters, PrinterObjects } from './types.ts'

const CAPTURE_EVENT = 'status_capture'
type Settings = Record<string, Parameters | undefined>
interface CaptureConfig {
  configfile?: { settings?: Settings }
}
interface CaptureRecord {
  seq: number
  eventtime: number
  memory: LiveMemory | null
  status: PrinterObjects
}
// A line of a capture file as it was read: the header, or an update
export interface CaptureLine extends CaptureConfig {
  event?: string
  version?: number
  eventtime?: number
  status?: PrinterObjects
  memory?: LiveMemory
}

export function mergeStatus(into: PrinterObjects, delta: PrinterObjects | null | undefined) {
  const all = into as Record<string, object | undefined>
  for (const [name, fields] of Object.entries(delta || {})) all[name] = { ...all[name], ...fields }
  return into
}
// Only what the scene is built from: the rest of the printer's configuration is not the recording's to carry
export const captureConfig = (startup: CaptureConfig | null | undefined) => ({
  configfile: {
    settings: Object.fromEntries(
      Object.entries(startup?.configfile?.settings || {}).filter(([section]) =>
        /^(mmu|gcode_macro _mmu)/.test(section),
      ),
    ),
  },
})
export const isStatusCapture = (records: CaptureLine[]) => records[0]?.event === CAPTURE_EVENT

export class StatusLog {
  config: CaptureConfig | null
  records: CaptureRecord[] = []
  pending: PrinterObjects | null = null
  start: LiveMemory | null = null
  constructor(config: CaptureConfig | null = null) {
    this.config = config
  }
  // An update that is not a replay step (`seq` null) is carried into the next one that is.
  // `memory` is the live state's tip memory once the update has been taken in
  add(status: PrinterObjects, eventtime: number, seq: number | null = null, memory: LiveMemory | null = null) {
    if (seq === null) {
      this.pending = mergeStatus(this.pending || {}, status)
      return
    }
    this.records.push({ seq, eventtime, memory, status: this.pending ? mergeStatus(this.pending, status) : status })
    this.pending = null
  }
  // Steps dropped from the front are folded into the oldest one kept, which becomes a complete status
  trim(oldest: number) {
    const kept = this.records.findIndex((record) => record.seq >= oldest)
    if (kept <= 0) return
    const status = this.records
      .slice(0, kept + 1)
      .reduce((all: PrinterObjects, record) => mergeStatus(all, record.status), {})
    this.start = this.records[kept - 1].memory
    this.records.splice(0, kept)
    this.records[0] = { ...this.records[0], status }
  }
  clear() {
    this.pending = [...this.records.map((record) => record.status), this.pending].reduce(
      (all: PrinterObjects, status) => mergeStatus(all, status),
      {},
    )
    this.start = this.records.at(-1)?.memory ?? this.start
    this.records = []
  }
  serialize() {
    return (
      [
        { event: CAPTURE_EVENT, version: 1, ...this.config },
        ...this.records.map(({ eventtime, status }, i) => ({
          eventtime,
          status,
          ...(i === 0 && this.start ? { memory: this.start } : {}),
        })),
      ]
        .map((record) => JSON.stringify(record))
        .join('\n') + '\n'
    )
  }
  static parse(records: CaptureLine[]) {
    const [header, ...lines] = records
    if (header.version !== 1) throw Error('This status capture was saved by a newer console')
    if (!lines.length) throw Error('This status capture has no status updates')
    const complete = (r: CaptureLine): r is CaptureLine & { eventtime: number; status: PrinterObjects } =>
      finite(r?.eventtime) && !!r.status && typeof r.status === 'object'
    const updates = lines.filter(complete)
    if (updates.length < lines.length)
      throw Error('This status capture is damaged: every line after the first needs eventtime and status')
    const log = new StatusLog({ configfile: header.configfile })
    log.start = updates[0].memory || null
    updates.forEach((r, i) => log.add(r.status, r.eventtime, i + 1))
    return log
  }
}
