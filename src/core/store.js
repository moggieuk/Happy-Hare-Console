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

const fields = () => ({
  // Connection
  socket: null,
  reconnectTimer: null,
  connectionGeneration: 0,
  serial: 0,
  pending: new Map(),
  busy: false,
  connectionUrl: '',
  refused: false,
  setup: null, // What the simulator offers, or the machine built from a printer's status
  setupRequest: 0,
  telemetryAvailable: false,
  unit: 0, // The unit whose parameters the editor lists, by index
  // Which source is shown
  viewMode: 'live',
  modeChosen: false,
  viewGeneration: 0,
  offline: false,
  // Live status subscription
  liveState: new LiveState(),
  replay: null,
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
  // The Live view's move from one status to the next, and the reported action shown as motion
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
  // Alerts
  pauseMemory: null,
  pauseShown: false,
  noteSince: null,
  alertArguments: null,
  // Telemetry: the records, their replay and the steps made from them
  sourceRecords: [],
  sourceReplay: new TelemetryReplay(),
  rawEvents: [],
  events: [],
  session: null,
  parameterGate: null,
  historyUntil: null,
  historyPending: false,
  // Playback position and animation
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

const derived = {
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
      return ['simulator', 'live_machine'].includes(this.setup?.connection_kind)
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
        (this.live && !this.paused && !this.playing && this.played >= this.events.at(-1)?.seq)
      )
    },
  },
}

const actions = {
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

export function createStore(initial = {}) {
  return Object.defineProperties(Object.assign(fields(), actions, initial), derived)
}
