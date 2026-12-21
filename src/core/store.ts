/*
 * Happy Hare Console
 * Engine store
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Everything the app knows, in one object: the fields, what is worked out from them, and the resets
 *       several places share
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// No page access, so a view can be handed it (or watch it) instead of sharing module variables.
import { LiveState } from './live-state.ts'
import { StatusLog } from './status-log.ts'
import { TelemetryReplay } from './telemetry.ts'
import { StatusReplay } from './status-replay.ts'
import type { EditorParameter } from './editor.ts'
import type { ActionProgress, HeldOffcut, Motion } from './live-action.ts'
import type { PauseMemory } from './pause-status.ts'
import type { scanMove } from './steps.ts'
import type { LiveScene, PrinterObjects, ReplayEvent, TelemetryRecord } from './types.ts'

// The socket, as far as it is used: a test hands in its own
export type Socket = Pick<WebSocket, 'readyState' | 'send' | 'close' | 'onopen' | 'onmessage' | 'onclose'>
// A request sent and not yet answered
interface Waiting {
  resolve(value: unknown): void
  reject(error: Error): void
}
// What the source says it is and offers
export interface Setup {
  connection_kind?: string
  units?: string[]
  parameters?: EditorParameter[]
  macro_parameters?: EditorParameter[]
  // The simulator's profiles, and the one it is running
  profiles?: { name: string; description: string }[]
  profile?: string
  // How much of each move's real duration the simulator spends: 0 is instant, 1 real time
  realtime?: number
  [field: string]: unknown
}
// The step of a recording being played
export interface Playing {
  event: ReplayEvent
  start: number
  selectionGrip?: boolean
  reverse?: boolean
  targetSeq?: number
  fraction?: number
  scan?: ReturnType<typeof scanMove>
}
interface Fields {
  // Connection
  socket: Socket | null
  reconnectTimer: ReturnType<typeof setTimeout> | null
  connectionGeneration: number
  serial: number
  pending: Map<number, Waiting>
  busy: boolean
  connectionUrl: string
  refused: boolean
  setup: Setup | null // What the simulator offers, or the machine built from a printer's status
  setupRequest: number
  telemetryAvailable: boolean
  unit: number // The unit whose parameters the editor lists, by index
  // Which source is shown
  viewMode: 'live' | 'playback'
  modeChosen: boolean
  viewGeneration: number
  offline: boolean
  // Live status subscription
  liveState: LiveState
  replay: StatusReplay
  statusLog: StatusLog
  liveWarnings: Map<string, number>
  subscriptionGeneration: number
  liveSubscribed: boolean
  liveLatest: LiveScene | null
  liveReceived: number
  statusSensors: Record<string, boolean | null> | null
  statusRecordMode: string | null
  unitObjects: PrinterObjects
  unitObjectsChanged: (() => void) | null
  overlayCache: { key: string; state: LiveScene | null }
  sensorsSwitched: { at: string; sensors: Record<string, boolean> }
  // The Live view's move from one status to the next, and the reported action shown as motion
  liveTarget: LiveScene | null
  liveFrom: LiveScene | null
  liveStart: number
  liveMoved: number | null
  liveDuration: number
  liveSettled: boolean
  liveAction: ActionProgress | null
  liveMotion: Motion | null
  liveMotionAt: number | null
  liveOffcut: HeldOffcut | null
  // Alerts
  pauseMemory: PauseMemory | null
  pauseShown: boolean
  noteSince: number | null
  noteSource: 'live' | 'playback' | null
  alertArguments: [string[], string | null] | null
  // Telemetry: the records, their replay and the steps made from them
  sourceRecords: TelemetryRecord[]
  sourceReplay: TelemetryReplay
  rawEvents: ReplayEvent[]
  events: ReplayEvent[]
  session: string | null
  parameterGate: string | null
  historyUntil: number | null
  historyPending: boolean
  // Playback position and animation
  live: boolean
  cursor: number
  displayed: LiveScene | null
  playing: Playing | null
  played: number
  paused: boolean
  pauseAfterStep: boolean
  holdAtEnd: boolean
  replayingHistory: boolean
  sensorPulse: { sensor: string; reverse: boolean; start: number } | null
  nextStepAt: number
  sceneDirty: boolean
}
export interface Store extends Fields {
  readonly socketOpen: boolean
  readonly connected: boolean
  readonly simulator: boolean
  readonly identified: boolean
  readonly currentIndex: number
  readonly atLatest: boolean
  resetStatus(): void
  stopMotion(): void
  clearTelemetry(): void
}

const fields = (): Fields => ({
  socket: null,
  reconnectTimer: null,
  connectionGeneration: 0,
  serial: 0,
  pending: new Map(),
  busy: false,
  connectionUrl: '',
  refused: false,
  setup: null,
  setupRequest: 0,
  telemetryAvailable: false,
  unit: 0,
  viewMode: 'live',
  modeChosen: false,
  viewGeneration: 0,
  offline: false,
  liveState: new LiveState(),
  replay: new StatusReplay(),
  statusLog: new StatusLog(),
  liveWarnings: new Map(),
  subscriptionGeneration: 0,
  liveSubscribed: false,
  liveLatest: null,
  liveReceived: 0,
  statusSensors: null,
  statusRecordMode: null,
  unitObjects: {},
  unitObjectsChanged: null,
  overlayCache: { key: '', state: null },
  sensorsSwitched: { at: '', sensors: {} },
  liveTarget: null,
  liveFrom: null,
  liveStart: 0,
  liveMoved: null,
  liveDuration: 1,
  liveSettled: false,
  liveAction: null,
  liveMotion: null,
  liveMotionAt: null,
  liveOffcut: null,
  pauseMemory: null,
  pauseShown: false,
  noteSince: null,
  noteSource: null,
  alertArguments: null,
  sourceRecords: [],
  sourceReplay: new TelemetryReplay(),
  rawEvents: [],
  events: [],
  session: null,
  parameterGate: null,
  historyUntil: null,
  historyPending: false,
  live: true,
  cursor: 0,
  displayed: null,
  playing: null,
  played: 0,
  paused: false,
  pauseAfterStep: false,
  holdAtEnd: false,
  replayingHistory: false,
  sensorPulse: null,
  nextStepAt: 0,
  sceneDirty: false,
})

const derived: PropertyDescriptorMap & ThisType<Store> = {
  socketOpen: {
    get() {
      return this.socket?.readyState === 1
    },
  },
  // A loaded recording is shown with the socket still open behind it
  connected: {
    get() {
      return !this.offline && this.socketOpen
    },
  },
  simulator: {
    get() {
      return this.setup?.connection_kind === 'simulator'
    },
  },
  // The source has said what it is: the simulator or a printer
  identified: {
    get() {
      return ['simulator', 'live_machine'].includes(this.setup?.connection_kind ?? '')
    },
  },
  // The step shown, as its place among the steps
  currentIndex: {
    get() {
      return this.live
        ? Math.max(
            0,
            this.events.findIndex((e) => e.seq === (this.playing?.event.seq || this.played)),
          )
        : this.cursor
    },
  },
  // Showing the newest state there is, with nothing left to play
  atLatest: {
    get() {
      return (
        this.viewMode === 'live' ||
        (this.live && !this.paused && !this.playing && this.played >= (this.events.at(-1)?.seq ?? NaN))
      )
    },
  },
}

const actions: Pick<Store, 'resetStatus' | 'stopMotion' | 'clearTelemetry'> & ThisType<Store> = {
  // What a status subscription has built up, when the subscription it came from is gone
  resetStatus() {
    this.liveState = new LiveState()
    this.liveLatest = null
    this.statusSensors = null
    this.statusRecordMode = null
    this.unitObjects = {}
  },
  stopMotion() {
    this.playing = null
    this.sensorPulse = null
  },
  clearTelemetry() {
    this.events = []
    this.rawEvents = []
    this.sourceRecords = []
    this.sourceReplay = new TelemetryReplay()
  },
}

export function createStore(initial: Partial<Fields> = {}) {
  return Object.defineProperties(Object.assign(fields(), actions, initial), derived) as Store
}
