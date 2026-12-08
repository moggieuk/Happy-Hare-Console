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

// The spool renderers by gate, which the scene turns between drawings
export const SPOOL_RENDERERS: InjectionKey<Map<number, SpoolRenderer>> = Symbol('spool renderers')
