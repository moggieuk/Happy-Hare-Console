/*
 * Happy Hare Console
 * Locale check
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Fail when the code asks for a message English lacks, when English holds one nothing asks for,
 *       or when another language's messages do not match English's
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const SOURCES = /^src\/.*\.(ts|vue|js|mjs)$/
const TESTS = /\.(test\.mjs|spec\.ts)$/
// t('Some.Key'), tc('Some.Key', ...) and a key held for later as key('Some.Key')
const USED = /\b(?:t|tc|key)\(\s*['"`]([A-Z][\w.]*)['"`]/g
// A group every one of whose messages is reached by a name worked out as the page runs
const DYNAMIC = /\/\/ i18n: every message of ([A-Z][\w.]*)/g

// {key: text} of every message in a language's groups
export function flatten(messages, prefix = '') {
  return Object.entries(messages).flatMap(([name, value]) =>
    typeof value === 'string' ? [[prefix + name, value]] : flatten(value, prefix + name + '.'),
  )
}
const placeholders = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort()

// What is wrong, one line each. `sources` is {file: text}; `locales` is {code: messages}, English among them
export function localeProblems(sources, locales) {
  const english = new Map(flatten(locales.en)),
    used = new Set(),
    groups = [],
    problems = []
  for (const [file, text] of Object.entries(sources)) {
    for (const [, key] of text.matchAll(USED)) {
      used.add(key)
      if (!english.has(key)) problems.push(`${file}: no message ${key} in en.json`)
    }
    for (const [, group] of text.matchAll(DYNAMIC)) groups.push(group + '.')
  }
  for (const key of english.keys())
    if (!used.has(key) && !groups.some((group) => key.startsWith(group))) problems.push(`en.json: ${key} is not used`)
  for (const [code, messages] of Object.entries(locales)) {
    if (code === 'en') continue
    for (const [key, text] of flatten(messages)) {
      if (!english.has(key)) problems.push(`${code}.json: ${key} is not a message English has`)
      else if (String(placeholders(text)) !== String(placeholders(english.get(key))))
        problems.push(`${code}.json: ${key} does not take the values English's does`)
    }
  }
  return problems
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = execFileSync('git', ['ls-files'], { encoding: 'utf8' })
    .split('\n')
    .filter((file) => SOURCES.test(file) && !TESTS.test(file))
  const sources = Object.fromEntries(files.map((file) => [file, readFileSync(file, 'utf8')]))
  const locales = Object.fromEntries(
    readdirSync('src/locales')
      .filter((name) => name.endsWith('.json'))
      .map((name) => [name.slice(0, -5), JSON.parse(readFileSync('src/locales/' + name, 'utf8'))]),
  )
  const problems = localeProblems(sources, locales)
  for (const problem of problems) console.error(problem)
  if (problems.length) process.exit(1)
  console.log(`${flatten(locales.en).length} messages, all used`)
}
