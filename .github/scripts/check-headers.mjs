/*
 * Happy Hare Console
 * Header check
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Fail when a source file does not open with the Happy Hare header: its title, the copyright, a goal,
 *       the hare and the license line
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const COVERED = /\.(js|mjs|ts|vue|css|py|sh)$/
const EXEMPT = /^src\/fixtures\//
// What follows the title, in order; a string is the whole line and a pattern must match it
const REQUIRED = [
  /^Copyright \(C\) 2022-\d{4} {2}moggieuk#6538 \(discord\)$/,
  'moggieuk@hotmail.com',
  /^Goal: \S/,
  '(\\_/)',
  '( *,*)',
  '(")_(") Happy Hare Ready',
  'This file may be distributed under the terms of the GNU GPLv3 license.',
]

// What is wrong with a file's header, or null
export function headerProblem(text) {
  const lines = text
    .split('\n')
    .slice(0, 40)
    .filter((line) => !line.startsWith('#!'))
    .map((line) => line.replace(/^\s*(\/\*|\*\/?|#|<!--)? ?/, '').trimEnd())
    .filter((line) => line.trim())
    .map((line) => (line.startsWith('Copyright') || line.startsWith('Goal:') ? line : line.trimStart()))
  if (lines[0] !== 'Happy Hare Console') return 'does not open with "Happy Hare Console"'
  if (!lines[1] || lines[1].startsWith('Copyright')) return 'has no title'
  let from = 2
  for (const wanted of REQUIRED) {
    const at = lines.findIndex((line, index) => index >= from && (wanted.test ? wanted.test(line) : line === wanted))
    if (at < 0) return `lacks the line: ${wanted.source ?? wanted}`
    from = at + 1
  }
  return null
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = execFileSync('git', ['ls-files'], { encoding: 'utf8' })
    .split('\n')
    .filter((file) => COVERED.test(file) && !EXEMPT.test(file))
  const failures = files
    .map((file) => [file, headerProblem(readFileSync(file, 'utf8'))])
    .filter(([, problem]) => problem)
  for (const [file, problem] of failures) console.error(`${file}: header ${problem}`)
  if (failures.length) process.exit(1)
  console.log(`${files.length} files carry the header`)
}
