/*
 * Happy Hare Console
 * Printer connection
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The connection to a printer: its socket opened, kept and retried, and the source behind it identified
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// What each stage shows is the page's, handed in:
//   connecting()         a socket is about to be opened
//   opened()             it is open, and nothing is known of the source yet
//   notified(method, params)   a message that answers no request
//   closed()             it has gone; unless refused it is retried
//   refused(problem)     the source cannot be used
//   identified(probe)    what the source is, to be shown before anything is asked of it
//   start()              the source is ready for a view
import { websocketUrl } from './transport.js'
import { detectConnection, telemetryAvailable, versionProblem } from './simulator.js'

const RETRY_MS = 1500

export function createConnection(store, transport, { settings, page, socket = (url) => new WebSocket(url) }) {
  const { rpc } = transport

  function connect() {
    store.refused = false
    page.connecting()
    const generation = ++store.connectionGeneration
    const current = () => generation === store.connectionGeneration
    store.socket = socket(websocketUrl(store.connectionUrl))
    store.socket.onopen = () => {
      if (!current()) return
      store.setup = null
      store.liveSubscribed = false
      if (!store.offline) store.resetStatus() // A loaded recording keeps what it was loaded with
      page.opened()
    }
    store.socket.onmessage = (e) => {
      if (!current() || store.offline) return
      const data = JSON.parse(e.data)
      if (!transport.settle(data)) page.notified(data.method, data.params)
    }
    store.socket.onclose = () => {
      if (!current()) return
      store.subscriptionGeneration++
      store.liveSubscribed = false
      if (!store.offline) {
        store.statusSensors = null
        store.statusRecordMode = null
        store.unitObjects = {}
        if (store.liveTarget) {
          store.liveTarget.homing = null
          store.liveTarget.espoolers = {}
        }
        if (store.viewMode === 'live' && store.displayed) store.displayed.espoolers = {}
      }
      page.closed()
      transport.abandon('Console disconnected')
      if (!store.refused) store.reconnectTimer = setTimeout(connect, RETRY_MS)
    }
  }

  // An unusable source is dropped and not retried: connecting again tries it afresh
  function refuse(problem) {
    store.refused = true
    store.socket.close()
    page.refused(problem)
  }

  // Another printer, or the same one again: what was known of the last is dropped
  function reconnect(url) {
    store.connectionUrl = url
    clearTimeout(store.reconnectTimer)
    store.connectionGeneration++
    store.subscriptionGeneration++
    store.socket?.close()
    transport.abandon('Connection changed')
    store.modeChosen = false
    store.offline = false
    store.viewMode = 'live'
    store.liveTarget = null
    store.displayed = null
    store.stopMotion()
    store.clearTelemetry()
    connect()
  }

  async function identify() {
    const generation = store.connectionGeneration
    const current = () => generation === store.connectionGeneration && store.socketOpen
    const probe = await detectConnection(rpc, store.unit)
    if (!current()) return
    const problem = await versionProblem(rpc)
    if (!current()) return
    if (problem) return refuse(problem)
    settings.printerUrl = store.connectionUrl
    await settings.connect(rpc, () => store.connected && generation === store.connectionGeneration)
    if (!current()) return
    store.telemetryAvailable = await telemetryAvailable(rpc, probe.connection_kind)
    if (!current()) return
    await page.identified(probe)
    if (generation !== store.connectionGeneration || store.offline) return
    await page.start()
  }

  return { connect, refuse, reconnect, identify }
}
