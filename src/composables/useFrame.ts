/*
 * Happy Hare Console
 * Published frame
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: What the frame loop last drew from: see view-model.ts
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// Panels are computed from it, and never write to it.
import { shallowRef } from 'vue'
import type { FlowMeters } from '../core/flow-meters.ts'
import type { FlowStatus } from '../core/types.ts'
import type { sensorChips } from '../core/readout.ts'
import type { viewModel } from '../core/view-model.ts'

export type UnitSensors = Parameters<typeof sensorChips>[0]

// The view model of the frame drawn, with what the scene and the status capture add to it
export type Frame = ReturnType<typeof viewModel> & {
  unitSensors: UnitSensors
  meters: FlowMeters
  // What the meters were read of: FlowGuard's status and the unit selected. A step being played has neither as
  // the printer now has them
  metered: { flow?: FlowStatus | null; unit?: string }
  spoolmanSupport?: string
  status: { count: number; following: boolean } | null
}
const frame = shallowRef<Frame | null>(null)

export function publishFrame(view: Frame) {
  frame.value = view
}
export function useFrame() {
  return frame
}
