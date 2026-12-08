/*
 * Happy Hare Console
 * G-code commands
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: G-code sent from this page
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// A command sent from here is watched: a view paused in the recording goes back to the stream. Commands from elsewhere
// never move a paused view. `page.sending(script)` is told before it goes, `page.failed(message)` if the printer
// refuses it.
import type { Store } from './store.ts'
import type { Rpc } from './transport.ts'

interface Parts {
  rpc: Rpc
  history: { add(script: string): void }
  followLive(): void
  page: { sending(script: string): void; failed(message: string): void; draw(): void }
}
export function createCommands(store: Store, { rpc, history, followLive, page }: Parts) {
  function send(script: string) {
    if (store.viewMode === 'playback') followLive()
    page.sending(script)
    // Not under the busy lock: a second command (a pause, an emergency stop) must go through while the first runs.
    rpc('printer.gcode.script', { script }).catch((error: Error) => page.failed(error.message))
    if (store.socketOpen) history.add(script)
    page.draw()
  }
  return { send }
}
