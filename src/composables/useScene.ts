/* Copyright (C) 2022-2026 Paul Morgan. GPLv3. */
// The drawn scene, as the frame loop uses it: SceneView makes it, around scene.js.
export interface SceneApi {
  render(view: object): {warnings: unknown[]; unitSensors: unknown};
  clear(): void;
  refreshMenu(): void;
  resetSpoolArrows(): void;
  returnRackFor(script: string): void;
  [part: string]: any;
}
let current: SceneApi | null = null;
export function setScene(scene: SceneApi) { current = scene; }
export function sceneView(): SceneApi {
  if (!current) throw Error('The scene is not up yet');
  return current;
}
