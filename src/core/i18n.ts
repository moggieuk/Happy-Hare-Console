/*
 * Happy Hare Console
 * Translations
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The page's text, looked up by key in the chosen language's messages (`src/locales/<code>.json`),
 *       falling back to English. Text that comes from the printer is never looked up here
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import en from '../locales/en.json' with { type: 'json' }

// A language's messages: text by name, in groups. A message's `{name}` is replaced by a value, and one counted
// by `tc` holds its forms apart with ' | '
export interface Messages {
  [name: string]: string | Messages
}
type Paths<T> = T extends string
  ? never
  : { [K in keyof T & string]: T[K] extends string ? K : `${K}.${Paths<T[K]>}` }[keyof T & string]
// Every message English has, which is every message there is
export type MessageKey = Paths<typeof en>
export type Params = Record<string, string | number>

// The languages offered, by code: its own name, and how its messages are fetched where they are not English's
export const LOCALES: Record<string, { name: string; load?: () => Promise<{ default: Messages }> }> = {
  en: { name: 'English' },
}
export const FALLBACK = 'en'

let code = FALLBACK,
  messages: Messages = en
const listeners = new Set<() => void>()

export const locale = () => code
// Called whenever the language changes
export function onLocale(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
export function setLocale(next: string, its: Messages = en) {
  if (next === code && its === messages) return
  code = next
  messages = its
  for (const listener of listeners) listener()
}
// The language to use for what was asked for, '' being the browser's own: one that is offered, else English
export function chosenLocale(asked: string, preferred: readonly string[] = []) {
  for (const wanted of asked ? [asked] : preferred) {
    const exact = wanted.replace('-', '_'),
      base = wanted.split(/[-_]/)[0]
    if (LOCALES[exact]) return exact
    if (LOCALES[base]) return base
  }
  return FALLBACK
}
// Switches to a language that is offered, fetching its messages
export async function loadLocale(next: string) {
  const load = LOCALES[next]?.load
  setLocale(load ? next : FALLBACK, load ? (await load()).default : en)
}

function find(from: Messages, key: string) {
  let at: string | Messages | undefined = from
  for (const part of key.split('.')) at = typeof at === 'object' ? at[part] : undefined
  return typeof at === 'string' ? at : undefined
}
const fill = (text: string, params?: Params) =>
  params ? text.replace(/\{(\w+)\}/g, (whole, name) => (name in params ? String(params[name]) : whole)) : text

export function t(key: MessageKey, params?: Params) {
  return fill(find(messages, key) ?? find(en, key) ?? key, params)
}
// A message's key held to be looked up later
export const key = (name: MessageKey) => name
// A message whose wording depends on a count, which it can show as {count}: its forms are 'one | other', or
// 'zero | one | other'
export function tc(key: MessageKey, count: number, params?: Params) {
  const forms = (find(messages, key) ?? find(en, key) ?? key).split(' | ')
  const one = new Intl.PluralRules(code.replace('_', '-')).select(count) === 'one'
  const form = forms.length > 2 ? (count === 0 ? forms[0] : one ? forms[1] : forms[2]) : one ? forms[0] : forms.at(-1)!
  return fill(form, { count, ...params })
}
