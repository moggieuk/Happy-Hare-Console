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
import { t } from './i18n.ts'
import type { Store } from './store.ts'

const RPC_TIMEOUT_MS = 15000
// A request to the printer: the caller says what it expects back
export type Rpc = <T = unknown>(method: string, params?: object) => Promise<T>
// A message from the socket: the answer to a request, or a notification
export interface Message {
  id?: number
  result?: unknown
  error?: { message: string }
  method?: string
  params?: unknown[]
}
export type Transport = ReturnType<typeof createTransport>
// A request the Console gave up on, as against one the printer refused. `reason` says why: nothing is selected to
// ask, the connection has gone or changed, or no answer came in time
export class RpcError extends Error {
  reason: 'offline' | 'disconnected' | 'timeout'
  constructor(message: string, reason: RpcError['reason']) {
    super(message)
    this.reason = reason
  }
}

// What was typed in the printer box, as the address to remember
export function printerUrl(text: string) {
  const value = text.trim()
  const endpoint = new URL(value.includes('://') ? value : 'http://' + value)
  if (!['http:', 'https:', 'ws:', 'wss:'].includes(endpoint.protocol)) throw Error(t('Errors.PrinterUrl'))
  return endpoint.href
}

// Moonraker's websocket at a printer's address
export function websocketUrl(url: string) {
  const endpoint = new URL(url)
  endpoint.protocol = endpoint.protocol === 'https:' || endpoint.protocol === 'wss:' ? 'wss:' : 'ws:'
  endpoint.pathname = '/websocket'
  endpoint.search = ''
  endpoint.hash = ''
  return endpoint
}

export function createTransport(store: Store) {
  const rpc: Rpc = <T>(method: string, params: object = {}) =>
    new Promise<T>((resolve, reject) => {
      const socket = store.socket
      if (store.offline) return reject(new RpcError(t('Errors.Offline'), 'offline'))
      if (!socket || !store.socketOpen) return reject(new RpcError(t('Errors.Disconnected'), 'disconnected'))
      const id = ++store.serial
      // A lost reply must not hold the console forever; only G-code is allowed to take as long as it takes.
      const timer =
        method === 'printer.gcode.script'
          ? null
          : setTimeout(() => {
              if (store.pending.delete(id)) reject(new RpcError(t('Errors.TimedOut', { method }), 'timeout'))
            }, RPC_TIMEOUT_MS)
      const done =
        <V>(settle: (value: V) => void) =>
        (value: V) => {
          clearTimeout(timer ?? undefined)
          settle(value)
        }
      const refuse = done(reject)
      store.pending.set(id, { resolve: done((value: unknown) => resolve(value as T)), reject: refuse })
      try {
        socket.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }))
      } catch (error) {
        store.pending.delete(id)
        refuse(error)
      }
    })
  // A message that answers a request settles it; anything else is left to the caller
  function settle(data: Message) {
    const waiting = store.pending.get(data.id ?? NaN)
    if (!waiting) return false
    store.pending.delete(data.id ?? NaN)
    if (data.error) waiting.reject(Error(data.error.message))
    else waiting.resolve(data.result)
    return true
  }
  // Nothing sent before now will be answered
  function abandon(reason: string) {
    store.pending.forEach((waiting) => waiting.reject(new RpcError(reason, 'disconnected')))
    store.pending.clear()
  }
  return { rpc, settle, abandon }
}
