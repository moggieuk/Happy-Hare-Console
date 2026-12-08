/*
 * Happy Hare Console
 * Tests: spool drag
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for spool-drag.ts
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { expect, test, vi } from 'vitest'
import { createSpoolDrag } from './spool-drag.ts'

test('a drag that has been let go of no longer hears the page', () => {
  const wall = document.createElement('div'),
    spool = document.createElement('figure')
  spool.className = 'library-spool'
  wall.append(spool)
  document.body.append(wall)
  const sourceOf = vi.fn(() => null)
  const drag = createSpoolDrag({
    wall,
    library: wall,
    scene: document.createElement('div'),
    sourceOf,
    actionFor: () => null,
    ghost: () => '',
    run: () => {},
  })
  const press = () => spool.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }))
  press()
  expect(sourceOf).toHaveBeenCalledTimes(1)
  drag.destroy()
  press()
  expect(sourceOf).toHaveBeenCalledTimes(1)
})
