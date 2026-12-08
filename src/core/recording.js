/*
 * Happy Hare Console
 * Recording files
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: A recording loaded from a file: telemetry, or a saved status capture
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { TelemetryReplay, parseRecords, checkTelemetry } from './telemetry.ts'
import { visibleSteps } from './steps.ts'
import { LiveState } from './live-state.js'
import { StatusLog, isStatusCapture, mergeStatus } from './status-log.js'
import { motorsFrom } from './session.js'

export const RECORDING_LIMIT = 32 * 1024 * 1024

// A saved status capture: the same steps, rebuilt from the updates as a subscription would have
function statusCapture(log) {
  const liveState = new LiveState(),
    objects = {}
  liveState.seed(log.config)
  liveState.restore(log.start)
  let previous = null
  const steps = log.records.map(({ status, eventtime }) => {
    mergeStatus(objects, status)
    const state = liveState.accept(status, eventtime)
    if (state) {
      state.motors = motorsFrom(previous, state)
      previous = state
    }
    return { status, eventtime, state, memory: liveState.memory() }
  })
  if (!previous) throw Error('This status capture holds no MMU status to show')
  return { liveState, objects, steps, last: previous, config: log.config, start: log.start }
}

// A file's text, checked completely before anything shown is replaced
export function readRecording(text) {
  const records = parseRecords(text)
  const capture = isStatusCapture(records) ? statusCapture(StatusLog.parse(records)) : null
  const replay = new TelemetryReplay()
  if (!capture) replay.accept(checkTelemetry(records))
  return { records, capture, replay }
}

// The store turned to the recording, offline. `abandon()` drops the requests still waiting on the printer
export function showRecording(store, { records, capture, replay }, abandon) {
  store.modeChosen = true
  store.viewMode = capture ? 'live' : 'playback'
  store.offline = true
  store.historyPending = false
  store.subscriptionGeneration++
  store.liveSubscribed = false
  store.liveTarget = null
  store.liveFrom = null
  abandon()
  store.sourceReplay = replay
  store.sourceRecords = capture ? [] : records
  store.rawEvents = replay.events
  store.events = visibleSteps(store.rawEvents)
  store.session = capture ? 'subscription' : replay.session
  store.live = Boolean(capture)
  store.paused = !capture
  store.cursor = 0
  store.stopMotion()
  store.pauseAfterStep = false
  store.displayed = null
}
