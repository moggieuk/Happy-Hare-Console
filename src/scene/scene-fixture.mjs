/*
 * Happy Hare Console
 * Scene fixture
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: A recorded fixture as the store a test draws from, and the settings the scene's tests draw it with
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import fs from 'node:fs'
import { createStore } from '../core/store.ts'
import { TelemetryReplay } from '../core/telemetry.ts'
import { visibleSteps } from '../core/steps.ts'

export const SETTINGS = {
  spoolSpacing: 25,
  spoolAngle: 77,
  spoolStyle: 'cardboard-windowed',
  spoolRealism: true,
  unitLogos: true,
  unitNames: true,
  toolNumbers: true,
  dark: true,
  width: 850,
  reducedMotion: false,
  heatingPreview: false,
  previewGateCount: 0,
  nozzleDiameter: 0.4,
  scaleBoundaries: false,
}

export function recordedStore(fixture) {
  const records = JSON.parse(fs.readFileSync(new URL(`../fixtures/${fixture}.json`, import.meta.url)))
  const replay = new TelemetryReplay()
  replay.accept(records)
  return createStore({
    viewMode: 'playback',
    offline: true,
    live: false,
    paused: true,
    sourceReplay: replay,
    sourceRecords: records,
    rawEvents: replay.events,
    events: visibleSteps(replay.events),
    session: replay.session,
  })
}
