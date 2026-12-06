---
name: scene-and-frame-loop
description: Explains how the Happy Hare Console draws — the split between app.js (state, connection, frame loop) and scene.js (one render of one scene state), the named render parts, spool rotation and tag-pulse conventions in spool.js, and the test traps (frame.test.mjs slices app.js by source text, syntax.test.mjs parses every file as a module). Use this whenever touching console/app.js, console/scene.js, console/spool.js, console/style.css or a view module, adding something to the drawing, changing what animates per frame, or when frame.test.mjs fails after an edit that looks unrelated.
---

# Scene and frame loop

## Who owns what

- `app.js` holds one `store` object: connection, data source, playback position, what is playing.
  It runs the frame loop and the sidebar. It decides **what** state to show.
- `scene.js` exports `createScene(host, hooks)`. `render(view, settings)` draws exactly one scene
  state. It reads no sidebar input and writes no control. The hooks (`now`, `requestFrame`,
  `rackHeld`, `rackMoved`) are how it gets a clock, which is also what lets a test advance it one frame at a time.
- The render is a sequence of named parts (`measure`, `rack`, `tips`, `sensors`, `gears`, `nozzle`
  and others) sharing one frame context. Add a feature as a part, or inside the part that owns the
  geometry it needs; do not reach across parts through module globals.
- Everything else is pure logic with no DOM access, or a small view module for one panel.
- `simulator.js` is the only module that calls `sim.console.*`. The app probes for those calls once
  on connect and hides the controls on a printer.

Known and accepted: the scene is rebuilt from one SVG string on every animated frame. Spools are the
exception; `SpoolRenderer` keeps its nodes and updates only what changed.

## The bypass

- Happy Hare's bypass is gate and tool `-2`. **In the scene state it is gate index `num_gates`**, the slot after the
  last real gate: `SceneModel.withBypass` (`scene-state.js`) gives every per-gate array one more entry, sets
  `bypass_gate`, and makes a selected bypass `gate === bypass_gate`. Facts, telemetry records and G-code keep `-2`.
- The model keeps the bypass's tip at that index too: `SceneModel.slot(gate)` maps `-2` to it, and telemetry moves
  recorded at gate `-2` move `tips[slot]`. Index model arrays with `slot(mmu.gate)`, not `mmu.gate`.
- `num_gates` is the real count. Anything that is about real gates only (tool mapping, preload and eject transitions,
  spool drops) loops to `num_gates` (`realGates(state)`), never to an array's length.
- Name a gate with `gateName(state, index)` and test with `isBypass(state, index)` (`bypass.js`); never print
  "Gate N" from a scene index directly.
- `rack_unit` is the rack layout holding the selected gate: the unit's name, or `(bypass)` for a bypass no unit
  shows. `unit` stays the real unit, since parameters, Bowden and sensors come from it.

## The TD-1 scanner

- `state.td1` is `{devices, colors, modes}` by scene gate, plus `pending` (the off-path reading waiting: `{td, color,
  scan_time}` or null); `td1Scanner(state, gate)` (`td1.js`) says whether a gate has
  one and whether it is `shared` (another gate of the unit names the same serial).
- A scanner in the Bowden is at `TD1_TOP`, the top of its straight run, on every selector: a linear selector's
  (its own or shared, it is the one lane) and a merged selector's shared one. A merged selector's gate's own is
  drawn on its branch, just past that gate's exit sensor.

## Devices on the MMU side of the path

- Gears and entry sensors are at fixed heights on every selector.
- A linear selector's exit, shared exit and encoder are `gateDevicePositions`' stack, which opens out for long
  parks and encoder offsets. Leave it as it is.
- A merged selector's take named places from the path's own geometry (`bowdenDescent`'s `refs`), chosen by
  `mergedDevicePositions`: exit sensors at `A` (top of the branch's vertical) or `B` (past the bend, when a park
  measured back from the exit is -25mm or longer: `exitReference`; an unload's
  park that long is drawn ending at `A`; a park back from the shared exit or encoder ends at `B`, `sharedParkReach` places an
  unload and a preload on one side of the same sensor in proportion, on every selector); the shared exit and encoder at `C` (where the
  gates have merged) and `D` (halfway to `T`) in the filament's order when 10mm or more apart, the close pair
  `near0`/`near1` otherwise, one alone at `C`; a shared scanner at `T`. A new device gets a place there, not a
  constant in `scene.js`.
- The off-path scanner is not in `state`: it comes from `unitInfo` (`td1Device`) and sits at a fixed place left of
  the Bowden's straight run with its name across the tube, or unnamed beside a scanner on the Bowden there (on the
  right for a linear selector's): the selected unit's, or the first unit's that has one when that unit has none. The
  shared NFC reader is in the unit's footer, right-justified and centered on the strip's height with its text to its left, so the target
  does not move when a tag arrives (`readerWidth` is the room the name and readings give up to it). `footerFit` (`unit-info.js`) decides what a narrow
  strip drops, in a fixed order; a new footer widget joins that order.

## Spools

- Rotation sign: **positive is the espooler assist direction, negative is rewind.** A forward
  filament move turns the spool the assist way, a retract the rewind way.
- `scene.advanceSpools(now, {espoolers, running, session, scan, backward})` advances rotation.
  `backward` negates elapsed time for a step played in reverse. `scan` turns the scanned gate's spool
  even with no espooler; direction arrows are drawn only when an espooler is actually working.
- The tag pulse is a group of rings at the tag mark on the spool face, alternating red and white. It
  is emitted **after** the white rim marking so the rings draw over it. It is on the face only: an
  attempt to pulse the spool's edge for near edge-on viewing angles was tried and removed.
- Anything drawn on the spool face must respect the viewing angle (it is an ellipse, not a circle).
- **A countdown drawn in the scene takes its time from `view.clock`**, never from the wall clock. `sceneClock` in
  `app.js` gives Klipper's present time (`running: true`) where the printer's current state is shown, and otherwise the
  time of the recorded step, or of the last update folded into it (`settled_time`), with `running: false`. The shared
  NFC reader (`nfc-reader.js`) asks for frames only while `running`, so a paused or loaded recording does not loop.

## Test traps

- **`frame.test.mjs` slices `app.js` by source text.** It takes the text from `function draw()` to
  `function renderScene()`, and from `function drawFrame()` to `const toolheadPanel=createToolheadPanel`,
  and runs it in a `vm` context with stubs. A helper the frame loop calls must sit inside one of
  those slices, and any new name the sliced code uses must be added to the context in `harness()`.
  Moving a function or renaming one of those four markers breaks six tests at once.
- **`syntax.test.mjs`** copies every `.js` file to `.mjs` and runs `node --check`, because a script
  can pass `node --check` as a script and still be rejected by the browser as a module (a repeated
  `const`, for example). `app.js` cannot be imported without a DOM, so this is its only parse check.
- The `*.browser.mjs` files are optional Playwright tests and are not run by `make test` or CI.

## Borrowed rules

The unit footer, the gate action menu and the tool mapping chart follow Mainsail Happy Hare
Edition's rules, logos and geometry. `unit-icons.js` holds its vendor logos as SVG paths. When
changing one of these, check what Mainsail Happy Hare Edition does first; matching it is the point.
