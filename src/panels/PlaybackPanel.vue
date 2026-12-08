<!--
  Happy Hare Console
  Playback panel

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: The same buttons step through telemetry, or in the Live view through the recorded status updates

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted } from 'vue'
import Panel from '../components/Panel.vue'
import { engine } from '../composables/useEngine'
import { useFrame } from '../composables/useFrame'
import { ARROWS, ARROWS_BACK } from '../core/playback-timing.ts'
import { usePage } from '../stores/page'
import { t } from '../composables/useI18n'

const page = usePage(),
  frame = useFrame()
const live = computed(() => page.viewMode === 'live')
const title = computed(() => (live.value ? t('Panels.Playback.StatusTitle') : t('Panels.Playback.Title')))
const busy = computed(() => Boolean(frame.value?.running || frame.value?.stepping))
const first = computed(() => (frame.value?.index ?? 0) <= 0)
const last = computed(() => !frame.value || frame.value.index >= frame.value.count - 1)
// Following in the Live view, the play button pauses on the latest update; there is nothing after it to play
const off = computed<Record<string, boolean>>(() => ({
  beginning: first.value,
  previous: first.value,
  next: last.value,
  'play-step': busy.value || last.value,
  'play-previous': busy.value || first.value,
  'previous-toolchange': !frame.value?.previousToolchange,
  'next-toolchange': !frame.value?.nextToolchange,
  replay:
    !frame.value ||
    (live.value ? !frame.value.status?.count : frame.value.pauseAfterStep || (!frame.value.running && last.value)),
  live: live.value && Boolean(frame.value?.status?.following),
}))
const playLabel = computed(() =>
  frame.value?.running
    ? t('Panels.Playback.Pause')
    : page.offline
      ? t('Panels.Playback.PlayRecording')
      : t('Panels.Playback.PlayStream'),
)
const endLabel = computed(() => (page.offline ? t('Panels.Playback.EndOfRecording') : t('Panels.Playback.EndOfStream')))

// An arrow key steps, with Shift it plays the step, and with Ctrl it goes to the next toolchange that way
function arrows(event: KeyboardEvent) {
  if (
    event.defaultPrevented ||
    event.altKey ||
    event.metaKey ||
    (event.ctrlKey && event.shiftKey) ||
    !ARROWS.includes(event.key) ||
    !engine().arrowSteps(event.key)
  )
    return
  if (
    (event.target as Element).closest?.(
      'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="slider"]',
    )
  )
    return
  const back = ARROWS_BACK.includes(event.key)
  const control = event.ctrlKey
    ? back
      ? 'previous-toolchange'
      : 'next-toolchange'
    : event.shiftKey
      ? back
        ? 'play-previous'
        : 'play-step'
      : back
        ? 'previous'
        : 'next'
  if (off.value[control]) return
  event.preventDefault()
  engine().press(control)
}
onMounted(() => document.addEventListener('keydown', arrows))
onBeforeUnmount(() => document.removeEventListener('keydown', arrows))
</script>

<template>
  <Panel
    id="sidebar-playback"
    tag="section"
    class="card"
    panel="playback"
    :name="t('Panels.Playback.Title')"
    :aria-label="title"
    :hidden="!page.ready"
  >
    <template #heading
      ><h2 id="playback-title">{{ title }}</h2></template
    >
    <div class="playback-row">
      <button
        id="beginning"
        :data-tooltip="t('Panels.Playback.Beginning')"
        :aria-label="t('Panels.Playback.Beginning')"
        :disabled="off.beginning"
        @click="engine().press('beginning')"
      >
        <svg class="transport-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M2 5h2v14H2z M13 5v14L5 12z M22 5v14l-8-7z" />
        </svg>
      </button>
      <button
        id="previous-toolchange"
        :data-tooltip="t('Panels.Playback.PreviousToolchange')"
        :aria-label="t('Panels.Playback.PreviousToolchange')"
        :disabled="off['previous-toolchange']"
        @click="engine().press('previous-toolchange')"
      >
        <svg class="transport-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M5 5h3v14H5z M19 5v14L9 12z" />
        </svg>
      </button>
      <button
        id="replay"
        :data-tooltip="playLabel"
        :aria-label="playLabel"
        :disabled="off.replay"
        @click="engine().press('replay')"
      >
        <svg class="transport-icon transport-outline" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path :d="frame?.running ? 'M6 4h4v16H6z M14 4h4v16h-4z' : 'M7 4v16l13-8z'" />
        </svg>
      </button>
      <button
        id="next-toolchange"
        :data-tooltip="t('Panels.Playback.NextToolchange')"
        :aria-label="t('Panels.Playback.NextToolchange')"
        :disabled="off['next-toolchange']"
        @click="engine().press('next-toolchange')"
      >
        <svg class="transport-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M16 5h3v14h-3z M5 5v14l10-7z" />
        </svg>
      </button>
      <button
        id="live"
        :data-tooltip="endLabel"
        :aria-label="endLabel"
        :disabled="off.live"
        @click="engine().press('live')"
      >
        <svg class="transport-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M20 5h2v14h-2z M2 5v14l8-7z M11 5v14l8-7z" />
        </svg>
      </button>
    </div>
    <div class="playback-row">
      <button
        id="previous"
        :data-tooltip="t('Panels.Playback.PreviousStep')"
        :aria-label="t('Panels.Playback.PreviousStep')"
        :disabled="off.previous"
        @click="engine().press('previous')"
      >
        <svg class="transport-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M11 5v14L2 12z M22 5v14l-9-7z" />
        </svg>
      </button>
      <button
        id="play-previous"
        :data-tooltip="t('Panels.Playback.PlayPreviousKeys')"
        :aria-label="t('Panels.Playback.PlayPrevious')"
        :disabled="off['play-previous']"
        @click="engine().press('play-previous')"
      >
        <svg class="transport-icon transport-outline" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M23 4v16L11 12z" />
          <text
            x="4"
            y="16"
            text-anchor="middle"
            font-size="12"
            font-family="sans-serif"
            font-weight="700"
            fill="currentColor"
          >
            1
          </text>
        </svg>
      </button>
      <button
        id="play-step"
        :data-tooltip="t('Panels.Playback.PlayStepKeys')"
        :aria-label="t('Panels.Playback.PlayStep')"
        :disabled="off['play-step']"
        @click="engine().press('play-step')"
      >
        <svg class="transport-icon transport-outline" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M1 4v16l12-8z" />
          <text
            x="20"
            y="16"
            text-anchor="middle"
            font-size="12"
            font-family="sans-serif"
            font-weight="700"
            fill="currentColor"
          >
            1
          </text>
        </svg>
      </button>
      <button
        id="next"
        :data-tooltip="t('Panels.Playback.NextStep')"
        :aria-label="t('Panels.Playback.NextStep')"
        :disabled="off.next"
        @click="engine().press('next')"
      >
        <svg class="transport-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M2 5v14l9-7z M13 5v14l9-7z" />
        </svg>
      </button>
    </div>
  </Panel>
</template>
