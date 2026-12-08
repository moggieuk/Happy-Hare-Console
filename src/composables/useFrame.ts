/*
 * Happy Hare Console
 * Published frame
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: What the frame loop last drew from: see view-model.js
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// Panels are computed from it, and never write to it.
import { shallowRef } from 'vue'

export type Frame = Record<string, any>
const frame = shallowRef<Frame | null>(null)

export function publishFrame(view: Frame) {
  frame.value = view
}
export function useFrame() {
  return frame
}
