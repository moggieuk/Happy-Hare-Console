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
import { websocketUrl } from './transport.ts'
import { t } from './i18n.ts'
import { detectConnection, telemetryAvailable, versionProblem } from './simulator.ts'
import type { SettingsStore } from './settings-store.ts'
import type { Setup, Socket, Store } from './store.ts'
import type { Message, Transport } from './transport.ts'

const RETRY_MS = 1500

interface Page {
  connecting(): void
  opened(): void
  notified(method: string | undefined, params: unknown[] | undefined): void
  closed(): void
  refused(problem: string): void
  identified(probe: Setup): unknown
  start(): unknown
}
interface Parts {
  settings: Pick<SettingsStore, 'printerUrl' | 'connect'>
  page: Page
  socket?: (url: URL) => Socket
}
export function createConnection(
  store: Store,
  transport: Transport,
  { settings, page, socket = (url) => new WebSocket(url) }: Parts,
) {
  const { rpc } = transport

  function connect() {
    store.refused = false
    page.connecting()
    const generation = ++store.connectionGeneration
    const current = () => generation === store.connectionGeneration
    const opened = (store.socket = socket(websocketUrl(store.connectionUrl)))
    opened.onopen = () => {
      if (!current()) return
      store.setup = null
      store.liveSubscribed = false
      if (!store.offline) store.resetStatus() // A loaded recording keeps what it was loaded with
      page.opened()
    }
    opened.onmessage = (e) => {
      if (!current() || store.offline) return
      let data: Message
      try {
        data = JSON.parse(e.data)
      } catch {
        return
      }
      if (!transport.settle(data)) page.notified(data.method, data.params)
    }
    opened.onclose = () => {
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
      transport.abandon(t('Errors.Disconnected'))
      if (!store.refused) store.reconnectTimer = setTimeout(connect, RETRY_MS)
    }
  }

  // An unusable source is dropped and not retried: connecting again tries it afresh
  function refuse(problem: string) {
    store.refused = true
    store.socket?.close()
    page.refused(problem)
  }

  // Another printer, or the same one again: what was known of the last is dropped
  function reconnect(url: string) {
    store.connectionUrl = url
    clearTimeout(store.reconnectTimer ?? undefined)
    store.connectionGeneration++
    store.subscriptionGeneration++
    store.socket?.close()
    transport.abandon(t('Errors.ConnectionChanged'))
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
