/*
 * Happy Hare Console
 * Settings storage
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The settings in use, kept in the browser so the page is right before it connects, and on the printer so
 *       they follow it to another browser
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// The printer's copy wins when the Console connects.
import { normalizeSettings } from './settings.ts'
import { t } from './i18n.ts'
import type { Settings } from './settings.ts'
import type { Rpc } from './transport.ts'

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>
type Report = (message: string) => void
export type SettingsStore = ReturnType<typeof createSettings>

const KEY = 'hh-console-settings',
  URL_KEY = 'hh-console-printer-url'
const NAMESPACE = 'happy_hare_console',
  ITEM = 'settings'
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

export function createSettings(
  storage: Storage,
  { delay = 500, onError = () => {} }: { delay?: number; onError?: Report } = {},
) {
  const read = (key: string) => {
    try {
      return storage.getItem(key)
    } catch {
      return null
    }
  }
  const write = (key: string, value: string) => {
    try {
      storage.setItem(key, value)
    } catch {
      /* not kept */
    }
  }
  let settings: Settings,
    rpc: Rpc | null = null,
    live = () => false,
    timer: ReturnType<typeof setTimeout> | null = null,
    report = onError
  try {
    settings = normalizeSettings(JSON.parse(read(KEY) ?? 'null'))
  } catch {
    settings = normalizeSettings(undefined)
  }
  const watchers: (() => void)[] = []

  function upload() {
    timer = null
    if (!rpc || !live()) return
    const to = rpc
    return to('server.database.post_item', { namespace: NAMESPACE, key: ITEM, value: settings }).catch(
      (error: Error) => {
        // Told once: the browser still has them
        if (rpc === to) {
          rpc = null
          report(t('Errors.SettingsNotSaved', { message: error.message }))
        }
      },
    )
  }
  return {
    get: <K extends keyof Settings>(key: K) => settings[key],
    set<K extends keyof Settings>(key: K, value: Settings[K]) {
      const next = normalizeSettings({ ...settings, [key]: value })
      if (same(next, settings)) return
      settings = next
      write(KEY, JSON.stringify(settings))
      if (rpc && live() && !timer) timer = setTimeout(upload, delay)
    },
    // Called with no argument whenever the printer's copy replaces the browser's
    // Gives back what stops the watching
    watch: (watcher: () => void) => {
      watchers.push(watcher)
      return () => {
        watchers.splice(watchers.indexOf(watcher), 1)
      }
    },
    // The printer's copy is taken where it has one, else it is given the browser's. `connected` says whether the
    // printer can still be written to
    async connect(call: Rpc, connected = () => true) {
      clearTimeout(timer ?? undefined)
      timer = null
      rpc = null
      let remote
      try {
        remote = (await call<{ value?: unknown }>('server.database.get_item', { namespace: NAMESPACE, key: ITEM }))
          .value
      } catch (error) {
        const message = (error as Error).message
        if (!/not found/i.test(message)) return report(t('Errors.SettingsNotRead', { message }))
      }
      rpc = call
      live = connected
      if (!remote || typeof remote !== 'object') return upload()
      const next = normalizeSettings(remote)
      if (same(next, settings)) return
      settings = next
      write(KEY, JSON.stringify(settings))
      watchers.forEach((watcher) => watcher())
    },
    // Where a failure to read or save is told
    errors: (to: Report) => {
      report = to
    },
    get printerUrl(): string | null {
      return read(URL_KEY)
    },
    set printerUrl(url: string) {
      write(URL_KEY, url)
    },
  }
}

const none: Storage = { getItem: () => null, setItem() {} }
let browser = none
try {
  browser = globalThis.localStorage || none
} catch {
  /* storage is off */
}
export const settings = createSettings(browser, { onError: (message) => console.warn(message) })
