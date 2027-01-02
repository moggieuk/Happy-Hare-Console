# Happy Hare Console internals

![The Console connected to the simulator (boxturtle2_ercf profile), mid-load on a BoxTurtle gate with its espooler assisting](console.jpg)

A standalone web application that animates Happy Hare's filament movement. It is a Vue 3 application
built by Vite into a flat `dist/` folder; it talks to a Moonraker-compatible API and has no dependency
on the simulator.

## Structure
| Folder | Holds |
|---|---|
| `src/core/` | The logic: no DOM access and no Vue, each module with its tests beside it. |
| `src/scene/` | The main view: `model/` works a frame out into a drawing and `parts/` are the Vue components that render it; `spool.ts`, `buffer-view.ts`, `td1.ts`, `nfc-reader.ts` |
| `src/engine.ts` | The session: what each stage of a connection shows, data sources, playback state and the frame loop, wired to the stores |
| `src/stores/` | Pinia stores, what the panels are drawn from: `settings`, `connection`, `ui` (layout, shut panels), `page` (source, messages, alert boxes, the mode line), `consoleLog`, `prompt`, `trace`, `capture`, `editor`, `library` |
| `src/composables/` | What components share: the published frame (`useFrame`), the engine and the scene as panels reach them (`useEngine`, `useScene`), the tooltip, the confirm dialog, pressed buttons, parameter links, and the pointer handling of a spool drag and of the tool map's edits |
| `src/components/` | `Panel` (placed by the layout, opened and shut), `SceneView` (the scene's `<svg>` and the menus of what is clicked in it), `GateMenu`, `SettingsMenu`, `LayoutEditor`, `SpoolStylePicker`, `ConfirmDialog`, `ActionPrompt` and the trace's rows |
| `src/panels/` | One component a panel: Connection, Playback, Tool mapping, Clog/Tangle, FlowGuard, Sensors, Runtime parameters, the playback window, Toolhead movement, Spoolman library, Movement trace, Status capture and Console |
| `src/styles/style.css` | The one stylesheet |

The engine's store is plain and is written many times a frame. Each drawn frame is worked out from it
by `view-model.ts`, drawn by the scene and then published as one `shallowRef`; the panels are computed
from that and from the stores, and ask the engine to act through `engine()`.

## Modules
The logic modules, in `src/core/` unless a folder is given:

| Module | Holds |
|---|---|
| `status-view.ts` | Status capture: each update kept as a replay step, and the way back to the printer from one |
| `editor-control.ts` | Runtime parameters: parameters and macro variables read and applied, and the unit they are for |
| `playback-control.ts`, `commands.ts`, `source.ts`, `recording.ts` | Seeking and playing steps and following the stream; G-code sent and its failures; the telemetry source's records; a loaded recording or status capture read and shown |
| `flow-meters.ts` | The clog and tangle meters: the encoder's dial and FlowGuard's, worked out from a scene state |
| `flow-history.ts` | What the FlowGuard graph is drawn from: one shape for a sync-feedback log and for the readings of a printer's status, which `LiveFlow` keeps to a limit |
| `flow-stream.ts` | Keeps the sync controller's records of the telemetry stream (`sync_feedback` and its kin), a gate at a time, as a FlowGuard history: a gate's runs joined end to end |
| `flow-log.ts` | Reads Happy Hare's `sync_<gate>.jsonl` (and its simulator's log) into a FlowGuard history, and writes one back out |
| `flow-graph.ts` | The FlowGuard graph's model: a history between two times worked out into lines, marks and scales, thinned to the width it is drawn at |
| `trace-rows.ts` | The rows of the Movement trace and Status capture panels and their timeline marks |
| `types.ts` | The shapes the modules pass between them: what Happy Hare reports, and the scene state made from it |
| `i18n.ts` | Text looked up by key in the active locale (`src/locales/`) |
| `action-prompt.ts` | A macro's `action:prompt` lines made into a dialog |
| `connection.ts` | The printer's socket opened, kept and retried, and the source behind it identified |
| `session.ts` | The one status subscription, the updates that arrive on it and the change from one view to the other |
| `transport.ts` | JSON-RPC over the printer's websocket: requests, their replies and timeouts, and the addresses they go to |
| `frame.ts` | The frame loop: what is on screen is moved on each frame and drawn again only when asked, and the animation clock |
| `store.ts` | Everything the app knows, in one object: its fields, what is worked out from them (`connected`, `atLatest`) and the resets several places share |
| `view-model.ts` | Everything one frame draws from, worked out from the store: the step shown, the mode line, the controls and what the toolhead chart draws |
| `scene/model/scene.ts` | The main view's model: `createSceneModel(hooks).render(view, settings)` works one scene state out into a drawing. It reads no sidebar input and writes no control. The render is a sequence of named parts (`path`, `rack`, `tips`, `sensors`, `devices`, `nozzle` and others, a module each) sharing one frame context |
| `scene/parts/` | The main view's components, one a part, under `SceneDrawing.vue`: each renders the drawing the model gives it |
| `readout.ts` | The macro names and the sensor and device chips |
| `telemetry-stream.ts` | The stream transport: subscribe, acknowledge, and never replay a repeated batch |
| `telemetry.ts`, `live-state.ts`, `live-config.ts`, `scene-state.ts` | Telemetry replay and live status, both reduced to the same scene state |
| `live-tip.ts`, `live-action.ts` | Where a status update allows the filament tip to be, and the reported action shown as a repeating motion |
| `status-replay.ts`, `status-log.ts` | The status updates a subscription has delivered: their replay steps, and the file they are saved to and loaded from |
| `pause-status.ts` | What an MMU pause means for the printer: the reason, the heater and the idle timeout countdowns |
| `alerts.ts`, `alert-text.ts` | The alert boxes beside the scene: their order, how long one that no longer applies stays, and what the notice and warning say |
| `scene-geometry.ts`, `parking.ts` | The scene's fixed geometry (the Bowden's path, the selector's lanes, the rack, the toolhead's range) and `sceneLayout()`, where a state's path is drawn and the scale along it, and where filament parks and the dimensions are placed |
| `filament-motion.ts`, `purge.ts` | Where the filament is drawn between two states, and the purge's color and pile |
| `steps.ts`, `playback-timing.ts` | Telemetry records made into the steps that are played, and how long each plays and what is drawn at each moment of it |
| `trace-text.ts`, `command-history.ts` | The words for a step and the scene's labels, and the console's recalled commands |
| `overlay.ts`, `editor.ts` | Pure helpers: the idle sensor overlay, editor commands |
| `path-measure.ts` | Length and point-at-length of the scene's paths, computed without the page |
| `unit-info.ts` | What the footer under each unit shows, worked out from live printer objects |
| `unit-icons.ts` | The vendor logos and climate glyphs, as SVG paths |
| `scene/nfc-reader.ts` | A unit's shared NFC reader: the tag it holds, its countdown and how it is drawn |
| `scene/td1.ts` | The TD-1 scanner: which gates pass through one, the color it last measured, and how it is drawn |
| `gate-menu.ts` | The action menu on a gate or the bypass: its commands and when each can be sent |
| `td1-menu.ts` | The action menu on a TD-1 scanner: its commands and when each can be sent |
| `nfc-menu.ts` | The action menu on a unit's shared NFC reader: its commands and when each can be sent |
| `bypass.ts` | The bypass's place in the scene state (the slot after the last gate) and its names |
| `ttg-map.ts` | The tool-to-gate mapping chart, as SVG markup |
| `composables/ttg-edit.ts` | Editing the tool-to-gate map and the endless-spool groups in that chart |
| `spool-library.ts` | The Spoolman library: every spool Spoolman knows and where each one is, as markup |
| `spool-drop.ts`, `composables/spool-drag.ts` | What dropping a spool on a gate or the library does, as G-code; and the pointer handling of the drag |
| `layout.ts` | Where the page's panels go: their order, which main panels are two thirds, half, a third or a quarter wide, and which side panels have been moved to the main area |
| `settings.ts` | What the Console remembers: each setting's usual value and what it may hold |
| `settings-store.ts` | Those settings kept in the browser and in the printer's Moonraker database |
| `toolhead-map.ts` | The toolhead movement chart: the build plate, the macros' positions, the path and its height, as SVG markup |
| `scene/spool.ts`, `scene/buffer-view.ts`, `simulator.ts` | Spool and buffer drawing, simulator calls |
| `composables/consoleMarkup.ts` | The mini console's lines: Happy Hare's output, with a small allowlist of markup |
| `live-indicator.ts` | The Live lamp, lit while what is shown is the printer as it is now |
| `util.ts`, `constants.ts` | Shared helpers, all pure, and Happy Hare's own values |

