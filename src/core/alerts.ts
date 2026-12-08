/*
 * Happy Hare Console
 * Alert boxes
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The alert boxes beside the scene
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// The newest to appear goes to the top of the stack and pushes the others down. One that no longer applies stays long
// enough to be read, then fades; a third arrival sends it off at once.
const FADE_MS = 400
const READ_MS = 10000
// What is shown of a box, which this sets
export interface AlertBox {
  hidden: boolean
  leaving: boolean
  order: number
  text: string
}
type Timer = ReturnType<typeof setTimeout>
interface Timing {
  timer?: Timer
  leaving?: boolean
  lingering?: boolean
  since?: number
}
interface Clock {
  later?: (run: () => void, ms: number) => Timer
  cancel?: (timer?: Timer) => void
  now?: () => number
}

export function createAlerts(
  box: (id: string) => AlertBox,
  { later = setTimeout, cancel = clearTimeout, now = () => performance.now() }: Clock = {},
) {
  const state: Record<string, Timing> = {}
  let arrivals = 0
  const fade = (id: string, timing: Timing) => {
    const shown = box(id)
    cancel(timing.timer)
    timing.leaving = true
    timing.lingering = false
    shown.leaving = true
    timing.timer = later(() => {
      timing.leaving = false
      shown.hidden = true
      shown.leaving = false
    }, FADE_MS)
  }
  // `linger` false is for a box about a state someone has just dealt with: it should not stay to say otherwise
  return function showAlert(id: string, text: string | null | undefined, { linger = true } = {}) {
    const shown = box(id),
      timing = (state[id] ||= {})
    if (text) {
      if (shown.hidden || timing.leaving) {
        shown.order = -++arrivals
        timing.since = now()
        const showing = Object.entries(state).filter(([other, b]) => other !== id && !box(other).hidden && !b.leaving)
        if (showing.length >= 2) for (const [other, b] of showing) if (b.lingering) fade(other, b)
      }
      cancel(timing.timer)
      timing.leaving = timing.lingering = false
      shown.leaving = false
      shown.hidden = false
      shown.text = text
    } else if (!shown.hidden && !timing.leaving && !timing.lingering) {
      const left = linger ? READ_MS - (now() - (timing.since ?? 0)) : 0
      if (left <= 0) fade(id, timing)
      else {
        timing.lingering = true
        timing.timer = later(() => fade(id, timing), left)
      }
    }
  }
}
