/* Copyright (C) 2022-2026 Paul Morgan. GPLv3. */
// The trace's timeline and the two status lines above the scene.
import {$} from './dom.js';

export function renderControls({count, modeText, positionText, timelineValue}) {
  $("mode").textContent = modeText;
  $("position").textContent = positionText;
  $("timeline").max = count - 1;
  $("timeline").value = timelineValue;
}
