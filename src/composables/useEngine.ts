/*
 * Happy Hare Console
 * Engine access
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: What a panel may ask of the session: it is made once the page is up, so panels reach for it when they
 *       act
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import type { Store } from '../core/store.ts'
import type { Move } from '../core/toolhead-map.ts'
import type { Rpc } from '../core/transport.ts'

export interface Engine {
  // The engine's own state: read when drawing, never made reactive
  store: Store
  rpc: Rpc
  // Asks for another frame
  redraw(): void
  // The animation clock, in milliseconds
  now(): number
  toolheadTrail(): { path: Move[] }
  connect(url: string): void
  loadRecording(file: File | null | undefined): Promise<void>
  changeView(mode: string): void
  setRecordMode(mode: string): Promise<boolean>
  restartProfile(profile: string): void
  loadConfig(files: File[]): void
  press(control: string): void
  arrowSteps(key: string): boolean
  send(script: string): void
  history: { navigate(step: number, typed: string): string }
  toggleSensor(name: string, enable: boolean): void
  setSensor(name: string, change: { triggered?: boolean; enabled?: boolean }): void
  setRealtime(factor: number): void
  selectUnit(unit: number): void
  chooseUnit(unit: number): void
  refreshEditor(): Promise<void>
  applyParameter(parameter: object, value: string): void
  seek(index: number): void
  seekStep(seq: number): void
  seekStatus(seq: number): void
  seekStatusIndex(index: number): void
  saveTelemetry(): void
  saveStatus(): void
}
let current: Engine | null = null
export function setEngine(engine: Engine) {
  current = engine
}
export function engine(): Engine {
  if (!current) throw Error('The page is not up yet')
  return current
}
