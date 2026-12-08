/*
 * Happy Hare Console
 * Tests: action-prompt
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for action-prompt.ts
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { NO_PROMPT, promptStep } from './action-prompt.ts'

const after = (lines, state = NO_PROMPT) => lines.reduce((at, line) => promptStep(at, `// action:${line}`), state)

test('a pause notice is built from its lines and shown when it is asked for', () => {
  const lines = [
    'prompt_begin Happy Hare Pause Notice',
    'prompt_text Paused by MMU_PAUSE',
    'prompt_footer_button RESUME|RESUME|warning',
    'prompt_footer_button UNLOCK|MMU_UNLOCK|primary',
  ]
  assert.equal(after(lines).shown, null)
  const shown = after([...lines, 'prompt_show']).shown
  assert.deepEqual(shown, {
    headline: 'Happy Hare Pause Notice',
    items: [{ text: 'Paused by MMU_PAUSE' }],
    footer: [
      { label: 'RESUME', gcode: 'RESUME', color: 'warning' },
      { label: 'UNLOCK', gcode: 'MMU_UNLOCK', color: 'primary' },
    ],
  })
  assert.equal(after(['prompt_end'], { ...NO_PROMPT, shown }).shown, null)
})

test('buttons share a row inside a group, and a bare label is its own G-code', () => {
  const { shown } = after([
    'prompt_begin Pick',
    'prompt_button_group_start',
    'prompt_button A',
    'prompt_button B|G28',
    'prompt_button_group_end',
    'prompt_button C',
    'prompt_show',
  ])
  assert.deepEqual(
    shown.items.map((item) => item.buttons.map((button) => button.label + ':' + button.gcode)),
    [['A:A', 'B:G28'], ['C:C']],
  )
})

test('any other line is not a prompt', () => {
  assert.equal(promptStep(NO_PROMPT, 'ok'), null)
  assert.equal(promptStep(NO_PROMPT, '// action:paused'), null)
})
