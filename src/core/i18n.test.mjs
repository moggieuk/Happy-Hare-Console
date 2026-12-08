/*
 * Happy Hare Console
 * Tests: i18n
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tests for i18n.ts
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { chosenLocale, locale, onLocale, setLocale, t, tc } from './i18n.ts'

const words = {
  Common: { Cancel: 'Annuler' },
  Test: { Hello: 'Bonjour {name}', Spools: 'aucune | {count} bobine | {count} bobines' },
}

test('a message is looked up in the language chosen, with its values filled in, and in English where it lacks one', () => {
  let told = 0
  const stop = onLocale(() => told++)
  setLocale('fr', words)
  assert.deepEqual([locale(), told], ['fr', 1])
  assert.equal(t('Common.Cancel'), 'Annuler')
  assert.equal(t('Test.Hello', { name: 'T0' }), 'Bonjour T0')
  assert.deepEqual(
    [0, 1, 3].map((count) => tc('Test.Spools', count)),
    ['aucune', '1 bobine', '3 bobines'],
  )
  setLocale('fr', {})
  assert.equal(t('Common.Cancel'), 'Cancel')
  assert.equal(t('No.Such.Message'), 'No.Such.Message')
  stop()
  setLocale('en')
  assert.equal(t('Common.Cancel'), 'Cancel')
})

test("the browser's language is used where it is offered, and English where it is not", () => {
  assert.equal(chosenLocale('', ['de-DE', 'en-GB']), 'en')
  assert.equal(chosenLocale('en', ['de']), 'en')
  assert.equal(chosenLocale('xx', []), 'en')
})
