/*
 * Happy Hare Console
 * Tests: settings
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for settings.ts
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULTS, normalizeSettings } from './settings.ts'
import { createSettings } from './settings-store.ts'

// A browser's storage, and a printer's database that answers as Moonraker does
function storage(items = {}) {
  return {
    items,
    getItem: (key) => items[key] ?? null,
    setItem(key, value) {
      items[key] = String(value)
    },
    key: (i) => Object.keys(items)[i] ?? null,
    get length() {
      return Object.keys(items).length
    },
  }
}
function printer(saved) {
  const database = { value: saved, writes: 0 }
  database.rpc = async (method, { value }) => {
    if (method === 'server.database.post_item') {
      database.value = value
      database.writes++
      return { value }
    }
    if (database.value === undefined) throw Error("Namespace 'happy_hare_console' not found")
    return { value: database.value }
  }
  return database
}
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

test('saved settings are made whole: a bad value is the usual one and an unknown one is dropped', () => {
  assert.deepEqual(normalizeSettings(null), DEFAULTS)
  const settings = normalizeSettings({
    theme: 'light',
    spoolAngle: 200,
    bowdenSpeed: 2,
    purgeSpeed: 3,
    unitNames: 'no',
    extra: 1,
    collapsed: { Console: true, Trace: 'yes' },
    layout: { side: ['sensors'], main: [{ id: 'console', half: true }, { id: 'gone' }] },
  })
  assert.deepEqual(
    [settings.theme, settings.spoolAngle, settings.bowdenSpeed, settings.purgeSpeed, settings.unitNames],
    ['light', 77, 2, 4, true],
  )
  assert.equal('extra' in settings, false)
  assert.deepEqual(settings.collapsed, { Console: true })
  assert.equal(settings.layout.side[0], 'sensors')
  assert.deepEqual(settings.layout.main[0], { id: 'console', half: true })
  assert.equal(
    settings.layout.main.some((tile) => tile.id === 'gone'),
    false,
  )
})

test("the printer's copy wins on connect, and a printer with none is given the browser's", async () => {
  const browser = storage({ 'hh-console-settings': JSON.stringify({ theme: 'light', spoolAngle: 80 }) })
  const settings = createSettings(browser, { delay: 1 })
  let told = 0
  settings.watch(() => told++)
  const has = printer({ theme: 'dark', spoolAngle: 70, bowdenSpeed: 4 })
  await settings.connect(has.rpc)
  assert.deepEqual(
    [settings.get('theme'), settings.get('spoolAngle'), settings.get('bowdenSpeed'), told, has.writes],
    ['dark', 70, 4, 1, 0],
  )
  assert.equal(JSON.parse(browser.items['hh-console-settings']).spoolAngle, 70)

  const empty = printer()
  await settings.connect(empty.rpc)
  assert.deepEqual([empty.writes, empty.value.spoolAngle, told], [1, 70, 1])
})

test('changes are saved in the browser at once and on the printer together, after a moment', async () => {
  const browser = storage(),
    database = printer(DEFAULTS)
  const settings = createSettings(browser, { delay: 5 })
  await settings.connect(database.rpc)
  for (const angle of [70, 71, 72]) settings.set('spoolAngle', angle)
  settings.set('spoolAngle', 72)
  assert.equal(JSON.parse(browser.items['hh-console-settings']).spoolAngle, 72)
  assert.equal(database.writes, 0)
  await pause(20)
  assert.deepEqual([database.writes, database.value.spoolAngle], [1, 72])
})

test('a change made with no printer to write to stays in the browser', async () => {
  const browser = storage(),
    database = printer(DEFAULTS)
  const settings = createSettings(browser, { delay: 1 })
  settings.set('theme', 'light')
  let connected = true
  await settings.connect(database.rpc, () => connected)
  assert.equal(settings.get('theme'), 'dark')
  connected = false
  settings.set('theme', 'light')
  await pause(10)
  assert.deepEqual([database.writes, settings.get('theme')], [0, 'light'])
})

test('a printer that cannot be read leaves the browser its settings, and says so once', async () => {
  const errors = []
  const settings = createSettings(storage({ 'hh-console-settings': JSON.stringify({ theme: 'light' }) }), {
    delay: 1,
    onError: (text) => errors.push(text),
  })
  let calls = 0
  await settings.connect(async () => {
    calls++
    throw Error('server.database.get_item timed out')
  })
  settings.set('spoolAngle', 70)
  await pause(10)
  assert.deepEqual([settings.get('theme'), calls, errors.length], ['light', 1, 1])
})

test('the printer address is remembered by the browser alone', async () => {
  const browser = storage(),
    database = printer()
  const settings = createSettings(browser, { delay: 1 })
  assert.equal(settings.printerUrl, null)
  settings.printerUrl = 'http://printer:7125/'
  await settings.connect(database.rpc)
  assert.equal(settings.printerUrl, 'http://printer:7125/')
  assert.equal(JSON.stringify(database.value).includes('printer:7125'), false)
})

test('addresses connected to are kept latest first, and one can be forgotten', () => {
  const browser = storage()
  let settings = createSettings(browser)
  settings.printerUrl = 'http://printer:7125/'
  assert.deepEqual(createSettings(browser).printerUrls, ['http://printer:7125/'])
  settings.printerUrl = 'http://localhost:7125/'
  settings.printerUrl = 'http://printer:7125/'
  settings = createSettings(browser)
  assert.deepEqual(settings.printerUrls, ['http://printer:7125/', 'http://localhost:7125/'])
  for (let i = 0; i < 10; i++) settings.printerUrl = `http://printer${i}:7125/`
  assert.equal(settings.printerUrls.length, 8)
  assert.equal(settings.printerUrls[0], 'http://printer9:7125/')
  settings.forgetUrl('http://printer9:7125/')
  assert.equal(createSettings(browser).printerUrls.includes('http://printer9:7125/'), false)
  assert.equal(settings.printerUrl, 'http://printer9:7125/') // The address in use is not what is forgotten
})

test('a watcher that has been stopped is not told again', async () => {
  const settings = createSettings(storage(), { delay: 1 })
  let told = 0
  const stop = settings.watch(() => told++)
  await settings.connect(printer({ spoolAngle: 70 }).rpc)
  stop()
  await settings.connect(printer({ spoolAngle: 60 }).rpc)
  assert.equal(told, 1)
})

test('the address a page is opened by can ask for the whole width of the window', async () => {
  const { expandAsked } = await import('./settings.ts')
  for (const search of ['?expand=true', '?expand', '?expand=1', '?a=b&expand=TRUE'])
    assert.ok(expandAsked(search), search)
  for (const search of ['', '?expand=false', '?expand=0', '?expanded=true']) assert.ok(!expandAsked(search), search)
})
