/* Copyright (C) 2022-2026 Paul Morgan. GPLv3. */
// What the frame loop last drew from: see view-model.js. Panels are computed from it, and never write to it.
import { shallowRef } from 'vue'

export type Frame = Record<string, any>
const frame = shallowRef<Frame | null>(null)

export function publishFrame(view: Frame) {
  frame.value = view
}
export function useFrame() {
  return frame
}
