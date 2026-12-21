/*
 * Happy Hare Console
 * Scene parts: what they share
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: What the scene's root provides to the parts under it
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import type { InjectionKey } from 'vue'
import type { SpoolRenderer } from '../spool.ts'

// What has a menu: a gate (or the bypass) by its number, a TD-1 scanner in the path by its gate, the off-path one by
// the unit it shows on, a unit's shared NFC reader by its unit, an encoder by its unit and, one per gate, its gate, and
// a simulator's sensor by its name
export type MenuSubject =
  | number
  | { gate: number }
  | { offpath: number }
  | { nfc: number }
  | { encoder: number; gate?: number }
  | { sensor: string }
// Opens the menu of the part that is clicked, where the click was
export const SCENE_MENU: InjectionKey<(subject: MenuSubject, event: MouseEvent) => void> = Symbol('scene menu')

// The spool renderers by gate, which the scene turns between drawings
export const SPOOL_RENDERERS: InjectionKey<Map<number, SpoolRenderer>> = Symbol('spool renderers')