Everything in `src/core/` has no DOM access, and its tests (`*.test.mjs`) are beside it.

## Data sources
- **Live status subscription**: subscribes to Moonraker printer objects (`configfile`, `save_variables`, `mmu`, macros).
  Needs nothing from Happy Hare beyond `mmu.homing` and `mmu.config_changes`.
- **Telemetry stream**: follows the `server.mmu.telemetry.*` stream and overlays the latest sensor readings.
  The same status subscription stays in force in this view, so Status capture goes on recording and
  switching between the two views keeps it. Telemetry's own history is read again from the stream.
- **Loaded telemetry recording**: plays a saved recording (`.jsonl`) offline.

The Console needs Happy Hare 4.3.0 or later (`REQUIRED_VERSION` in `simulator.ts`). On connect it reads
`mmu_machine.happy_hare_version`; an older printer or simulator, or one without Happy Hare, is refused with the
reason shown in the Connection panel and is not retried until **Connect** is pressed. Loading a recording still works.

The Connection panel follows the source. A printer or the simulator shows **Data source**; it starts on the
telemetry stream when the source has one (the simulator always, a printer when Moonraker's `server.info` lists the
`mmu_telemetry` component) and otherwise the stream option is disabled with a note. **Save**, beside the trace's slider, shows only for
telemetry and is enabled once there are records. The simulator adds its profile controls. A loaded recording shows
only its file name.

The parameter editor sends `MMU_TEST_CONFIG` / `SET_GCODE_VARIABLE` through
`printer.gcode.script`, so it works against a real printer and the simulator alike.

## The unit rack
Every MMU unit is drawn side by side on one rack under the Bowden exit, and a unit with many gates wraps into rows.
The rack slides so the selected spool stays under the exit (a virtual-selector unit centres on it), and a gate change
slides it along with the existing selection animation. Narrow arrows at the panel edges appear when part of a unit is
off screen; they scroll the rack by hand until the next gate selection.

A selected gate that is empty shows no filament: what was drawn there (after an eject, say) withdraws into the spool.
During an NFC scan in telemetry playback the scanned gate's spool turns with the jogged filament, with or without an
espooler: the way an espooler assists on a forward move and the way it rewinds on a retract, through the scan and the
moves that park the filament straight after it. Rings pulse from the tag mark on its face during the scan moves. Live
status mode has no record of a scan, so shows neither.

A unit with a shared NFC reader (`nfc_reader` on its `[mmu_unit]`) shows it in the strip under the unit, at the right
and centered on the strip's height: `NFC` and then a small target with the red center of a spool's tag mark, which keeps its place when a tag arrives. A unit with an off-path TD-1 scanner (`td1_device`) and no reader shows that
there instead: `TD-1` and the scanner's lens, dark with a small x. A reading from the off-path scanner waits for
the gate loaded next on the same timer as a tag (`pending_td1`): its lens, in the color read, is in the countdown ring
with the time to its left and `TD n` under them, on the selected unit as a spool ID waiting is. Where a tag or spool
ID waits too, whichever was staged last, and so set the timer going, is in the ring and the other is just left of it.
A tag shown to the NFC reader is
held for the gate loaded next. While it is held the target pulses, a ring around it empties as the wait
(`spoolman_pending_id_timeout`) runs out, and in place of `NFC` is the time left and, under the time and target and right-justified with them, "deep read" or
"uid only", replaced by "Spool N" once Spoolman has resolved it. The time and ring turn orange for the last five seconds. Both connected modes show it, and a recording
replays it, the time standing still at the step shown. Its tooltip gives all that status holds of the tag: the uid, how it
was read, whether it is still on the reader, a TD-1 reading waiting with it, and the resolved spool's details from the
Spoolman library once that has been opened. What a deep read found in the tag's memory is not published, so is not shown. The countdown needs a Happy Hare that publishes
`pending_nfc_tag`; an older one shows the uid only while the tag is on the reader. A spool ID waiting with no tag behind it
(`MMU_GATE_MAP NEXT_SPOOLID=n`) belongs to no unit, so the selected unit shows it in the same place (the first unit
where none is selected), following the selection to another unit: the countdown ring with no pulse, around the unit's reader target where it has one and alone where it has none,
the time left to its left and "next spool N" under both; a reader's `NFC` gives way to the time. The idle reader, or nothing, returns when
the wait ends. The menu on a gate's spool or number is the same while something waits.

A TD-1 scanner in the filament path (`td1_devices` on its `[mmu_unit]`) is drawn on the tube as a small housing whose
lens is ringed by the spectrum. One in the Bowden is at the top of its straight run, just before it bends away: one that several
gates pass through, and a linear selector's gate's own. On a selector whose gates merge into the Bowden every gate's own
scanner shows on its tube, halfway from the top of the gears to its exit sensor.

On such a selector the sensors have set places. A gate's exit sensor is at the top of its tube's vertical section, and
past the bend above it where an unload or a preload parks 25mm or more back from it, which leaves room to show that
park: an unload's that long ends where the sensor would otherwise be. A park back from the shared exit sensor or the
encoder is drawn past the gate's bend. Wherever an unload and a preload park on the same side of the one sensor at
their own distances, on any selector, they share the room the scene has there: the longer of the two is at its far
end and the shorter in proportion to it, never closer than a few pixels. A preload past a gate's own exit sensor, where an
unload parks back from the shared exit or the encoder, is drawn on that unload's scale in the room short of its park. The shared exit sensor or the encoder is where the gates' tubes have merged; with both, the one the filament
meets first is there and the other halfway up to the scanner's place when they are 10mm or more apart, and they are
drawn close together when nearer or when their distance is not known. A linear selector's sensors are stacked and
open out for long parks and encoder offsets, as before. The lens shows the color last measured for the
gate (`gate_td1_color`): for a shared scanner the selected gate's. That is the reading Happy Hare has stored, not what
is in front of the scanner now, which is not published; the lens is dark with a small x when there is
none. The tooltip gives the serial, the color, the TD and how Happy Hare uses the scanner, and a disabled scanner is
dimmed. A scanner in the Bowden has the gate's TD, to two decimal places, in small type centered under its name, where the gate has one. Gates' own scanners on their tubes show the lens alone and share one name right of the last tube, with the selected gate's TD under it; the name is there only when the selected gate has a scanner. The off-path scanner (`td1_device`) is not on the path: the unit's footer shows it, above. Both connected modes show all of this; a recording does when made by a Happy Hare that
records the scanners.

