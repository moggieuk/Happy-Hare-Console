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
import { t } from './i18n.ts'
import type { Store } from './store.ts'

const NOTE_MS = 10000
export function warningBoxes(
  store: Pick<Store, 'viewMode' | 'connected' | 'pauseShown' | 'noteSince' | 'noteSource' | 'alertArguments'>,
  warnings: string[] = [],
  notice: string | null = null,
  now: number,
) {
  const subscribed = store.viewMode === 'live' && store.connected
  const playback = store.viewMode === 'playback'
  const source = store.connected ? store.viewMode : null
  const warning = !warnings.length
    ? ''
    : store.viewMode === 'live'
      ? t('Scene.Warnings.Ambiguous', { warnings: warnings.join('; ') })
      : playback
        ? t('Scene.Warnings.Adjusted', { warnings: warnings.join('; ') })
        : ''
  // The source's note is a reminder on connecting to it: it goes after a while, or sooner if two other boxes need the space
  store.alertArguments = [warnings, notice]
  if (source !== store.noteSource) store.noteSince = source ? now : null
  else if (warning && store.pauseShown) store.noteSince = -Infinity
  store.noteSource = source
  const note = source && now - (store.noteSince ?? 0) < NOTE_MS
  // A step's own notice comes before the telemetry stream's note
  const info = !note
    ? (playback && notice) || ''
    : subscribed
      ? t('Scene.Warnings.SubscriptionNote')
      : notice || t('Scene.Warnings.TelemetryNote')
  // A recording is stepped through: its boxes belong to the step shown, so they do not stay behind
  return { info, warning, linger: subscribed }
}
