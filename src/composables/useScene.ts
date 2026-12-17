/*
 * Happy Hare Console
 * Scene access
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The drawn scene, as the frame loop uses it: SceneView makes it, around the scene's model
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import type { UnitSensors } from './useFrame'

interface SceneApi {
  render(view: object): { warnings: string[]; unitSensors: UnitSensors }
  advanceSpools(now: number, playing: object): boolean
  updateSpoolMotion(): void
  returnRackWhenIdle(): void
  clear(): void
  refreshMenu(): void
  resetSpoolArrows(): void
  ejectReach(gate: number): number | null
  returnRackFor(script: string): void
}
let current: SceneApi | null = null
export function setScene(scene: SceneApi) {
  current = scene
}
export function sceneView(): SceneApi {
  if (!current) throw Error('The scene is not up yet')
  return current
}
