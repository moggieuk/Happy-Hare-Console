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
// `box(id)` gives what is shown of a box: {hidden, leaving, order, text}, which this sets
export function createAlerts(box, { later = setTimeout, cancel = clearTimeout, now = () => performance.now() } = {}) {
  const state = {}
  let arrivals = 0
  const fade = (id, timing) => {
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
  return function showAlert(id, text, { linger = true } = {}) {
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
      const left = linger ? READ_MS - (now() - timing.since) : 0
      if (left <= 0) fade(id, timing)
      else {
        timing.lingering = true
        timing.timer = later(() => fade(id, timing), left)
      }
    }
  }
}
