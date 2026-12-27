/*
 * Happy Hare Console
 * Dial sweep
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: A meter's arc moved to each new reading at one speed, so a small change is quick and a large one is seen
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { computed, ref, watch } from 'vue'
import { CIRCUMFERENCE } from '../core/flow-meters.ts'

// How long the arc would take to go all the way round
const TURN_SECONDS = 1

// The style of the arc whose dash offset `dash` gives
export function useDialSweep(dash: () => number) {
  const seconds = ref(0)
  watch(dash, (to, from) => {
    seconds.value = (Math.abs(to - from) / CIRCUMFERENCE) * TURN_SECONDS
  })
  return computed(() => ({
    strokeDashoffset: dash(),
    transition: `stroke-dashoffset ${seconds.value.toFixed(3)}s ease-out`,
  }))
}
