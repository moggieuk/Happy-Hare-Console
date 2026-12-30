/*
 * Happy Hare Console
 * Browser test: Live view
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Integration regression against the built site: make build test-browser
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { liveObjects } from '../../src/core/live-fixture.mjs'
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')

test('live subscriptions remain isolated from file playback', async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH })
  try {
    const page = await browser.newPage()
    const errors = [],
      telemetryRequests = []
    page.on('pageerror', (e) => errors.push(e.message))
    const objects = liveObjects()
    Object.assign(objects.mmu, { filament_pos: 3, bowden_progress: 25 })
    let socket,
      time = 1
    await page.routeWebSocket('**/websocket', (ws) => {
      socket = ws
      ws.onMessage((text) => {
        const request = JSON.parse(text)
        let result
        if (request.method === 'server.info') result = { moonraker_version: 'v0.9.3' }
        else if (request.method === 'printer.objects.list') result = { objects: Object.keys(objects) }
        else if (request.method === 'printer.objects.query' || request.method === 'printer.objects.subscribe')
          result = { status: objects, eventtime: time }
        else {
          ws.send(JSON.stringify({ id: request.id, error: { message: 'Method not found' } }))
          return
        }
        ws.send(JSON.stringify({ id: request.id, result }))
      })
    })
    await page.route('http://console.test/**', (route) => {
      const name = new URL(route.request().url()).pathname.split('/').at(-1) || 'index.html'
      if (name === 'telemetry') {
        telemetryRequests.push(name)
        return route.fulfill({ status: 500 })
      }
      return route.fulfill({
        body: readFileSync(new URL('../../dist/' + name, import.meta.url)),
        contentType: name.endsWith('.js') ? 'text/javascript' : name.endsWith('.css') ? 'text/css' : 'text/html',
      })
    })
    await page.goto('http://console.test/')
    await page.locator('#scene [data-part="espooler"]').first().waitFor()
    assert.match(await page.locator('#mode').textContent(), /^Live view/)
    // The playback controls replay the status updates here
    assert.equal(await page.locator('#playback-title').textContent(), 'Status playback')
    assert.equal(await page.locator('#simulator-controls').isVisible(), false)
    // A gate's spool that is clicked opens the gate's menu
    await page.locator('#scene [data-part="espooler"]:not([data-bypass])').first().click()
    assert.match(await page.locator('#gate-menu .gate-menu-title').textContent(), /^Gate \d+$/)
    await page.keyboard.press('Escape')
    assert.equal(await page.locator('#gate-menu').isVisible(), false)
    const notify = (delta) => socket.send(JSON.stringify({ method: 'notify_status_update', params: [delta, ++time] }))
    notify({
      mmu: { bowden_progress: 60, sensors: { mmu_entry: true, encoder: false, extruder: false, toolhead: false } },
    })
    await page.waitForTimeout(100)
    assert.deepEqual(telemetryRequests, [])
    assert.equal(await page.locator('#telemetry-option').isDisabled(), true)
    assert.equal(await page.locator('#save-motion').isVisible(), false)
    assert.equal(await page.locator('#load-telemetry').isVisible(), true)
    await page
      .locator('#telemetry-file')
      .setInputFiles(new URL('../../src/fixtures/emu.json', import.meta.url).pathname)
    // What the file holds is summed up first, and loaded on Ok
    await page.locator('dialog.file-summary button[value=ok]').click()
    await page.waitForTimeout(100)
    assert.match(await page.locator('#mode').textContent(), /^Telemetry playback/)
    const position = await page.locator('#position').textContent()
    notify({ mmu: { filament_pos: 10, bowden_progress: -1 }, extruder: { target: 250 } })
    await page.waitForTimeout(100)
    assert.equal(await page.locator('#position').textContent(), position)
    await page.locator('#play-step').click()
    await page.waitForTimeout(100)
    await page.locator('#connect-printer').click()
    await page.waitForTimeout(500)
    assert.match(await page.locator('#mode').textContent(), /^Live view/)
    // A saved status capture loads back
    const download = page.waitForEvent('download')
    await page.locator('#save-status').click()
    const saved = readFileSync(await (await download).path())
    await page
      .locator('#telemetry-file')
      .setInputFiles({ name: 'happy-hare-status.jsonl', mimeType: 'application/x-ndjson', buffer: saved })
    // What the file holds is summed up first, and loaded on Ok
    await page.locator('dialog.file-summary button[value=ok]').click()
    await page.waitForTimeout(200)
    assert.equal(await page.locator('#recording-name').textContent(), 'Loaded: happy-hare-status.jsonl')
    // The handle along the console's foot makes it taller, its lines taking the room
    const panel = page.locator('[data-panel="console"]'),
      handle = panel.locator('.panel-resize')
    await handle.scrollIntoViewIfNeeded()
    const tall = async () => Math.round((await panel.boundingBox()).height),
      lines = async () => Math.round((await page.locator('#mini-console').boundingBox()).height)
    const before = [await tall(), await lines()]
    const grip = await handle.boundingBox()
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2)
    await page.mouse.down()
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2 - 60, { steps: 4 })
    await page.mouse.up()
    assert.deepEqual([await tall(), await lines()], [before[0] - 60, before[1] - 60])
    assert.equal(
      await page.evaluate(
        () => JSON.parse(localStorage['hh-console-settings']).layout.main.find((tile) => tile.id === 'console').height,
      ),
      before[0] - 60,
    )
    await handle.dblclick()
    assert.deepEqual([await tall(), await lines()], before)
    assert.deepEqual(errors, [])
    assert.deepEqual(telemetryRequests, [])
  } finally {
    await browser.close()
  }
})