## Simulator-only features
Profile switching and sensor toggles use `sim.console.*` RPCs that only
the simulator provides. The Console probes for them once on connect and hides those controls elsewhere.

## Running it
See the [repository README](../README.md) for installing it on a printer, running it against the Happy Hare
simulator and other ways to host it.

## Tests
`make test` from the repository root runs the logic tests (`make test-js`, plain `node --test` with no build), the
component tests (`make test-unit`, Vitest over `src/**/*.spec.ts`), the type check and the installer tests. The browser
tests, `tests/browser/*.browser.mjs`, are apart and run against the built site: `make test-browser-setup` once, then
`make test-browser`.

## Using the Console

The diagram follows the console session, including commands typed at the terminal
or sent from the browser. It shows the MMU and extruder gears, a compressed Bowden
path, configured switches and encoder/buffer state. Animation is reconstructed
from Happy Hare source telemetry in `src/core/telemetry.ts`; it never reads the
simulator's filament coordinates or stepper-observer hooks. This is a schematic
interpretation of commanded motion and sensor observations, not a melt simulation.

The trace records MMU gear/extruder moves, MMU-owned G1 extrusion, cutter hooks,
toolchange markers, filament state changes and relevant configuration edits.
Selector motion does not create animation steps. Logical movement records are published when each move completes, with start/end
states, actual travel and homing outcome. The Console queues and interpolates them.
Acknowledged WebSocket batches preserve event order even when the simulator
delivers them after a command returns. The simulator's pacing (`--pace`) makes
long moves easier to follow. Instant operations can finish before the browser's
next refresh, but their events remain available for replay.

**Previous**, **Next** and the timeline inspect captured state without rewinding
Happy Hare itself and stop automatic playback. **Play** animates the backlog and
then follows live events. While playing, that button becomes **Pause**, which
finishes the current step before stopping. **End, follow stream** skips the backlog.
**Show internal updates** reveals expandable diagnostic rows in Movement trace.
These retain their source sequence numbers but are skipped by playback, the
previous/next buttons and the timeline. Updates observed during a move are shown
for inspection without applying them to the preceding step.

Playback uses the resolved feed speed in the source telemetry, independently of
console pacing. The path is drawn shorter than it is, and by default fast Bowden
transfers play at twice their speed and purges at four times; the Bowden (x2, x4) and purge
(x4, x8) speed settings change that, and all off plays distance/speed time. The trace shows feed speed and marks
compressed transfers. Very short moves have a 120 ms visibility minimum;
retractions that release purge have a 650 ms minimum so the drop remains visible.
Acceleration is recorded but is not reproduced by the linear playback. With "Pause on each tool print" set,
playing forward stops on each step that begins a stretch of printing, until it is played again.

Parking is schematic: the sign of `gate_parking_distance` selects a small fixed
gap before or after the drawn exit endstop. Encoder-homed gates park a small
fixed distance before the encoder; encoder homing records `homing_overshoot_mm` for the displayed overshoot.
Final visual positioning obeys active presence sensors: clear sensors limit
forward travel, and triggered sensors limit withdrawal unless a detached fragment
explains the reading. Contradictory moves hold at the last safe position and show
a **!** with sensor details. Disabled sensors provide no constraint.

A gate exit or shared exit sensor that the unit neither homes nor preloads on is the exception: Happy Hare
does not say where it is, so it is drawn at a nominal place, lights from its reading alone, and neither
limits the tip nor raises a warning. A limit that does apply is carried smoothly across an animated move,
so the tip leaves from where it was drawn and arrives where the settled state draws it.

Ordinary presence sensors switch as the interpolated filament crosses their
location. Recorded states are authoritative at movement endpoints; disabled or
overridden sensors are not inferred from geometry. Buffer travel is inferred from
motor differences, constrained by its configured spring, travel limits and sensor
readings. Proportional readings and successful buffer homing establish its position;
equal synced travel preserves that position. A switch lets go later than it closes, so one
homed off leaves the piston where the move drew it, and while one stays closed the piston
follows what a gear draws back, for up to a quarter of the switches' range. Encoder labels
update at move endpoints.

**Record to log** (printers only, in Telemetry stream mode) runs `MMU_TELEMETRY MODE=...` and shows the
`mmu.telemetry_mode` printer variable (off, on or next toolchange only); see the telemetry README. **Save** exports the bounded source recording as JSONL. **Load telemetry**
opens that JSONL (or a JSON array/envelope of records) with the same replay reducer
used live, or a saved status capture (see Live view below): the file says which it is.
A file that is chosen or dropped, a gate's saved graph included, is first summed up in a dialog, and is loaded on **Ok** and
left alone on **Cancel**: what kind
of file it is, how long, its toolchanges and moves, and what it has of the sync controller and of FlowGuard's trips
(`src/core/file-summary.ts`).
The dialog also says when a recording was made and which print it is of, where Happy Hare's telemetry says so: the
session record's `clock_epoch` (the Unix time at which the clock its records are stamped with read zero) and its
`print_start` and `print_end` records, which are steps of the trace too ("Print started: cube.gcode"). A recording from
a Happy Hare without them has neither line.
Those two steps, and the step a toolchange in a print ends with once its filament is loaded ("Printing with T0
(gate 0)", which takes the place of the internal "Toolchange ended"), carry a `callout` and are said in a box over
the scene (`ScenePanel.vue`): played, the box fades in, is held and fades out over `CALLOUT_MS` of the wall clock
whatever the playback speed, and then playback goes on; stepped to, or played as one step, it stays. Where the
filament's unit has a sync-feedback buffer the box points at the FlowGuard panel, since the printing that
follows has no moves to play. Whether a print is under way is read from `print_state` in the replay state, so a
recording from a Happy Hare without it has no such step.
A print's start and end have a pill of their own in the trace ("print start", "print end") and a purple mark each on
its timeline (`timelineMarks` in `steps.ts`). Each stretch of printing has one too ("printing"), which says the tool,
the gate, the print's toolchange that led to it and which use of the gate it is: "T0 · gate 0 · toolchange 3 of 10 ·
use 2". A stretch begins where a toolchange in a print ends with its filament loaded; at the first state update after
a print that started on a loaded filament (one record is never two steps, so it cannot share the `print_start`
record); and where a gate is newly synced outside a toolchange (a hard `sync_feedback_reset`), which is a resume
after a pause or an EndlessSpool swap. The use is counted a gate at a time and so is the number of the run the
FlowGuard graph gives the same stretch. Telemetry does not say how many toolchanges a print will have, so "of 10" is
filled in when the print ends; the print's first load is not counted as a toolchange. While a called-out step is
played the playback heading names it, not the move before it (`annotatedStep`).
Several files given at once, a file that is not JSON at all, and any other file that cannot be loaded are refused in a
dialog that says why, and what is shown stays as it was.
Loading starts paused at the beginning. Printer controls are disabled,
live updates cannot overwrite the file, and playback stops at its end. The Console
continues working if the simulator disconnects after the page has loaded.
**Reconnect** (the Connect button) leaves the recording and reconnects to the current source. Files require a v2 session
snapshot; older motion-only JSONL and diagnostic trace files cannot be loaded.

The parameter editor works on the simulator and on a printer. Every edit is sent through
`printer.gcode.script` as `MMU_TEST_CONFIG` (or `SET_GCODE_VARIABLE` for macro variables),
so Happy Hare's own validation and change callbacks apply and the edit appears in
telemetry as a configuration change. The simulator lists parameters from the parameter
specifications and guards (including calibration where available). On a printer the list
is built from `configfile.settings` and `mmu.config_changes`: the machine and unit
parameter sections, and `toolhead_*` values; macro variables come from the macro
definitions in `configfile.config`. Types are inferred from the values, and invalid input is
rejected by the command itself. Hardware is not editable in this panel. Loaded macro tuning variables
appear under separate macro-name headers and are applied with `SET_GCODE_VARIABLE`.
Enter Python literals (for example `52`, `True`, or `[1, 2]`). Output variables,
saved state, and variables assigned by macro bodies are excluded from the editor.
The value type must stay compatible with the existing value.

Expand **Sensors and shared components** and click a sensor to enable or disable it.
Sensor toggles operate at the live end of the trace; use **End, follow stream**
first when inspecting history. These use `MMU_SENSORS`, including its persistence
within the temporary simulator session.

Each captured state includes its runtime settings, editable macro variables,
sensor enablement, and drawing geometry. Changes appear as a **config** entry
before the next activity, naming only the Klipper objects that changed (`mmu_machine`,
`gcode_macro _MMU_CUT_TIP_VARS`); tick **Show internal updates** for the variables and their
new values. Playback applies the recorded blade position and
sensor states before continuing. Returning to the beginning restores the initial
illustration without changing the running simulator. Parameter edits (`MMU_TEST_CONFIG`)
are reported at once, each as its own entry. Edits that raise no event (macro variables,
sensor off/on) are captured by the next state read (at an event, or 0.25 s after the last one), like
all other MMU state, so a change undone before then leaves no entry. A change recorded just after a
step, such as a selector's grip, is shown as part of that step. Exported traces include these settings and
configuration boundaries.

Choose a built-in console profile and select **Restart profile** to boot a
fresh session. Alternatively, **Load config** uploads the installed configuration directory with
one `printer.cfg` and its `mmu/` tree; choose the folder holding `printer.cfg`, or its `mmu` folder. This uses the existing installed-profile
loader and its include ordering; it is not a new config interpreter. Files are
copied to temporary storage, and the original files are never modified. As with
the simulator's `--profile`, saved variables are not imported. A failed boot attempts to restore
the preceding profile to its initial state. Restart clears the capture and any
runtime adjustments, so export the trace first if it is needed.

The simulator's `extruder_entry` geometry coordinate denotes the extruder gears.
Calibrated Bowden length runs from the gate homing point to those gears.
`toolhead_entry_to_extruder` places the optional entry sensor upstream of the gears;
it does not extend the Bowden or move the buffer's compression contact point.

## Unit footer

Under each unit's gate numbers the scene shows what Mainsail Happy Hare Edition shows there, by the same rules:

- **Logo and name:** the vendor's logo (Happy Hare's own for a vendor without one) and the unit's `display_name`
  beside it. "Show unit logos" and "Show unit names" in Settings hide either.
