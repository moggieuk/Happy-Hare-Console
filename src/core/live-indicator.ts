/*
 * Happy Hare Console
 * Live lamp
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The Live lamp: lit while what is shown is the printer as it is now
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// `stream` is the telemetry stream, which the Telemetry view must be at the end of
import type { Store } from './store.ts'

export function showingLive(
  store: Pick<
    Store,
    'connected' | 'viewMode' | 'liveTarget' | 'replay' | 'live' | 'paused' | 'playing' | 'played' | 'events'
  >,
  stream: { active?: boolean; ready?: boolean },
) {
  return Boolean(
    store.connected &&
    (store.viewMode === 'live'
      ? store.liveTarget && store.replay.following
      : stream.active &&
        stream.ready &&
        store.live &&
        !store.paused &&
        (store.playing?.event.seq ?? store.played) >= (store.events.at(-1)?.seq ?? 0)),
  )
}

// The printer is in the middle of an MMU action: what it is sent next waits until it is idle again
export const operating = (mmu: { action?: string } | null | undefined) => Boolean(mmu?.action) && mmu?.action !== 'Idle'
