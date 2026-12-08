/*
 * Happy Hare Console
 * Alert text
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: What the notice (blue, "i") and the warning (amber, "!") boxes above the scene say
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// `now` is in milliseconds.
import type { Store } from './store.ts'

const NOTE_MS = 10000
export function warningBoxes(
  store: Pick<Store, 'viewMode' | 'connected' | 'pauseShown' | 'noteSince' | 'alertArguments'>,
  warnings: string[] = [],
  notice: string | null = null,
  now: number,
) {
  const subscribed = store.viewMode === 'live' && store.connected
  const playback = store.viewMode === 'playback'
  const warning = !warnings.length
    ? ''
    : store.viewMode === 'live'
      ? 'Status is ambiguous: ' + warnings.join('; ')
      : playback
        ? 'Displayed tip adjusted to sensor readings: ' + warnings.join('; ')
        : ''
  // The subscription note is a reminder on connecting: it goes after a while, or sooner if two other boxes need the space
  store.alertArguments = [warnings, notice]
  if (!subscribed) store.noteSince = null
  else if (store.noteSince == null) store.noteSince = now
  else if (warning && store.pauseShown) store.noteSince = -Infinity
  const note = subscribed && now - (store.noteSince ?? 0) < NOTE_MS
  const info = note
    ? 'Status subscriptions may skip movement updates. Select Telemetry stream for complete movement animation.'
    : playback && notice
      ? notice
      : ''
  // A recording is stepped through: its boxes belong to the step shown, so they do not stay behind
  return { info, warning, linger: subscribed }
}
