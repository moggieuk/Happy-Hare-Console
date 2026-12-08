/* Copyright (C) 2022-2026 Paul Morgan. GPLv3. */
// G-code sent from this page. A command sent from here is watched: a view paused in the recording goes back to the
// stream. Commands from elsewhere never move a paused view. `page.sending(script)` is told before it goes,
// `page.failed(message)` if the printer refuses it.
export function createCommands(store, { rpc, history, followLive, page }) {
  function send(script) {
    if (store.viewMode === 'playback') followLive()
    page.sending(script)
    // Not under the busy lock: a second command (a pause, an emergency stop) must go through while the first runs.
    rpc('printer.gcode.script', { script }).catch((error) => page.failed(error.message))
    if (store.socketOpen) history.add(script)
    page.draw()
  }
  return { send }
}
