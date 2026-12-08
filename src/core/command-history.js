/*
 * Happy Hare Console
 * Command history
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The commands typed in the console, recalled with the arrow keys
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// Session-local command history preserves the unfinished input when returning to the end.
export class CommandHistory {
  constructor() {
    this.entries = []
    this.index = 0
    this.draft = ''
  }
  add(command) {
    if (command && this.entries.at(-1) !== command) this.entries.push(command)
    if (this.entries.length > 200) this.entries.shift()
    this.index = this.entries.length
    this.draft = ''
  }
  navigate(direction, input) {
    if (!this.entries.length) return input
    if (this.index === this.entries.length) this.draft = input
    this.index = Math.max(0, Math.min(this.entries.length, this.index + direction))
    return this.index === this.entries.length ? this.draft : this.entries[this.index]
  }
}
