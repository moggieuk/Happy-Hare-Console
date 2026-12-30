/*
 * Happy Hare Console
 * Telemetry stream
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The telemetry stream: its subscription and history, and the controls and labels shown for it
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// Transport only: replay state and rendering belong to the caller.
// Recording to the printer's log is decided by Klipper (MMU_TELEMETRY) and published as the mmu.telemetry_mode
// status variable, so its line only shows on a printer's stream and reflects that variable. The simulator and
// loaded files have none.
import { key, t } from './i18n.ts'
import type { Rpc } from './transport.ts'
import type { ReplayEvent, TelemetryRecord } from './types.ts'

// What the sender delivers at a time, to be acknowledged
export interface Batch {
  stream_id: string
  delivery_id: number
  more?: boolean
  records?: TelemetryRecord[]
}
type History = string

export const recordControl = ({
  viewMode,
  offline,
  simulator,
  connected,
  mode,
}: {
  viewMode: string
  offline?: boolean
  simulator?: boolean
  connected?: boolean
  mode?: string | null
}) => ({
  visible: viewMode === 'playback' && !offline && !simulator && Boolean(connected),
  value: mode || 'off',
})
// What the Connection panel shows for the source in use: a printer, the simulator or a loaded file.
export function connectionControls({
  kind,
  offline,
  connected,
  viewMode,
  telemetryAvailable,
  records,
}: {
  kind?: string | null
  offline?: boolean
  connected?: boolean
  viewMode: string
  telemetryAvailable?: boolean
  records: number
}) {
  const identified = !offline && Boolean(connected) && (kind === 'simulator' || kind === 'live_machine')
  const telemetry = offline || (identified && viewMode === 'playback')
  return {
    sourceRow: identified,
    telemetryOption: !identified || Boolean(telemetryAvailable),
    hint: identified && !telemetryAvailable,
    save: telemetry,
    saveEnabled: telemetry && records > 0,
    simulator: identified && kind === 'simulator',
  }
}
// History sent as a stream opens is not replayed. The last step from before it was opened, and whether a later
// one has arrived: only then is the history known to be complete
export function historyEnd(events: ReplayEvent[], until: number) {
  const at = events.findLastIndex((event) => event.time <= until)
  return { event: at >= 0 ? events[at] : null, complete: at < events.length - 1 }
}
// A batch cut short by the sender's limit while the history is still arriving: the rest is on its way, so what
// has come so far is not yet where the printer is
export const historyPending = (batch: Pick<Batch, 'more'>, until: number | null | undefined) =>
  Boolean(batch.more) && until != null
// A view switch keeps an open stream, and what it has delivered, while the connection it runs on is kept
export const streamKept = ({ subscribed, active }: { subscribed?: boolean; active?: boolean }) =>
  Boolean(subscribed && active)
export class TelemetryStream {
  rpc: Rpc
  // Takes a batch in; true asks for the stream to be renewed
  accept: (batch: Batch) => unknown
  error: (error: unknown) => void
  generation = 0
  active = false
  ready?: boolean
  history?: History
  stream?: string | null
  delivery?: number
  acknowledged?: number
  constructor(rpc: Rpc, accept: (batch: Batch) => unknown, error: (error: unknown) => void) {
    this.rpc = rpc
    this.accept = accept
    this.error = error
  }
  async start(history: History = this.history || 'start', checkpoint = false) {
    this.history = history
    const generation = ++this.generation
    this.active = true
    this.ready = false
    this.stream = null
    this.delivery = this.acknowledged = 0
    try {
      const batch = await this.rpc<Batch>('server.mmu.telemetry.subscribe', {
        history: checkpoint ? 'current' : history,
        // The sync controller's updates are sent only to a page that asks: an older one would make a step of each
        sync_feedback: true,
      })
      if (this.active && generation === this.generation) {
        this.ready = true
        await this.receive(batch, generation)
      }
    } catch (error) {
      if (generation === this.generation) {
        this.active = false
        this.error(error)
      }
    }
  }
  async receive(batch: Batch, generation = this.generation): Promise<void> {
    if (!this.active || !this.ready || generation !== this.generation) return
    const ack = () =>
      this.rpc('server.mmu.telemetry.ack', { stream_id: batch.stream_id, delivery_id: batch.delivery_id })
    try {
      // The sender repeats a batch whose acknowledgement is late or lost: never replay it twice
      if (batch.stream_id === this.stream && batch.delivery_id <= (this.delivery ?? NaN)) {
        if (batch.delivery_id <= (this.acknowledged ?? NaN)) await ack()
        return
      }
      this.stream = batch.stream_id
      this.delivery = batch.delivery_id
      const reset = await this.accept(batch)
      if (!this.active || !this.ready || generation !== this.generation) return
      if (reset) return this.start(this.history, true) // Renew at current state, without rereading old history.
      this.acknowledged = batch.delivery_id
      await ack()
    } catch (error) {
      if (generation === this.generation) {
        await this.stop()
        this.error(error)
      }
    }
  }
  async stop(notify = true) {
    const active = this.active
    this.active = false
    this.generation++
    if (active && notify) await this.rpc('server.mmu.telemetry.unsubscribe').catch(() => {})
  }
}

// What the view is doing. Caught up with a stream whose last move has started but not yet reported its outcome,
// it is waiting: the move is drawn once that arrives
export const streamMode = ({
  paused,
  live,
  playing,
  behind,
  offline,
  awaiting,
}: {
  paused?: boolean
  live?: boolean
  playing?: unknown
  behind: number
  offline?: boolean
  awaiting?: boolean
}) =>
  paused || !live
    ? 'paused'
    : playing || behind > 0
      ? 'playing'
      : offline
        ? 'ended'
        : awaiting
          ? 'waiting'
          : 'following'
const STREAM_LABELS = {
  paused: key('Status.Stream.Paused'),
  playing: key('Status.Stream.Playing'),
  ended: key('Status.Stream.EndOfRecording'),
  waiting: key('Status.Stream.Waiting'),
  following: key('Status.Stream.Following'),
}
// What the Telemetry header says of it
export const streamLabel = (stream: Parameters<typeof streamMode>[0]) => t(STREAM_LABELS[streamMode(stream)])

// The address a typed printer URL names, as the connection keeps it; null where it is not one
function printerAddress(text: unknown) {
  const value = String(text || '').trim()
  try {
    return new URL(value.includes('://') ? value : 'http://' + value).href
  } catch {
    return null
  }
}
// Connect has nothing to do while the connection is open to the address in the box: it waits for the address to
// change, or for the connection to go. An address forgotten from those kept is connected to again, which keeps it
export const connectIdle = ({
  offline,
  connected,
  typed,
  url,
  kept,
}: {
  offline?: boolean
  connected?: boolean
  typed?: string | null
  url?: string | null
  kept?: string[]
}) =>
  !offline &&
  Boolean(connected) &&
  printerAddress(typed) !== null &&
  printerAddress(typed) === printerAddress(url) &&
  (!kept || kept.some((address) => printerAddress(address) === printerAddress(typed)))
