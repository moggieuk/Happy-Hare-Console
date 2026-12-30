---
name: telemetry-playback
description: Explains how the Happy Hare Console turns Happy Hare motion telemetry into animation steps — the happy_hare.motion record format, what a movement event's time, duration and requested fields mean, and the inferences the Console makes where telemetry is silent (NFC scan moves, an empty selected gate, sensor limits on the drawn tip). Use this whenever touching src/core/telemetry.ts, src/core/steps.ts, src/core/playback-timing.ts, src/core/scene-state.ts, src/core/overlay.ts or the fixtures, adding an animation that depends on a kind of move, debugging a tip that jumps, stalls or lands in the wrong place, or changing what the Console expects from Happy Hare's telemetry — even if the request only says "the filament jumps" or "the spool turns the wrong way".
---

# Telemetry playback

The Console never reads the simulator's filament coordinates. Every animated step is reconstructed
from Happy Hare's source telemetry, the same on a printer and in the simulator. `docs/README.md`
("Using the Console", "How telemetry is drawn") describes what is drawn; this file records what
is easy to get wrong.

## The record format is a contract with another repository

`TelemetryReplay` (`src/core/telemetry.ts`) accepts only records with `schema: happy_hare.motion` and
`version: 1`, and a loaded file must begin with a session snapshot. The producer is Happy Hare
(`extras/mmu/telemetry/`, documented in its `extras/mmu/telemetry/README.md`). Nothing in this
repository tests the producer, so:

- The sync controller's records (`sync_feedback`, `sync_feedback_reset`, `flowguard`, and the session
  record's `sync_feedback_history`) are the FlowGuard graph's and never steps: `TelemetryReplay.feed` hands them to
  `StreamFlow` (`src/core/flow-stream.ts`) and returns. They are in the sequence like any record, are
  sent only to a page that subscribes with `sync_feedback: true`, and there are thousands of them in a
  print, so anything that counts records (the event window, a recording's limit) counts them apart.
- An encoder's clog detection is not records of its own: it is more columns (`enc_...`) of the same
  `sync_feedback` updates, named by the reset, and all of them (with `d_mm`) for a unit with no buffer. A gate's
  updates are drawn as one `FlowView` at a time, `buffer` or `encoder` (`StreamFlow.views`, `history(gate, view)`).
  A trip with `source: 'encoder'` belongs to the encoder's graph; one that names no source is the buffer's.
- Do not start depending on a new field, label or sensor name without checking Happy Hare emits it
  on a printer as well as in the simulator.
- Prefer an explicit field over matching text. Where the Console does match text (below), say so in
  the code, because a reworded label in Happy Hare breaks it silently.
- The fixtures in `src/fixtures/` are simulator recordings: `ercf-vvd.json` and `emu.json` of `MMU_LOAD`,
  `MMU_UNLOAD`, `MMU_LOAD`, and `ercf-eject.json` and `boxturtle-eject.json` of an eject. Regenerate them from the simulator when the
  format changes; never edit them by hand.

## What a movement event's fields mean

After reduction, a movement event has:

- `time`: the timestamp of the **start** of the move, not its end. The end is `time + duration`.
  Computing the gap between two moves as a difference of `time` values is wrong.
- `duration`: elapsed seconds of the move.
- `requested`: signed distance; negative is a retract. Fall back to `distance` when it is absent.
- `state` and `before`: the full scene state after and before the move. Recorded states are
  authoritative at the endpoints; the Console interpolates only between them.

## Inferences, because telemetry does not say

**NFC scan.** There is no scan marker. `nfcScan` in `steps.ts` recognizes a scan move by a label
containing the word `NFC` or an endstop name containing `nfc`. `scanMove` extends this to the moves
that park the filament straight after a scan: same gate, each starting less than one second after
the previous move ended, traced back to a scan move. Only true scan moves pulse the tag rings; the
parking moves only turn the spool. Live status mode has no record of a scan and shows neither.

**Empty selected gate.** A selected gate with `gate_status` 0 and `filament_pos` 0 shows no
filament. The drawn tip is not cut: `withdrawTip` eases it into the spool over 450 ms, and back out
when the gate has filament again. Before this, an eject ended with a visible jump when the gate
turned empty and its entry sensor cleared.

**Sensor limits.** A clear presence sensor limits forward travel of the drawn tip and a triggered one
limits withdrawal. A limit is carried smoothly across a move so the tip never stalls and then jumps.
A gate exit or shared exit sensor the unit neither homes nor preloads on has no known position, so
it neither limits the tip nor raises a warning. Buffer and encoder sensors never limit the tip.

## Playing a step backward

Stepping back plays the same event in reverse (`store.playing.reverse`). Anything driven by the
direction of a move must take that into account; spool rotation does so with the `backward` flag
passed to `scene.advanceSpools`.

## Tests

Pure logic belongs in the `src/core/` module for its job (`steps.ts`, `playback-timing.ts`, `telemetry.ts`,
`scene-state.ts` and the like) with a test beside it. A
test that needs a realistic history should reduce one of the fixtures rather than hand-build events.
