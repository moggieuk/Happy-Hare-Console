/*
 * Happy Hare Console
 * JSON-RPC transport
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: JSON-RPC over the printer's websocket: requests, their replies and the addresses they go to
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// The socket and what is awaited on it are held in the store; opening it and what its notifications mean belong to the
// caller.

const RPC_TIMEOUT_MS = 15000

// What was typed in the printer box, as the address to remember
export function printerUrl(text) {
  const value = text.trim()
  const endpoint = new URL(value.includes('://') ? value : 'http://' + value)
  if (!['http:', 'https:', 'ws:', 'wss:'].includes(endpoint.protocol))
    throw Error('Use an HTTP or WebSocket printer URL')
  return endpoint.href
}

// Moonraker's websocket at a printer's address
export function websocketUrl(url) {
  const endpoint = new URL(url)
  endpoint.protocol = endpoint.protocol === 'https:' || endpoint.protocol === 'wss:' ? 'wss:' : 'ws:'
  endpoint.pathname = '/websocket'
  endpoint.search = ''
  endpoint.hash = ''
  return endpoint
}

export function createTransport(store) {
  function rpc(method, params = {}) {
    return new Promise((resolve, reject) => {
      if (store.offline) return reject(Error('Select a live source before changing the printer'))
      if (!store.socketOpen) return reject(Error('Console disconnected'))
      const id = ++store.serial
      // A lost reply must not hold the console forever; only G-code is allowed to take as long as it takes.
      const timer =
        method === 'printer.gcode.script'
          ? null
          : setTimeout(() => {
              if (store.pending.delete(id)) reject(Error(`${method} timed out`))
            }, RPC_TIMEOUT_MS)
      const done = (settle) => (value) => {
        clearTimeout(timer)
        settle(value)
      }
      store.pending.set(id, { resolve: done(resolve), reject: done(reject) })
      store.socket.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }))
    })
  }
  // A message that answers a request settles it; anything else is left to the caller
  function settle(data) {
    const waiting = store.pending.get(data.id)
    if (!waiting) return false
    store.pending.delete(data.id)
    if (data.error) waiting.reject(Error(data.error.message))
    else waiting.resolve(data.result)
    return true
  }
  // Nothing sent before now will be answered
  function abandon(reason) {
    store.pending.forEach((waiting) => waiting.reject(Error(reason)))
    store.pending.clear()
  }
  return { rpc, settle, abandon }
}
