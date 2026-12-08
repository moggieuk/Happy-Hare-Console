/*
 * Happy Hare Console
 * Tests: header check
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for .github/scripts/check-headers.mjs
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
import { headerProblem } from '../../.github/scripts/check-headers.mjs'

test('a file is held to the whole header', () => {
  const own = readFileSync(new URL(import.meta.url), 'utf8')
  assert.equal(headerProblem(own), null)
  assert.equal(
    headerProblem(own.replace(' * Goal: Tests for .github/scripts/check-headers.mjs\n', '')),
    'lacks the line: ^Goal: \\S',
  )
  assert.equal(headerProblem('import test from "node:test"\n'), 'does not open with "Happy Hare Console"')
})
