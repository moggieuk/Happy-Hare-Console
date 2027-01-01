/*
 * Happy Hare Console
 * Frame loop
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The frame loop: what is on screen is moved on once a frame, and drawn again only when something asked
 *       for it
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// The store says what is playing; the page's own parts (the scene, the trace, the Live indicator) are handed in.
import { liveFrame, liveProgress } from './live-state.ts'
import { actionMotion, actionProgress, settleMotion, withMotion, motionActive, offcutHeld } from './live-action.ts'
import { scanMove } from './steps.ts'
import { homingHold, holdsAfterStep, nozzleArrivalTime, paceEject, playbackFrame, duration } from './playback-timing.ts'
import { homingPulse } from './filament-motion.ts'
import type { Motion } from './live-action.ts'
import type { SettingsStore } from './settings-store.ts'
import { finite } from './util.ts'
import { t } from './i18n.ts'
import type { Playing, Store } from './store.ts'
import type { LiveScene } from './types.ts'

type Still = Parameters<typeof actionMotion>[2]
// What the page hands in: its scene, and what to call as the frames go by
interface Scene {
  advanceSpools(now: number, playing: object): boolean
  ejectReach(gate: number): number | null
  returnRackWhenIdle(): void
  updateSpoolMotion(): void
}
interface Parts {
  now(): number
  // How many times faster than the wall clock `now` runs
  rate?(): number
  scene: Scene
  settings: Pick<SettingsStore, 'get'>
  indicate(): void
  followStatus(carryOn?: boolean): void
  followTrace(): void
  seek(index: number): void
  render(): void
  report(message: string): void
  schedule(frame: () => void): void
}

// How fast the animation's time runs. Only what was recorded is played faster, telemetry or status: the printer
// being followed is timed by its status as it arrives. Slow motion overrides both
export const animationRate = ({ recorded, speed, slow }: { recorded: boolean; speed: number; slow: boolean }) =>
  slow ? 0.1 : recorded ? speed : 1

// The animation's own time, which can be slowed without touching telemetry or simulator timing
export function createClock() {
  let rate = 1,
    time = 0,
    real = performance.now()
  function now() {
    const present = performance.now()
    time += (present - real) * rate
    real = present
    return time
  }
  return {
    now,
    setRate(value: number) {
      now()
      rate = value
    },
    rate: () => rate,
  }
}

export function createFrameLoop(
  store: Store,
  { now: clock, rate, scene, settings, indicate, followStatus, followTrace, seek, render, report, schedule }: Parts,
) {
  // UI, telemetry, and animation changes share the one loop
  const draw = () => {
    store.sceneDirty = true
  }
  // The reported action plays for as long as it lasts, live or replayed
  // Where the filament is reported to be in a frame: an unloaded tip is drawn parked whatever a macro then moves
  const reportedAt = (frame: LiveScene | null) =>
    finite(frame?.filament_position_live) ? frame?.filament_position_live : frame?.tips?.[frame.gate]
  // `still`, for a replayed step, is read from the updates; live, it is followed as the frames go by
  function actionPlayed(
    action: string | null | undefined,
    now: number,
    position: number | undefined,
    target: number | undefined,
    still: Still = null,
    eased = true,
  ): Motion {
    const progress = (store.liveAction = actionProgress(store.liveAction, action, position, now, target, !still))
    store.liveMotion = settleMotion(
      store.liveMotion || {},
      actionMotion(action, now - progress.start, still || { moved: progress.moved, ms: now - progress.stillSince }),
      eased ? now - (store.liveMotionAt ?? now) : Infinity,
    )
    store.liveMotionAt = now
    return store.liveMotion
  }
  // The step of the recording being played has ended: the next may follow
  function stepPlayed(playing: Playing, now: number) {
    const pulse = homingPulse(playing.event)
    if (pulse) store.sensorPulse = { ...pulse, start: now }
    store.played = playing.event.seq
    store.nextStepAt = now + homingHold(playing.event)
    store.playing = null
    if (
      holdsAfterStep({
        stepping: store.pauseAfterStep,
        held: store.holdAtEnd,
        offline: store.offline,
        atEnd: store.played >= (store.events.at(-1)?.seq ?? NaN),
      })
    )
      store.paused = true
    else store.replayingHistory = false
    store.pauseAfterStep = false
    followTrace()
  }
  function frame() {
    indicate()
    const now = clock()
    const spoolRunning = Boolean(store.playing) || (store.live && !store.paused)
    // An event jumped to is shown from its own state: what was last played is not what is on screen
    const jumped = store.viewMode === 'playback' && !store.live ? store.events[store.cursor] : null
    const spoolMoving = scene.advanceSpools(now, {
      espoolers: (jumped ? jumped.settled_state || jumped.state : store.displayed)?.espoolers,
      running: spoolRunning,
      session: store.session,
      scan: playingScan(),
      backward: Boolean(store.playing?.reverse),
    })
    const followed = store.viewMode !== 'live' || store.replay.following
    const replayed = store.viewMode === 'live' ? store.replay.frame(now) : null
    if (replayed) {
      // A step of the recorded status, not the printer as it is now
      const motion = actionPlayed(
        store.replay.action,
        now,
        reportedAt(replayed),
        undefined,
        store.replay.still?.(now) || { moved: false, ms: 0 },
        // An update jumped to is shown as it is: only a step being played eases
        Boolean(store.replay.playing),
      )
      const shown = withMotion(replayed, motion, (store.liveOffcut = offcutHeld(store.liveOffcut, motion, replayed)))
      if (shown !== store.displayed || replayed.homing) draw()
      store.displayed = shown
      if (store.replay.homed) store.sensorPulse = { ...store.replay.homed, start: now }
      store.replay.homed = null
      if (!followed && store.replay.following) followStatus(true) // Played to the end
    } else if (store.viewMode === 'live' && store.liveTarget) {
      const progress = liveProgress(now - store.liveStart, store.liveDuration, store.liveSettled)
      const frame = liveFrame(store.liveFrom, store.liveTarget, progress.fraction)
      const motion = actionPlayed(store.liveTarget.action, now, reportedAt(frame), reportedAt(store.liveTarget))
      store.displayed = withMotion(frame, motion, (store.liveOffcut = offcutHeld(store.liveOffcut, motion, frame)))
      if (progress.draw || store.sceneDirty || store.liveTarget.homing || motionActive(motion)) draw()
      store.liveSettled = progress.settled
    }
    if (store.viewMode === 'playback' && store.live && !store.paused && store.events.length) {
      if (!store.playing && now >= store.nextStepAt) {
        const event = store.events.find((e) => e.seq > store.played)
        if (event) {
          paceEject(event, (gate) => scene.ejectReach(gate))
          store.playing = {
            event,
            start: now,
            selectionGrip: store.displayed?.mmu_gripped ?? event.before?.mmu_gripped,
          }
          // Where it is asked for, a stretch of printing is played as a step alone: playback pauses on it, in a
          // stream too, and what is said over the scene stays up rather than passing and coming back
          if (event.printing && settings.get('pauseOnPrinting') === true) store.pauseAfterStep = store.holdAtEnd = true
          followTrace()
        }
      }
      const playing = store.playing
      if (playing) {
        // A step that is called out is held as long by the wall clock however fast the rest is played
        const ms =
          duration(playing.event, settings.get('bowdenSpeed'), settings.get('purgeSpeed')) *
          (playing.event.callout ? (rate?.() ?? 1) : 1)
        const arrival = nozzleArrivalTime(playing.event, ms)
        const total = Math.max(ms, arrival === null ? 0 : arrival + 500),
          elapsed = Math.min(total, now - playing.start)
        const f = total ? elapsed / total : 1
        const frame = playbackFrame(
          playing.event,
          playing.reverse ? total - elapsed : elapsed,
          ms,
          playing.selectionGrip,
        )
        playing.fraction = frame.fraction
        store.displayed = frame.state
        if (f === 1 && playing.reverse) seek(store.events.findIndex((e) => e.seq === playing.targetSeq))
        else if (f === 1) stepPlayed(playing, now)
        draw()
      }
    }
    if (store.sensorPulse) {
      if (now - store.sensorPulse.start >= 650) store.sensorPulse = null
      draw()
    }
    scene.returnRackWhenIdle()
    if (store.sceneDirty) {
      store.sceneDirty = false
      render()
    } else if (spoolMoving) {
      scene.updateSpoolMotion()
    }
  }
  // The scan the playing event belongs to, worked out once for each event
  function playingScan() {
    const playing = store.playing
    if (!playing) return null
    if (playing.scan === undefined) playing.scan = scanMove(store.events, playing.event)
    return playing.scan
  }
  // One bad frame must not end the animation loop: report it once and carry on.
  let lastFrameError = ''
  function animate() {
    try {
      frame()
    } catch (error) {
      const message = (error as Error).message
      if (message !== lastFrameError) {
        lastFrameError = message
        report(t('Errors.DrawingFailed', { message }))
        console.error(error)
      }
    } finally {
      schedule(animate)
    }
  }
  return { frame, animate }
}