- **Climate:** temperature and humidity from the unit's environment sensor, and at the right the heater's
  target with a heating-coil icon, or a rotating-orbit icon while any of the unit's gates is drying or queued to dry.
- **Narrow units:** where the readings do not fit beside everything else, the strip gives up, in order and only as far
  as needed: the temperature and humidity icons, an idle shared NFC reader (one holding a tag, or showing a waiting
  spool, always stays), the logo, then the heater's icon and target. While the reader holds a tag or shows a waiting spool and even that is
  not enough, the readings and the name go too, leaving the reader alone. A strip that has given up anything but the icons has a tooltip anywhere along it with the
  name, vendor, readings, heater and reader.
- **Per-gate heaters or sensors:** the row shows the selected gate's values followed by `...`, and a tooltip lists every gate.

It is read from live printer objects (`mmu_machine`, the unit's heater and sensor objects, `mmu.drying_state`)
in both connected modes. A loaded recording has no connection, so it shows no footer.

The bypass (`MMU_SELECT BYPASS=1`, filament fed straight to the extruder) has a spool slot of its own, its pill reading
"BYPASS" with no border, for it has no gate state to show. It is the rightmost slot of the unit that shows it (`show_bypass` on its `[mmu_unit]`, published as
`has_bypass`); where no unit does, it stands alone as a single-slot unit on the right of the rack, a spool in the open with no glass cover (the Bowden fades out above it and the filament fades from its full color into the spool), with none of the
selected unit's gears, buffer or gate sensors on its path. Selected, the rack slides to it as to any gate. Its spool is
empty until the bypass is loaded, then full and in the color given with `MMU_GATE_MAP BYPASS=1`; the tooltip adds
whatever else is known of that filament. `MMU_LOAD` on the bypass loads the extruder alone, taking
the filament as offered up to its gears by hand: in telemetry playback the filament is at the gears, at once and without
rising from the spool, as soon as the command starts, then runs to the nozzle and through the purge as a gate's does; an unload replays
the tip forming and the withdrawal and leaves the filament at the gears, where it stays until another gate is selected.
Live status mode follows no position for the bypass, so places the filament by the state Happy Hare reports. It has no tool, takes no dropped spool and is not in the tool mapping. A
recording places it in its unit only if its Happy Hare recorded `has_bypass`; an older one shows it standing alone.

## Gate action menu

Clicking a spool or a gate number, while connected, opens a menu of commands for that gate. The rules for
when each can be sent are Mainsail Happy Hare Edition's (its gate menu and its MMU control buttons):

| Item | Sends | Can be sent when |
|---|---|---|
| Select | `MMU_SELECT GATE=n` | not the selected gate, and no filament is loaded |
| Change Tool | `MMU_CHANGE_TOOL GATE=n` | not the selected gate |
| Preload | `MMU_PRELOAD GATE=n` | the selected gate with nothing loaded, or another gate on a unit that can crossload |
| Load | `MMU_LOAD` | the selected gate, unloaded |
| Unload | `MMU_UNLOAD` | the selected gate, not unloaded |
| Eject | `MMU_EJECT GATE=n` | the selected gate, or another gate on a unit that can crossload |
| Check Gate | `MMU_CHECK_GATE GATE=n` | always |
| Scan NFC | `MMU_NFC_SCAN GATE=n` | the gate's reader is enabled, the gate holds filament and is not the loaded one, and nothing loaded is in the way (or the unit can crossload); shown only where the gate has its own NFC reader (a reader shared by the unit cannot be scanned this way) |

The bypass slot's menu has three items:

| Item | Sends | Can be sent when |
|---|---|---|
| Select | `MMU_SELECT BYPASS=1` | the bypass is not selected, and no filament is loaded |
| Load | `MMU_LOAD` | the bypass is selected, unloaded |
| Unload | `MMU_UNLOAD` | the bypass is selected, not unloaded |

Nothing can be sent while printing, with the MMU disabled, or when not connected. The menu closes on a
choice, Escape, a click elsewhere, the pointer leaving it, or after eight seconds. It reads `mmu`,
`mmu_machine`, `print_stats` and `idle_timeout` from live printer objects.

### TD-1 scanner menu

Clicking a TD-1 scanner, while connected, opens a menu for it. The scanner measures by itself; these ask Happy Hare
to use what it reads, whatever mode the scanner is in. A scanner in the filament path acts on its gate (a shared
Bowden scanner's is the selected gate):

| Item | Sends | Can be sent when |
|---|---|---|
| Measure | `MMU_TD1 GATE=n REGISTER=1` | shown for the loaded gate, whose filament is in the scanner |
| Measure · moves filament | `MMU_CHECK_GATE GATE=n TD1_UPDATE=1` | shown otherwise: the gate holds filament and nothing is loaded, or another gate's is and the unit can crossload |
| Apply measured color | `MMU_TD1 GATE=n SET_COLOR=1` | the gate has a measured color |
| Scan on every load: on / off | `MMU_TD1 GATE=n AUTO=1` / `AUTO=0` | always; offers the opposite of the scanner's mode |
| Disable scanner | `MMU_TD1 GATE=n ENABLE=0` | always; a disabled scanner offers only Enable scanner (`ENABLE=1`) |

The off-path scanner's lens in a unit's footer has its own:

| Item | Sends | Can be sent when |
|---|---|---|
| Apply waiting reading to gate n | `MMU_TD1 GATE=n REGISTER=1` | a reading is waiting, and a gate is selected that has no scanner of its own |
| Discard waiting reading | `MMU_TD1 CLEAR_PENDING=1` | a reading is waiting |
| Read now | `MMU_TD1 OFFPATH=1 UNIT=u READ=1` | always; reports the reading to the console |

Happy Hare does not publish whether the off-path scanner is enabled, so its menu cannot turn it on or off.

### Shared NFC reader menu

Clicking a unit's shared NFC reader in its footer, while connected, opens a menu for it:

| Item | Sends | Can be sent when |
|---|---|---|
| Read tag | `MMU_NFC SHARED=1 UNIT=u READ=1 DEEP=1` | always; reports the tag and its data to the console |
| Look up tag in Spoolman | `MMU_NFC SHARED=1 UNIT=u REGISTER=1` | a tag is on the reader; reports its spool, assigning nothing |
| Discard waiting tag | `MMU_NFC CLEAR_PENDING=1` | a tag is waiting |
| Disable reader | `MMU_NFC SHARED=1 UNIT=u ENABLE=0` | always; a disabled reader offers only Enable reader (`ENABLE=1`) |

## Tool mapping

The **Tool mapping** panel, under Playback, is Mainsail Happy Hare Edition's tool-to-gate chart with the same
geometry: tools on the left, gates on the right, a line from each tool to the gate it is mapped to, and a
lettered bracket for each endless-spool group of more than one gate. The selected tool's line, the selected
gate and that gate's group are highlighted. It is drawn from the scene's own state (`ttg_map`,
`endless_spool_groups`, the selected tool and gate), so it follows playback and works for a loaded recording.

The map and the groups are edited in the chart while it shows the printer as it is now: connected, the MMU
enabled, and the view following the printer rather than paused, playing or on a loaded recording.

- **Begin** with a click in the panel. A click on a tool or an arrow picks that arrow; a click on a gate picks
  every arrow that ends there. **Edit** shows in the heading while the edit lasts.
- **Remap** by dragging a gate onto another: the picked arrows that end on it go with it, or all of its arrows
  where none of them is picked.
- **Endless-spool groups** are changed by dragging a gate's group handle onto another's: the two gates are
  joined, or parted where they are already together. The handles are not offered while Happy Hare sets the
  groups itself (`endless_spool_auto_groups`).
- **Undo** takes back the last change and the edit goes on.
- **Apply** with Return. Nothing is sent until then: the changes are held and sent together, the map as one
  `MMU_TTG_MAP MAP=` and the groups as one `MMU_ENDLESS_SPOOL GROUPS=`. A click outside the panel, or ten
  seconds without a change, asks whether to apply or keep editing; after **Keep editing** the edit waits for
  Return or a click outside.
- **Escape** abandons the changes.
- **Reset**, shown when no edit is under way, puts the map and the groups back to their configured defaults
  after asking.

## Toolhead movement

The **Toolhead movement** panel, under the scene, draws the build plate from above with the toolhead's path
during an MMU command, and beside it a strip showing the height along that path.

- **Telemetry playback** draws every move Happy Hare recorded inside an MMU command, as commanded, so a park,
  a tip cut or a purge can be stepped through. Each `G1` or `G0` is one step in the Movement trace: a move
  that only travels (`toolhead_move`) lists its `TOOLHEAD` path, and one that also extrudes keeps its
  extrusion line with the path on a line below it. The header above the scene names such a step by what it moved
(`G1 · EXTRUDER`, `G1 · GEAR+EXTRUDER`, `G0 · TOOLHEAD`); the trace has the line itself. The toolhead is drawn speeding up from rest to the move's
  speed and slowing to rest again, at the acceleration recorded with it. A move that changes height plays for at least
  0.4 seconds, so a hop of a millimeter is seen rising rather than jumping. The path starts again at each load,
  unload or toolchange. A Happy Hare that records no toolhead moves still has the plate, the positions and
  the toolhead from status.
- **Live view** draws the position Klipper reports (`motion_report.live_position`, else `toolhead.position`),
  sampled as status arrives. A trail is laid only while Happy Hare reports an operation, and kept until the next.
- **Positions marked** are read from the macros' own variables: the parks of `_MMU_SEQUENCE_VARS` (a park that
  moves one axis only is a dashed line), the cutter pin of `_MMU_CUT_TIP_VARS` with where the cut starts and
  where the toolhead comes in to it, Blobifier's tray, brush, the point beside the brush it waits at and its
  shaker when that is enabled, and the position parking has saved. Parks set to the same place are each named, so each opens its own variable. Names of markers too close together to each have one beside it are stacked
  in a column next to them, each joined to its marker by a line. Point at one for its coordinates; click one set by a macro variable to open that variable
  in **Runtime parameters**. A linked parameter the chosen unit lacks, as one without a buffer lacks FlowGuard's, is looked for in the other units, and the panel says which it was found in.
- **The plate** is Klipper's travel, `axis_minimum` to `axis_maximum`, so an origin inside it is marked where
  it is. Klipper does not say which corner of the printer X 0, Y 0 is at: choose it with **Origin** in the
  panel's heading. It is remembered with the printer's other [settings](#settings).
- **The height strip** is scaled to the heights the path reaches, not to the whole axis, so a hop of a
  millimeter shows. As on the plate, earlier moves are dimmed and the move in progress is in the toolhead's
  color, with a dot at the current height. Its dashed lines are the plane parking moves in, the lowest
  that plane may be, and Blobifier's tray, purge start, brush and shaker heights; one set by a macro variable
  opens that variable when clicked.
  The chart keeps room for the park plane's name whether it is drawn or not, so it does not shift when the
  toolhead parks and returns.
- **Parked** shows in the panel's heading, open or shut, from when the park macro saves the toolhead's position
  until it is restored: what it parked for (toolchange, load, unload, runout, pause, cancel or complete) and how
  far the filament is retracted, as in `Parked for pause · retracted 2 mm`. The saved position is named with the
  height the toolhead returns to. A recording does not hold what the park was for, so it reads `Parked`.

## Clog/Tangle

The **Clog/Tangle** panel, which starts beside the FlowGuard graph and can be dragged to the side column, holds the two meters of the Happy Hare edition of Mainsail, drawn
from the same status. It shows whichever the selected unit has, and reads **n/a** for a unit with neither.

- **The encoder's meter**, for a unit with an encoder (`mmu_encoder`): the arc is how much of the clog detection
  length has gone without the encoder turning, the thick mark is the least headroom there has been, red when that is
  under the desired headroom (the red band at the dial's end), and the center reads the flow rate while detection is
  watching. Under it is how the detection length is set, **Auto** or **Static**, and the length itself. Hover for an
  analog encoder's reading.
- **FlowGuard's meter**, for a unit with a sync-feedback buffer: the arc runs from the top toward **TANGLE** on the
  left or **CLOG** on the right as `mmu.flowguard.level` goes from -1 to 1, the two thin marks are the furthest it
  has been each way (`max_tangle`, `max_clog`), red in the last fifth. The center reads ACTIVE or OFF, the flow rate
  where the buffer has a proportional sensor, or in red what tripped it. While tangle prevention is acting it says so
  beneath, and **BOOST** when boosted. Hover for the drive in force and, with a proportional sensor, the rotation
  distance correction and calibrated flow rate.

Each dial is named in a small frame beneath it, **Encoder** or **Sync feedback buffer**. A meter is dimmed while its detection is off, or is not watching and the print is not paused. Telemetry records carry
the encoder's status but nothing of FlowGuard, so a recording played offline has the encoder's meter only. In the
Telemetry view of a connected printer both meters are the printer's own status while the view follows the stream.
A step stepped back to, or played from a recording, has the meters of where it ends: a gate change is drawn from the
gate it left, and the meters do not go back there with it.

## FlowGuard

The **FlowGuard** panel, in the main area and shut until it is wanted, is the graph Happy Hare's
`make plot_sync` draws of a `sync_<gate>.jsonl` (written with `sync_feedback_debug_log: 1`), with the same lines,
marks and scales. It is drawn from one of three sources:

- **A log**: drop a `sync_<gate>.jsonl` anywhere a recording can be dropped, or choose **Load**. A log has
  everything the graph can draw. The simulator's own log (`utils/sync_feedback_sim.py`) is read too.
- **The telemetry**: Happy Hare can put each update of the sync controller in the telemetry stream, as records
  that are never steps (`sync_feedback`, one update, its numbers in `v` in the order a reset names;
  `sync_feedback_reset`, the controller starting again, `hard` where a gate is newly synced; `flowguard`). What
  Happy Hare kept from before a baseline, half an hour of printing, is in the session record's
  `sync_feedback_history`. The Console asks
  for them when it subscribes (`sync_feedback: true`), since a page that did not know them would make a step of
  each. They have everything a log has, and are kept a gate at a time: a gate's runs are joined end to end, with
  the time other gates were printing left out and a line where two runs meet (**Change** in the key), which says
  which run begins there ("Use 2 · T3") when it is pointed at. The panel's heading names what is drawn ("Gate 2 · T2 · unit0 ·
  loaded"), and its **Gate** list chooses: **Follow**, which is the gate that is selected and so changes with a
  toolchange (the gate the updates are nearest to where the selected gate has none), and reads "Following (Gate 2)" while it is chosen, or one gate, which stays. The list is as wide as its widest entry, whichever is chosen. They are saved with **Save telemetry** and a recording that has them draws
  the graph when it is loaded: Follow is then the gate selected where the recording is being played, with a line at
  the start of the run that the toolchange being played leads into, so stepping to the next toolchange moves the
  line or changes the gate. The Clog/Tangle panel's FlowGuard dial, which a recording has no status for,
  is drawn of the update the pointer is on in the graph, and otherwise of the last update of the run being played.
- **One gate's file**: the panel's **Save** writes the gate drawn as `mmu-sync-gate<N>.jsonl`, the records the
  stream had under a first line that says what it is (`sync_feedback_file`). **Load**, or dropping one on the page,
  draws it alone: the heading reads "File: …", there is no gate to choose, and the scene and its timeline are left
  as they were. The **Live** (or **Recording**) button puts it away, as loading a recording does. A stream is started again from a checkpoint after 14,400 of them (two hours
  of printing); Happy Hare then sends what it kept again.
- **Live**, where the telemetry has none of those (an older Happy Hare, or the status data source): while a
  printer is followed, what its status says of sync feedback and FlowGuard is kept (the newest
  20,000 readings, a run of identical ones as its first and last) and drawn as it arrives. Status has the sensor
  reading and its estimate (`sync_feedback_bias_raw`, `sync_feedback_bias_modelled`), FlowGuard's level, whether
  it is watching, what tripped it, and the rotation distance's correction in percent. It has no rotation distance
  in mm, autotune points, controller notes or headroom in mm: those need a log. The readings are lost when the page
  is reloaded.

**An encoder's clog detection** is drawn by the same panel, from the same updates. Where a unit has an encoder,
Happy Hare adds its numbers to each `sync_feedback` update as more columns (`enc_headroom`, `enc_min_headroom`,
`enc_detection_length`, `enc_flow_rate`, `enc_active`), and a reset says of the encoder its `name`,
`desired_headroom` and `detection_mode`; a unit with an encoder and no buffer sends updates of those columns and
`d_mm` alone. No update is added for it, so a stream has no more records than without. A gate's updates are then
drawn as one of two graphs (`FlowView`), never both: the buffer's, as below, or the encoder's, with a **Buffer |
Encoder** switch in the panel where the gate has both. The encoder's graph has, on the left in mm, **Encoder
headroom** (the extrusion left before a clog is declared, dashed where detection was not armed), **Minimum headroom**
and **Detection length**, over a band that is the headroom it is meant to keep; and on the right **Flow rate** in
percent. A trip says which detector made it (`source: encoder`) and is drawn on that detector's graph. On the gate's other graph it is a thin dashed line ending in a ring, which the legend's **Trip** and the ring say is the other detector's when pointed at, as the heading does ("Tripped: CLOG (encoder)"). Each dial says its own detector's trip, whichever graph is drawn, and the encoder's then reads what it tripped on in red. Which detector it was is `flowguard.source` in the printer's status (`buffer` or `encoder`), and a recording's dials are given the same: a Happy Hare whose status does not say it reports a buffer's trips only, on the buffer's dial. Where a trip and the reset after it are two updates at one moment, the one read when it is pointed at is the trip. Changes
between runs, the zoom and the overview are common to both. The encoder's dial follows the pointer on the graph of
a recording, as FlowGuard's does, whichever graph is shown. An older Happy Hare sends no such columns, and the
encoder then has its live dial and no graph.

What is drawn, against time along the bottom:

| | |
|---|---|
| Left scale | **RD** (`rotation_distance`) and **RD tuned** (`rd_tuned`) in mm, at least a quarter either side of where it started. Live, the rotation distance's correction in percent |
| Right scale | **Sensor** (`sensor_reading`) and **Sensor UI** (`sensor_ui`), from -1 (tension) to 1 (compression), and **FlowGuard headroom**: the relief headroom as its share of the most there was, from -1, all of it, to 0, none, where a line is drawn. Each entry of the legend says what it is when pointed at, and the parameter named in what tripped FlowGuard is a link to it in Runtime parameters while a printer is connected: in the unit that holds the gate FlowGuard was watching, or for a log the gate its name gives. Live, FlowGuard's level in its place, which trips at -1 and 1 |
| Top scale | The extruder's distance: round distances, each at the time the extruder reached it, so the scale is not an even one. **Signed**, beside the scale's title, reads forward less back. The short marks under it are when the extruder moved |
| Marks | Green dots where autotune suggested a rotation distance (hover for why), × on the rotation distance where the controller noted an extreme bias, × along the foot where FlowGuard was not watching (a load, an unload, a purge), a dashed line where the controller was reset, and a heavy red line where FlowGuard tripped, at which the traces are broken so that none is joined to what the controller says once it starts afresh, ending in a dot on the time scale. Its reason is said in a box under the legend, where it moves nothing above it, and only while it matters: while the trip is pointed at on the graph or is within 12 px of the pointer (and for a moment after the pointer leaves, or while it is on the box, so that the parameter it names can be followed), and while a printer that is followed still reports the trip in `flowguard`, which Happy Hare does for as long as the print it paused is paused. A trip the gate's other detector made is said with which it was ("CLOG (encoder)"). The legend lists the usual traces, then the marks, then the debug traces |
| **Show flowguard debug** | A debug setting (Ctrl-D in the open Settings menu), off unless asked for, so that the graph is the same clean one whatever wrote the log. It adds the controller's workings where the log has them (`rd_ref`, `rd_ref_smoothed`, `rd_target`, `x_est`, `c_est`) and what only the simulator knows (`rd_true` and the Bowden spring, with a scale of its own, marked every 2 mm) |

A long print is thousands of updates, so the graph zooms along time (never up and down): drag across it to zoom in
to that stretch, pinch or hold Ctrl and turn the wheel to zoom about the pointer, scroll sideways or use the arrow
keys to move along, and double-click or **Show all** for the whole of it. The zoom's buttons are in the plot's top
right corner, faint until pointed at. The strip beneath, as wide as the plot so that the two line up with all of it shown, shows the whole history
with the part in view marked, and that mark can be dragged. Where there are more updates than pixels each pixel
column keeps its lowest and highest value, so a spike one update wide is still drawn. Following a printer, a
zoomed view that reaches the newest reading keeps up with it.

Hover reads every trace at that time. Each trace in the legend is a button that hides or shows it. **Save** writes
what is drawn as a `sync_<gate>.jsonl`, which loads back here; a saved live history lacks the rotation distance
`make plot_sync` needs to draw it.

## Panel layout

**Panel layout** in the settings menu is a small map of the page, to scale: the side column's panels on the left
and the main area's on the right, the side column as wide as a third of the main area. Drag a tile to move its
panel, the playback window included. Click a main tile to switch its panel between full, two thirds, half and third width (such a tile has a mark in
its corner); the
playback window is always full width. A panel joins the row before it where that row has room, so two halves, three
thirds, or a half and a third sit side by side, as tall as the tallest of them would be alone, and are opened and
shut together. Where a row has room left over, its last panel has it: the map shows that with an arrow to where the
panel ends (not after a panel of a fixed width, which stays the width it is), and another panel can still be put
there: one too wide for the room is made the widest that fits while it is held there, and has its own width again
when dragged on.

A side panel can be dragged into the main area, where it is a third wide and never wider than it is in the side
column, and back: where the page has the window's width, the other panels in its row have what it leaves. The
Clog/Tangle panel starts there, to the left of the FlowGuard graph, and is narrower still: its meters are one above
the other, so the graph has the rest of the row. Its
contents keep the size they have in the side column and sit in the middle of the panel when that is taller; the
Sensors panel alone uses the room it is given, and there its width can be changed with a click like a main panel's. Back in
the side column it has that column's width again.

The Console can be dragged the other way, into the side column, where it is that column's width and as tall as its
contents; back in the main area it is the full width again.

With every side panel moved to the main area the side column is gone from the page and the main area has its room
too. The map then shows only a faint outline where the column was: drag a side panel's tile there, or anywhere to
the left of the main tiles, to have the column back. While the column is empty a row holds four panels, not three:
a click offers quarter width after third, and a panel of a fixed width takes a quarter of a row, so four of those
fit one. A panel keeps its quarter when a panel is put back in the side column, where it is a third for as long as
the column has anything in it, so a row of four becomes three and the fourth goes to the next.

Movement trace and Status capture take the same place and width, since only one of them shows at a time. A panel
that is not on the page for now (no gates, not in Live view) is dimmed in the map and can still be placed. The
Spoolman library is a drawer at the foot of the playback window and has no tile. Under 800px wide, where the page is
one column, every panel is full width.

**Use the window's whole width** lets the page grow past its usual 1400px: the side column keeps its width and the
main area has the rest. The playback window grows no larger than it is at the usual width; a wider one shows more of
the spool rack instead, with more gates to a row. The layout's **Reset** puts the panels back where they started and
turns this off again, and folds **Sensors & Components** away as it starts. An address that ends in
`?expand=true` has the whole width whatever is set, and the choice is then shown ticked and dimmed: the entry the
installer adds to Mainsail's navigation opens the Console that way, to fill its frame.

Toolhead movement, Movement trace (and Status capture) and the Console can be made taller or shorter: drag the
handle along the panel's foot, or focus it and press the Up and Down arrows; double-click it for the usual height
again. Panels side by side have one height, so a change to one is a change to all, and none is shorter than a
side panel in the row, whose contents are a fixed size. A shut panel has no handle.

The layout, these heights included, is [remembered](#settings); **Reset** returns to the usual one. Panels are placed for the eye only:
the Tab key still goes through them in their usual order.

## Settings

Everything chosen in the Settings menu is remembered, apart from its Debug group: the theme, the spool type, shadows,
viewing angle and spacing, what the scene shows, the event window size, the playback speeds and the Spoolman
library's place. So are the panel layout, which panels are shut and the toolhead chart's **Origin**.

They are kept in two places:

- **On the printer**, in Moonraker's database (namespace `happy_hare_console`, key `settings`), so another browser
  that connects to the printer gets them. Nothing is added to Klipper.
- **In the browser**, so the page is drawn right before it connects and when a telemetry file is played with no
  printer.

When the Console connects, the printer's copy replaces the browser's; a printer that has none is given the
browser's. A change is saved in the browser at once and on the printer a moment later. Two things follow:

- A change made while not connected (a telemetry file is loaded, or the printer is away) stays in the browser and
  is replaced by the printer's copy at the next connection.
- Moonraker does not tell a page that the database changed, so a second browser open on the same printer sees a
  change when it next connects or reloads.

The printer's address is remembered by the browser only, once it has connected: it is needed before the printer can
be asked anything, and the address that reaches a printer differs from one browser to the next.

## Modes and panels

The Console has two independent modes, identified at the top left. Simulator
connections default to telemetry playback; other connections default to live view.
Explicit mode choices survive reconnects. To open a recording, select telemetry
playback and use **Load telemetry**:

- **Live view** uses Moonraker object queries/subscriptions only. Where the gate's
  Bowden length is calibrated and Happy Hare reports `mmu.filament_position_live`,
  that position places the filament tip: a load counts on from the gate park, and an
  unload that began in the extruder is read back from the nozzle, which is how Happy
  Hare re-sets the position as it unloads. `mmu.filament_pos` and the sensors bound
  it. Happy Hare restarts the position from zero without saying so; landing on zero,
  or a step of more than 25mm against the direction of travel, is taken to be that.
  An uncalibrated gate (labelled "Uncalibrated" and drawn at a nominal 700mm),
  or a Happy Hare that does not report the live position, follows `mmu.filament_pos`
  and `mmu.bowden_progress` instead, so its tip moves between the places each state
  stands for. Transitions between updates are cosmetic. Heater targets, encoder readings,
  proportional buffer values and sensor states update directly from subscriptions.
  **Status capture** takes the place of Movement trace and lists every change the
  subscription reports for the `mmu` objects as it arrives (latest 500 rows),
  starting with the full status the subscription begins from (one collapsed,
  expandable entry per object); it
  is emptied when Klipper or the simulator profile restarts. The
  playback speed settings are hidden, since live status is always real time.
  The playback controls, titled **Status playback** here, step back through those
  updates: each one is kept with the scene it produced, the one being shown is
  highlighted in Status capture, and clicking a row or dragging the slider under the
  panel goes to it. Toolchanges are marked on the slider. Play replays the updates as
  far apart as they arrived and returns to the printer when it reaches the latest;
  Live returns at once. This is only what the page has seen since it subscribed: the
  latest 5,000 updates, which is more than the panel's 500 rows still list. **Event
  window size** in Settings changes that to between 500 and 10,000; the choice is
  [remembered](#settings), and lowering it lets the oldest updates go at once. The same setting is
  how many telemetry records the Telemetry stream keeps before it starts its capture
  again from the current state. Each panel's title tooltip states the size in force.
  A filament ejected from a gate, or preloaded into one, is animated in both views from
  the gate map, with no event of its own: a gate with filament going empty with its
  spool's weight cleared, or an empty gate no longer empty, while the filament is being
  worked on. In the Telemetry view that is during a move; in the Live view a homing move
  or an action is under way, or the tip moved. An eject takes the filament back into its
  spool and fades the spool to empty, shown in Movement trace as a "gate emptied" row; a
  preload fades the spool in as its filament arrives. The same change with nothing moving
  is the gate map edited (`MMU_GATE_MAP`), and like any other gate map change it shows
  at once with no animation and no row.
  A purge is drawn while Happy Hare reports the Purging action. Status carries no
  extrusion, so the amount comes from `filament_position_live` where the extruder is
  the stepper it follows, and otherwise from the suggested `toolchange_purge_volume`,
  taken from the second update of the purge. A load is drawn stopping at the melt left
  in the nozzle, and the purge pushes the filament through it. The pile falls when the park macro reports its retraction
  (`retracted_length`), or the filament is no longer loaded. Happy Hare reports the
  loaded filament as what remains in the nozzle before it has purged, so the nozzle
  keeps the color it had until the purge, or until a print carries on without one.
  Extrusion while printing is not drawn.
  The heading gives Happy Hare's own `filament_position_live`, where telemetry gives the modelled tip.
  **Save**, beside the slider, exports those updates as JSONL: the MMU's
  startup configuration, then each update, the first as a complete status. When earlier
  updates have been trimmed or cleared, it also carries where the tip had been put, so
  the capture reloads as it was shown.
  **Load telemetry** opens it as a Status playback, offline, exactly as it was seen.
- **Telemetry playback** uses only the loaded JSON/JSONL recording, or the
  simulator's piped telemetry stream. Current printer status never changes an
  old recording. Playback controls and the movement trace appear in this mode.
  While following the stream at rest (not paused, not animating, no move in
  progress) the Console also subscribes to `mmu.sensors` and shows those readings
  on the live end, so a sensor toggled or triggered while idle appears at once
  instead of when the capture's next read records it (`overlay.ts`). Nothing else is
  overlaid, and the recorded state carries the same values.

The Connection panel accepts a printer/simulator URL (default: the server hosting
this Console). The parameter editor works on a real printer
because it only sends `MMU_TEST_CONFIG` and `SET_GCODE_VARIABLE`.

Live view needs no Happy Hare specific configuration object. `live-config.ts`
builds the machine description from state Klipper already publishes (see
`extras/mmu/telemetry/README.md`).

`live-state.ts` adapts subscriptions without retaining history; `telemetry.ts`
reduces recordings. Both use `scene-state.ts` for scene geometry and share the SVG
components. New movement recordings omit heater target changes; old recordings
containing these fields remain readable. Run the live browser regression with
`node --test tests/browser/live.browser.mjs` (after `make build`) using the same Playwright/Chrome
settings as the spool browser test below.

## How telemetry is drawn

The Console holds the severed fragment until an advancing filament end pushes it.
A fragment already there when telemetry starts is placed from `filament_cut_fragment_position`
(its cut end, in mm from the nozzle) when Happy Hare reports one, else against the melt.
A withdrawn nozzle tip has a schematic cone and approximately 15mm hair; cutting
transfers that shape to the fragment and leaves the attached end square. Residual
melt stays at the nozzle. These shapes are illustrations, not measured tip geometry.

Each selector movement (the stepper moving the carriage, the servo changing grip, rail homing) is a
visible step with its own **selector** pill, paired from the `selector_movement_start` and
`selector_movement_outcome` records. Like a filament move it is anchored at the start of the move
(the sequence and time of the start record), carries the outcome data, and its completion is an internal
marker; an unfinished start is held back until its outcome arrives. It has no animation of its own and no
artificial delay. While it
plays, or when you step onto it, the notice box shows a summary such as
`Selector: Positioning selector 4.2 → 46.2 mm (0.19s)`. After a stepper move the next step is normally the
gate change, which still owns the rack-slide animation: the box stays up through the slide, with
`· Gate 0 → 2` added, and until you leave that gate change. The notice is blue with an "i", unlike the amber
"!" warnings, and a sensor warning always keeps the warning look. A selector pair inside a filament move
stays internal, and a lone servo move is not left behind while following the stream at rest.
Configuration changes are included in telemetry. **Show internal updates** also
adds expandable raw telemetry details to each trace entry; movements expose both
the start and outcome messages without changing playback selection.

Console snapshots retain `raw_state`/`raw_before` separately from displayed states.
A forward move with stationary extruder motors stops the displayed tip at the
configured gear position, while motor travel continues. The calibrated Bowden endpoint is the extruder gear position;
`toolhead_entry_to_extruder` locates the entry sensor upstream of it. Clear enabled presence
sensors bound occupied filament; buffer and encoder sensors are excluded. The
source does not report a continuous physical tail coordinate, so runout-tail
geometry is not reconstructed. These are
visual constraints: they do not change simulator physics, homing results or source
telemetry. Extruder-fed travel beyond the configured nozzle accumulates as
`extruded_mm` and grows a shaded purge coil. Retraction leaves deposited filament
in place and recovering that retraction does not count as new extrusion. The
recorded amount is input-filament length. The nozzle selector converts it to an
equivalent round strand using `length * (1.75 / nozzle_diameter)^2`, defaulting to
0.4mm, for the purge animation and strand-length label.
The non-modeled nozzle exit fills downward over 0.5 seconds after the true tip
reaches zero. Purged material blends to the incoming color over the next 2mm of
extrusion; waiting or retracting does not recolor material already deposited.

Coil size and blending are schematic, not a melt-flow model. A full coil falls
behind the lower screen and the next coil starts growing. Any actual extruder
retraction detaches accumulated purge within that movement's animation; gear-only
retraction does not. What a purge left at the nozzle also falls as printing begins, at the
step that says what is printed with: nothing draws the filament back before a print carries
on, and the next retraction is the unload that ends that stretch. There is no separate
purge-release animation event.

The Console’s previous/next toolchange buttons navigate these markers; the
previous button returns to the current operation’s start before moving to an
earlier operation. Older recordings without markers disable these buttons.

## Fixtures and browser tests

The replay fixtures under `src/fixtures/` are simulator recordings: `ercf-vvd.json` and `emu.json` of
`MMU_LOAD`, `MMU_UNLOAD`, then `MMU_LOAD`, and `ercf-eject.json` and `boxturtle-eject.json` of an eject.
They contain source records only. Tests compare batched live reduction with JSONL
loading and exercise every interpolated movement endpoint.

`scene/parts/SceneDrawing.spec.ts` draws every step of those fixtures with the real model and
components, settled and half played, fresh and with one scene kept from step to step, and holds a
digest of each drawing's nodes in `fixtures/scene-golden/`. A change meant to alter the drawing
rewrites them: `npx vitest run -u src/scene/parts`.
The spools themselves are not in those drawings: they are retained nodes, covered by the browser test below.

The browser tests run in CI on every pull request. The spool browser regression compares retained SVG updates with fresh
renders across styles, fill levels, viewing angles, and rotation. With Playwright
and Chromium available, run `node --test tests/browser/spool.browser.mjs`.
Set `PLAYWRIGHT_MODULE` to its module path and `CHROME_PATH` to a Chrome executable
when using external installations. It also checks that motion preserves geometry
nodes and unchanged props do not write to the DOM.
