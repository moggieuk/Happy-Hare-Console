/*
 * Happy Hare Console
 * Action prompt
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: A dialog a macro asks for, built from the `// action:prompt_...` lines Klipper sends, as
 *       Mainsail and Fluidd build it
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

export interface PromptButton {
  label: string
  gcode: string
  color: string
}
// A paragraph, or a row of buttons
export type PromptItem = { text: string } | { buttons: PromptButton[] }
export interface Prompt {
  headline: string
  items: PromptItem[]
  footer: PromptButton[]
}
// `building` is the prompt begun and not yet shown, `group` the row its next buttons join, `shown` the one on screen
export interface PromptState {
  building: Prompt | null
  group: PromptButton[] | null
  shown: Prompt | null
}
export const NO_PROMPT: PromptState = { building: null, group: null, shown: null }

// Sent when a prompt is closed by hand: Klipper tells every client, which closes theirs too
export const PROMPT_END = 'RESPOND TYPE=command MSG="action:prompt_end"'

const ACTION = /^\/\/ action:prompt_(\S+) *(.*)$/
// label|gcode|color: the label is what is sent where no G-code is given
function button(text: string): PromptButton {
  const [label, gcode, color] = text.split('|')
  return { label, gcode: gcode ?? label, color: (color ?? '').trim() }
}

// The state after one line of the printer's output, or null where the line is no part of a prompt
export function promptStep(state: PromptState, line: string): PromptState | null {
  const match = ACTION.exec(line)
  if (!match) return null
  const [, type, rest] = match,
    text = rest.trim(),
    building = state.building
  if (type === 'begin') return { building: { headline: text, items: [], footer: [] }, group: null, shown: null }
  if (type === 'end') return NO_PROMPT
  if (!building) return state
  if (type === 'show') return { building: null, group: null, shown: building }
  if (type === 'text') return { ...state, building: { ...building, items: [...building.items, { text }] } }
  if (type === 'footer_button')
    return { ...state, building: { ...building, footer: [...building.footer, button(text)] } }
  if (type === 'button_group_start') {
    const group: PromptButton[] = []
    return { ...state, group, building: { ...building, items: [...building.items, { buttons: group }] } }
  }
  if (type === 'button_group_end') return { ...state, group: null }
  if (type === 'button') {
    if (state.group) state.group.push(button(text))
    else return { ...state, building: { ...building, items: [...building.items, { buttons: [button(text)] }] } }
  }
  return state
}
