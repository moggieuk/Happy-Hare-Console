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
import { homingHold, holdsAfterStep, nozzleArrivalTime, playbackFrame, duration } from './playback-timing.ts'
import { homingPulse } from './filament-motion.ts'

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
    setRate(value) {
      now()
      rate = value
    },
  }
}

export function createFrameLoop(
  store,
  { now: clock, scene, settings, indicate, followStatus, followTrace, seek, render, report, schedule },
) {
  // UI, telemetry, and animation changes share the one loop
  const draw = () => {
    store.sceneDirty = true
  }
  // The reported action plays for as long as it lasts, live or replayed
  // Where the filament is reported to be in a frame: an unloaded tip is drawn parked whatever a macro then moves
  const reportedAt = (frame) =>
    Number.isFinite(frame?.filament_position_live) ? frame.filament_position_live : frame?.tips?.[frame.gate]
  // `still`, for a replayed step, is read from the updates; live, it is followed as the frames go by
  function actionPlayed(action, now, position, target, still = null) {
    const progress = (store.liveAction = actionProgress(store.liveAction, action, position, now, target, !still))
    store.liveMotion = settleMotion(
      store.liveMotion || {},
      actionMotion(action, now - progress.start, still || { moved: progress.moved, ms: now - progress.stillSince }),
      now - (store.liveMotionAt ?? now),
    )
    store.liveMotionAt = now
    return store.liveMotion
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
      if (progress.draw || store.sceneDirty || store.liveTarget.homing || motionActive(store.liveMotion)) draw()
      store.liveSettled = progress.settled
    }
    if (store.viewMode === 'playback' && store.live && !store.paused && store.events.length) {
      if (!store.playing && now >= store.nextStepAt) {
        const event = store.events.find((e) => e.seq > store.played)
        if (event) {
          store.playing = {
            event,
            start: now,
            selectionGrip: store.displayed?.mmu_gripped ?? event.before?.mmu_gripped,
          }
          followTrace()
        }
      }
      if (store.playing) {
        const ms = duration(store.playing.event, settings.get('bowdenSpeed'), settings.get('purgeSpeed'))
        const arrival = nozzleArrivalTime(store.playing.event, ms)
        const total = Math.max(ms, arrival === null ? 0 : arrival + 500),
          elapsed = Math.min(total, now - store.playing.start)
        const f = total ? elapsed / total : 1
        const frame = playbackFrame(
          store.playing.event,
          store.playing.reverse ? total - elapsed : elapsed,
          ms,
          store.playing.selectionGrip,
        )
        store.playing.fraction = frame.fraction
        store.displayed = frame.state
        if (f === 1 && store.playing.reverse) {
          seek(store.events.findIndex((e) => e.seq === store.playing.targetSeq))
        } else if (f === 1) {
          const pulse = homingPulse(store.playing.event)
          if (pulse) store.sensorPulse = { ...pulse, start: now }
          store.played = store.playing.event.seq
          store.nextStepAt = now + homingHold(store.playing.event)
          store.playing = null
          if (
            holdsAfterStep({
              stepping: store.pauseAfterStep,
              held: store.holdAtEnd,
              offline: store.offline,
              atEnd: store.played >= store.events.at(-1).seq,
            })
          )
            store.paused = true
          else store.replayingHistory = false
          store.pauseAfterStep = false
          followTrace()
        }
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
      if (error.message !== lastFrameError) {
        lastFrameError = error.message
        report(`Drawing failed: ${error.message}`)
      }
      console.error(error)
    } finally {
      schedule(animate)
    }
  }
  return { frame, animate }
}
