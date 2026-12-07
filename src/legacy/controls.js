/* Copyright (C) 2022-2026 Paul Morgan. GPLv3. */
// The two status lines above the scene.
import {$} from './dom.js';

export function renderControls({modeText, positionText}) {
  $("mode").textContent = modeText;
  $("position").textContent = positionText;
}
