<!--
  Happy Hare Console
  Playback window panel

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: The playback window: its heading, the alert boxes and the scene

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import { computed } from 'vue'
import Panel from '../components/Panel.vue'
import SceneView from '../components/SceneView.vue'
import { engine } from '../composables/useEngine'
import { followParameterLink } from '../composables/useParameterLink'
import { useFrame } from '../composables/useFrame'
import { macroEntries } from '../core/readout.ts'
import type { ReplayEvent } from '../core/types.ts'
import { usePage } from '../stores/page'
import { t } from '../composables/useI18n'

const page = usePage(),
  frame = useFrame()
const macros = computed(() => (frame.value ? macroEntries(frame.value.state) : []))
const linkable = computed(() => !page.offline && page.identified)
// The step being shown, where it is one that is said over the scene. Played, it fades in over the first of its
// time and out over the last; stepped to, or played as one step, it stays
const FADE = 0.12
const callout = computed(() => {
  const view = frame.value,
    step = view?.event as ReplayEvent | undefined
  if (!view || !step?.callout) return null
  const played = view.playing && view.playing.event === step ? (view.playing.fraction ?? 0) : null,
    passing = view.running && !view.pauseAfterStep
  // Between its end and the next step's start it has passed, unless playback is paused on it
  const opacity =
    played === null ? (view.paused ? 1 : 0) : Math.min(1, played / FADE, passing ? (1 - played) / FADE : 1)
  return { ...step.callout, seq: step.seq, title: step.label, opacity }
})
</script>

<template>
  <Panel class="card" panel="scene" :name="t('Panels.Scene.Title')" heading-class="">
    <template #heading>
      <h2 id="mode" tabindex="0" :data-tooltip="t('Panels.Scene.About')" :aria-description="t('Panels.Scene.About')">
        <span>{{ page.modeText }}</span><span
          v-if="page.modeDetail"
          class="mode-detail"
          :data-tooltip="page.modeDetail"
          >{{ page.modeDetail }}</span
        >
      </h2>
      <span id="position">{{ page.positionText }}</span>
    </template>
    <div class="scene-container">
      <div class="scene-annotations">
        <div id="scene-macros" @click="followParameterLink" @keydown="followParameterLink">
          <div v-for="macro in macros" :key="macro.key" class="macro-entry">
            <div class="macro-label">{{ macro.label }}</div>
            <span
              v-if="linkable"
              class="macro-name"
              role="button"
              tabindex="0"
              :data-parameter="macro.key"
              :data-macro="macro.macro"
              :data-unit="macro.unit"
              :aria-label="t('Panels.Scene.BrowseVariables', { macro: macro.label })"
              >{{ macro.text }}</span
            >
            <span v-else class="macro-name">{{ macro.text }}</span>
          </div>
        </div>
        <div
          id="filament-error"
          class="scene-alert"
          :class="{ leaving: page.alerts.error.leaving }"
          data-kind="error"
          role="alert"
          :hidden="page.alerts.error.hidden"
          :style="{ order: page.alerts.error.order }"
        >
          <span class="warning-bang" aria-hidden="true">!</span>
          <span id="filament-error-message">{{ page.alerts.error.text }}</span>
          <div class="alert-actions">
            <button
              id="pause-unlock"
              type="button"
              :hidden="!page.pauseLocked"
              :disabled="!page.live"
              @click="engine().send('MMU_UNLOCK')"
            >
              {{ t('Panels.Scene.Unlock') }}</button><button
              id="pause-resume"
              type="button"
              :disabled="!page.live"
              @click="engine().send('RESUME')"
            >
              {{ t('Panels.Scene.Resume') }}
            </button>
          </div>
        </div>
        <div
          id="filament-notice"
          class="scene-alert"
          :class="{ leaving: page.alerts.notice.leaving }"
          data-kind="notice"
          role="status"
          :hidden="page.alerts.notice.hidden"
          :style="{ order: page.alerts.notice.order }"
        >
          <span class="warning-bang" aria-hidden="true">i</span>
          <span id="filament-notice-message">{{ page.alerts.notice.text }}</span>
        </div>
        <div
          id="filament-warning"
          class="scene-alert"
          :class="{ leaving: page.alerts.warning.leaving }"
          data-kind="warning"
          role="status"
          :hidden="page.alerts.warning.hidden"
          :style="{ order: page.alerts.warning.order }"
        >
          <span class="warning-bang" aria-hidden="true">!</span>
          <span id="filament-warning-message">{{ page.alerts.warning.text }}</span>
        </div>
      </div>
      <SceneView />
      <div v-if="callout" :key="callout.seq" class="scene-callout" :style="{ opacity: callout.opacity }" role="status">
        <span class="warning-bang" aria-hidden="true">i</span>
        <strong>{{ callout.title }}</strong>
        <span v-if="callout.sync" class="scene-callout-hint">{{ t('Panels.Scene.CalloutSync') }}</span>
      </div>
    </div>
  </Panel>
</template>
