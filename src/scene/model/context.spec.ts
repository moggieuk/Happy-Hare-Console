/*
 * Happy Hare Console
 * Tests: scene context
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for context.ts
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { expect, test } from 'vitest'
import { meltShade } from './context.ts'

test('the melt and the purge are as translucent as the filament they came from', () => {
  const state = {
    filament: { incoming_color: '0000ff', incoming_alpha: '60' },
    gate_colors: ['ff0000', '0000ff'],
    gate_color_alpha: ['', '60'],
    purge_transition: { old_color: 'ff0000', new_color: '0000ff' },
  } as unknown as Parameters<typeof meltShade>[0]
  expect(meltShade(state, 'ff0000')).toBe('ff0000')
  expect(meltShade(state, '0000ff')).toBe('0000ff60')
  expect(meltShade(state, '800080')).toBe('800080b0')
})
