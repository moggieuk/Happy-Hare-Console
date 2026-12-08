/*
 * Happy Hare Console
 * Tests: check-locale
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for check-locale.mjs
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { localeProblems } from '../../.github/scripts/check-locale.mjs'

test('a message that is missing, unused or mismatched is reported', () => {
  const en = { Common: { Cancel: 'Cancel', Gate: 'Gate {gate}', Spare: 'Spare' }, Kinds: { A: 'a' } }
  const source = "t('Common.Cancel') + t('Common.Gate', { gate }) + t('Common.Lost')\n// i18n: every message of Kinds"
  assert.deepEqual(localeProblems({ 'a.ts': source }, { en, de: { Common: { Gate: 'Tor', Extra: 'x' } } }), [
    'a.ts: no message Common.Lost in en.json',
    'en.json: Common.Spare is not used',
    "de.json: Common.Gate does not take the values English's does",
    'de.json: Common.Extra is not a message English has',
  ])
})
