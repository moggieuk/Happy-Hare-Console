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
import { normalizeSettings } from './settings.js'

const KEY = 'hh-console-settings',
  URL_KEY = 'hh-console-printer-url'
const NAMESPACE = 'happy_hare_console',
  ITEM = 'settings'
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

export function createSettings(storage, { delay = 500, onError = () => {} } = {}) {
  const read = (key) => {
    try {
      return storage.getItem(key)
    } catch {
      return null
    }
  }
  const write = (key, value) => {
    try {
      storage.setItem(key, value)
    } catch {
      /* not kept */
    }
  }
  let settings,
    rpc = null,
    live = () => false,
    timer = null,
    report = onError
  try {
    settings = normalizeSettings(JSON.parse(read(KEY)))
  } catch {
    settings = normalizeSettings()
  }
  const watchers = []

  function upload() {
    timer = null
    if (!rpc || !live()) return
    const to = rpc
    return to('server.database.post_item', { namespace: NAMESPACE, key: ITEM, value: settings }).catch((error) => {
      // Told once: the browser still has them
      if (rpc === to) {
        rpc = null
        report(`Settings are not being saved on the printer: ${error.message}`)
      }
    })
  }
  return {
    get: (key) => settings[key],
    set(key, value) {
      const next = normalizeSettings({ ...settings, [key]: value })
      if (same(next, settings)) return
      settings = next
      write(KEY, JSON.stringify(settings))
      if (rpc && live() && !timer) timer = setTimeout(upload, delay)
    },
    // Called with no argument whenever the printer's copy replaces the browser's
    // Gives back what stops the watching
    watch: (watcher) => {
      watchers.push(watcher)
      return () => {
        watchers.splice(watchers.indexOf(watcher), 1)
      }
    },
    // The printer's copy is taken where it has one, else it is given the browser's. `connected` says whether the
    // printer can still be written to
    async connect(call, connected = () => true) {
      clearTimeout(timer)
      timer = null
      rpc = null
      let remote
      try {
        remote = (await call('server.database.get_item', { namespace: NAMESPACE, key: ITEM })).value
      } catch (error) {
        if (!/not found/i.test(error.message))
          return report(`Settings were not read from the printer: ${error.message}`)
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
    errors: (to) => {
      report = to
    },
    get printerUrl() {
      return read(URL_KEY)
    },
    set printerUrl(url) {
      write(URL_KEY, url)
    },
  }
}

const none = { getItem: () => null, setItem() {}, key: () => null, length: 0 }
let browser = none
try {
  browser = globalThis.localStorage || none
} catch {
  /* storage is off */
}
export const settings = createSettings(browser, { onError: (message) => console.warn(message) })
