---
name: scene-and-frame-loop
description: Explains how the Happy Hare Console draws — the split between src/engine.js (state, connection, frame loop), the frame it publishes to the Vue panels and scene.js (one render of one scene state), the named render parts, spool rotation and tag-pulse conventions in spool.ts, and the tests that cover them. Use this whenever touching src/engine.js, src/core/frame.ts, src/scene/, SceneView.vue or src/styles/style.css, adding something to the drawing, changing what animates per frame, or making a panel show something new from the frame.
---

# Scene and frame loop

## Who owns what

- `src/engine.js` holds one `store` object (`core/store.ts`): connection, data source, playback
  position, what is playing. It runs the frame loop (`core/frame.ts`) and decides **what** state to
  show. The store is plain, not reactive: it is written many times a frame.
- Each drawn frame is `viewModel(store, …)` (`core/view-model.ts`). The engine hands it to the scene,
  then publishes it (`useFrame`), and the panels are computed from that one `shallowRef`. A panel
  that needs something new from the engine gets it added to the frame or to a Pinia store
  (`stores/page.ts` for what is not per frame), never by reading the store reactively.
- Panels act through `engine()` (`composables/useEngine.ts`), which exists once the page is mounted.
- `components/SceneView.vue` owns the `<svg>`, makes the scene and handles presses in it. Vue renders
  nothing inside that element.
- `scene.js` exports `createScene(host, hooks)`. `render(view, settings)` draws exactly one scene
  state. It reads no sidebar input and writes no control. The hooks (`now`, `requestFrame`,
  `rackHeld`, `rackMoved`) are how it gets a clock, which is also what lets a test advance it one frame at a time.
- The render is a sequence of named parts (`measure`, `rack`, `tips`, `sensors`, `gears`, `nozzle`
  and others) sharing one frame context. Add a feature as a part, or inside the part that owns the
  geometry it needs; do not reach across parts through module globals.
- `src/core/` is pure logic with no DOM access and no Vue.
- `simulator.ts` is the only module that calls `sim.console.*`. The engine probes for those calls once
  on connect and hides the controls on a printer.

Known and accepted: the scene is rebuilt from one SVG string on every animated frame. Spools are the
exception; `SpoolRenderer` keeps its nodes and updates only what changed.

## The bypass

- Happy Hare's bypass is gate and tool `-2`. **In the scene state it is gate index `num_gates`**, the slot after the
  last real gate: `SceneModel.withBypass` (`scene-state.ts`) gives every per-gate array one more entry, sets
  `bypass_gate`, and makes a selected bypass `gate === bypass_gate`. Facts, telemetry records and G-code keep `-2`.
- The model keeps the bypass's tip at that index too: `SceneModel.slot(gate)` maps `-2` to it, and telemetry moves
  recorded at gate `-2` move `tips[slot]`. Index model arrays with `slot(mmu.gate)`, not `mmu.gate`.
- `num_gates` is the real count. Anything that is about real gates only (tool mapping, preload and eject transitions,
  spool drops) loops to `num_gates` (`realGates(state)`), never to an array's length.
- Name a gate with `gateName(state, index)` and test with `isBypass(state, index)` (`bypass.ts`); never print
  "Gate N" from a scene index directly.
- `rack_unit` is the rack layout holding the selected gate: the unit's name, or `(bypass)` for a bypass no unit
  shows. `unit` stays the real unit, since parameters, Bowden and sensors come from it.

## The TD-1 scanner

- `state.td1` is `{devices, colors, modes}` by scene gate; `td1Scanner(state, gate)` (`td1.ts`) says whether a gate has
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
- The off-path scanner is not on the path. Its reading waiting (`state.nfc.td1`) shares the pending timer with a
  tag or spool ID, so `nfc-reader.ts` draws its lens (`td1Lens`) in the footer's countdown ring; `state.nfc.driver`
  (`pendingDriver`, `scene-state.ts`) says which of the two was staged last and is in the ring. Idle, a unit with a
  scanner (`unitInfo`'s `td1Device`) and no reader shows the empty lens. The
  shared NFC reader is in the unit's footer, right-justified and centered on the strip's height with its text to its left, so the target
  does not move when a tag arrives (`readerWidth` is the room the name and readings give up to it). `footerFit` (`unit-info.ts`) decides what a narrow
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
  `view-model.ts` gives Klipper's present time (`running: true`) where the printer's current state is shown, and otherwise the
  time of the recorded step, or of the last update folded into it (`settled_time`), with `running: false`. The shared
  NFC reader (`nfc-reader.ts`) asks for frames only while `running`, so a paused or loaded recording does not loop.

## Tests

- `core/frame.test.mjs` drives the real frame loop with a stub scene and clock, one frame at a time.
- `scene/scene-golden.test.mjs` draws every step of the fixtures with the real scene and holds a
  digest of the markup; a change meant to alter the drawing rewrites it with `UPDATE_SCENE_GOLDEN=1`.
- The spools are retained nodes, not in that markup: `tests/browser/spool.browser.mjs` covers them.
- The browser tests run against `dist/`, so build first (`make test-browser` does).

## Borrowed rules

The unit footer, the gate action menu and the tool mapping chart follow Mainsail Happy Hare
Edition's rules, logos and geometry. `unit-icons.ts` holds its vendor logos as SVG paths. When
changing one of these, check what Mainsail Happy Hare Edition does first; matching it is the point.
