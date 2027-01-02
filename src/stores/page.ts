/*
 * Happy Hare Console
 * Page store
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: What the panels show of the session that is not in a frame: the connection and its source, what is being
 *       told to the user, and the alert boxes
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// The engine's own store is not reactive; `sync` copies what the panels need.
import { defineStore } from 'pinia'
import { t } from '../core/i18n.ts'
import type { AlertBox } from '../core/alerts.ts'
import type { FileSummary } from '../core/file-summary.ts'
import type { Setup, Store } from '../core/store.ts'

interface Told {
  text: string
  error: boolean
}
type Profile = NonNullable<Setup['profiles']>[number]
// What waits on the answer to whether a file is loaded
let fileAnswer: ((load: boolean) => void) | null = null
const box = (): AlertBox => ({ hidden: true, leaving: false, order: 0, text: '' })

export const usePage = defineStore('page', {
  state: () => ({
    ready: false,
    viewMode: 'live' as 'live' | 'playback',
    offline: false,
    connected: false,
    simulator: false,
    identified: false,
    busy: false,
    live: false,
    // The view is paused on a moment of the connected printer
    paused: false,
    // The printer is in the middle of an MMU action
    operating: false,
    kind: null as string | null,
    telemetryAvailable: false,
    records: 0,
    recordMode: null as string | null,
    connectionUrl: '',
    // Addresses connected to before, latest first
    urls: [] as string[],
    connectionError: '',
    recordingName: '',
    // What a file about to be loaded holds, until it is accepted or turned down
    fileSummary: null as FileSummary | null,
    // Why a file was not loaded, until that is closed
    fileError: '',
    profiles: [] as Profile[],
    profile: '',
    running: '',
    realtime: 1,
    simulatorMessage: { text: '', error: false } as Told,
    message: { text: '', error: false } as Told,
    pauseLocked: false,
    // The two status lines above the scene
    modeText: t('Status.Live'),
    // What a played step is of, drawn smaller after the first
    modeDetail: '',
    positionText: '',
    alerts: { error: box(), notice: box(), warning: box() } as Record<string, AlertBox>,
  }),
  getters: {
    // An MMU command can be sent: the page shows the printer as it is now or is paused, and the printer is idle
    commandable: (state) => (state.live || state.paused) && !state.operating,
  },
  actions: {
    // The mode line, and after it what a played step is of
    showMode(text: string, detail = '') {
      this.modeText = text
      this.modeDetail = detail
    },
    // Asks whether to load a file, given what it holds: true if so
    confirmFile(summary: FileSummary): Promise<boolean> {
      // One asked for while another waits takes its place
      fileAnswer?.(false)
      this.fileSummary = summary
      return new Promise((resolve) => (fileAnswer = resolve))
    },
    // Answered once: the dialog's own close event comes after the press, and also when Escape closes it
    answerFile(load: boolean) {
      const answer = fileAnswer
      fileAnswer = null
      this.fileSummary = null
      answer?.(load)
    },
    sync(store: Store) {
      this.ready = true
      this.viewMode = store.viewMode
      this.offline = Boolean(store.offline)
      this.connected = Boolean(store.socketOpen)
      this.simulator = Boolean(store.simulator)
      this.identified = Boolean(store.identified)
      this.kind = store.setup?.connection_kind ?? null
      this.telemetryAvailable = Boolean(store.telemetryAvailable)
      this.records = store.sourceRecords?.length || 0
      this.recordMode = store.statusRecordMode ?? null
      this.connectionUrl = store.connectionUrl
    },
    // The simulator's setup has been read: its profiles, and the one it is running
    setupRead(setup: Setup) {
      this.profiles = setup.profiles || []
      this.profile = this.profiles.some((profile) => profile.name === setup.profile) ? (setup.profile ?? '') : '' // An uploaded configuration is none of them
      this.running =
        String(setup.profile || '')
          .split('/')
          .at(-1) ?? ''
      this.realtime = typeof setup.realtime === 'number' ? setup.realtime : 1
    },
  },
})
