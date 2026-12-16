/*
 * Happy Hare Console
 * Debug (temporary): scale boundaries
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Where the scale a filament position is drawn at changes. Part of the temporary debug controls: remove with
 *       them
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

export interface ScaleBoundary {
  // The filament position the scale changes at, and the drawn distance along the path there
  position: number
  distance: number
  // Drawn units per mm either side: null where the scale keeps changing
  before: number | null
  after: number | null
}

const SAMPLES = 1500

// `drawnAt` is sampled between two positions: a boundary is wherever its slope changes. A stretch whose slope keeps
// changing has no scale of its own, so it is marked where it starts and where it ends
export function scaleBoundaries(drawnAt: (position: number) => number, from: number, to: number): ScaleBoundary[] {
  const step = Math.max(1, (to - from) / SAMPLES),
    count = Math.floor((to - from) / step)
  if (count < 3) return []
  const at = (index: number) => from + index * step
  const drawn = Array.from({ length: count + 1 }, (_, index) => drawnAt(at(index)))
  // slopes[i] is the scale between samples i and i + 1
  const slopes = drawn.slice(1).map((distance, index) => (distance - drawn[index]) / step)
  const same = (a: number, b: number) => Math.abs(a - b) <= 1e-6 + 1e-3 * Math.max(Math.abs(a), Math.abs(b))
  const boundaries: ScaleBoundary[] = []
  for (let i = 1; i < slopes.length; i++) {
    if (same(slopes[i - 1], slopes[i])) continue
    // The slopes between `first` and `last` differ from their neighbors'
    const first = i
    while (i + 1 < slopes.length && !same(slopes[i], slopes[i + 1])) i++
    const last = i,
      before = slopes[first - 1],
      after = slopes[last]
    if (last - first <= 1) {
      // One change: where the line before it meets the line after it
      const left = at(first),
        right = at(last)
      const met = (drawn[last] - drawn[first] + before * left - after * right) / (before - after)
      const position = Math.max(left, Math.min(right, met))
      boundaries.push({ position, distance: drawn[first] + before * (position - left), before, after })
    } else {
      boundaries.push(
        { position: at(first), distance: drawn[first], before, after: null },
        { position: at(last), distance: drawn[last], before: null, after },
      )
    }
  }
  return boundaries
}
