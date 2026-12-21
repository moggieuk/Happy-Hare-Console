<!--
  Happy Hare Console
  Settings menu

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: The Settings panel drops down from its button, and closes on Escape or a click anywhere else

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useSettings, type Settings } from '../stores/settings'
import { PLAYBACK_SPEEDS } from '../core/settings.ts'
import { usePage } from '../stores/page'
import { useLibrary } from '../stores/library'
import { useUi } from '../stores/ui'
import LayoutEditor from './LayoutEditor.vue'
import SpoolStylePicker from './SpoolStylePicker.vue'
import { t } from '../composables/useI18n'
import { engine } from '../composables/useEngine'
import { LOCALES } from '../core/i18n.ts'
import { REALTIME_STOPS, realtimeSpeed, realtimeStop, stopFactor } from '../core/simulator.ts'

const EVENT_WINDOWS = [500, 1000, 2500, 5000, 10000]
const version = __CONSOLE_VERSION__
const settings = useSettings(),
  ui = useUi(),
  page = usePage(),
  library = useLibrary()
const open = ref(false)
const toggle = ref<HTMLElement | null>(null),
  menu = ref<HTMLElement | null>(null)
const setting = <K extends keyof Settings>(key: K) =>
  computed({ get: () => settings.values[key], set: (value) => settings.set(key, value) })
const dark = computed({
  get: () => settings.values.theme === 'dark',
  set: (on) => settings.set('theme', on ? 'dark' : 'light'),
})
const drawer = computed({
  get: () => settings.values.libraryLayout === 'drawer',
  set: (on) => settings.set('libraryLayout', on ? 'drawer' : 'panel'),
})
const spoolRealism = setting('spoolRealism'),
  spoolAngle = setting('spoolAngle'),
  spoolSpacing = setting('spoolSpacing')
const unitLogos = setting('unitLogos'),
  unitNames = setting('unitNames'),
  toolNumbers = setting('toolNumbers')
const showDimensions = setting('showDimensions'),
  statusHistory = setting('statusHistory'),
  language = setting('language')
// One speed of a pair at a time: unticking the one chosen gives the usual speed
const speed = (key: 'bowdenSpeed' | 'purgeSpeed', rate: number) =>
  computed({ get: () => settings.values[key] === rate, set: (on) => settings.set(key, on ? rate : 1) })
const bowden2 = speed('bowdenSpeed', 2),
  bowden4 = speed('bowdenSpeed', 4),
  purge4 = speed('purgeSpeed', 4),
  purge8 = speed('purgeSpeed', 8)
const playbackSpeed = setting('playbackSpeed')
const playback = computed(() => page.viewMode !== 'live')
const simulated = computed(() => page.simulator && page.connected && !page.offline)
// The stop the slider is being dragged over is named as it goes, until the simulator has answered
const realtimeDragged = ref<number | null>(null)
const realtimeText = computed(() => {
  const factor = realtimeDragged.value === null ? page.realtime : stopFactor(realtimeDragged.value)
  return factor > 0 && factor < 1 ? t('Settings.Simulator.Rate', { value: realtimeSpeed(factor) }) : ''
})
watch(
  () => [page.realtime, page.busy],
  () => {
    if (!page.busy) realtimeDragged.value = null
  },
)

function pressedElsewhere(event: Event) {
  const target = event.target as Node
  if (open.value && !menu.value?.contains(target) && !toggle.value?.contains(target)) open.value = false
}
function escaped(event: KeyboardEvent) {
  if (event.key === 'Escape' && open.value) {
    open.value = false
    toggle.value?.focus()
  }
}
// Ctrl-D brings the debug controls out, in the open menu, and puts them away again
function debugKey(event: KeyboardEvent) {
  if (!event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || event.key.toLowerCase() !== 'd') return
  event.preventDefault()
  ui.showDebug(!ui.debugShown)
  if (ui.debugShown) open.value = true
}
onMounted(() => {
  document.addEventListener('pointerdown', pressedElsewhere)
  document.addEventListener('keydown', escaped)
  document.addEventListener('keydown', debugKey)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', pressedElsewhere)
  document.removeEventListener('keydown', escaped)
  document.removeEventListener('keydown', debugKey)
})
</script>

<template>
  <button
    id="settings-toggle"
    ref="toggle"
    type="button"
    :aria-label="t('Settings.Title')"
    aria-haspopup="true"
    :aria-expanded="open"
    aria-controls="console-settings"
    :data-tooltip="t('Settings.Title')"
    @click="open = !open"
  >
    <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
      <path
        d="M19.14 12.94c.04-.3.06-.61.06-.94s-.02-.64-.07-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.49.49 0 0 0-.59-.22l-2.39.96a7.03 7.03 0 0 0-1.62-.94l-.36-2.54a.48.48 0 0 0-.48-.41h-3.84a.48.48 0 0 0-.47.41l-.36 2.54c-.59.24-1.13.56-1.62.94l-2.39-.96a.48.48 0 0 0-.59.22L2.74 8.87a.48.48 0 0 0 .12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32a.48.48 0 0 0-.12-.61l-2.01-1.58zM12 15.6A3.6 3.6 0 1 1 12 8.4a3.6 3.6 0 0 1 0 7.2z"
      />
    </svg>
  </button>
  <section v-show="open" id="console-settings" ref="menu" class="card settings-menu" :aria-label="t('Settings.Label')">
    <div class="heading">
      <h2>{{ t('Settings.Title') }}</h2>
      <label class="playback-option"
        ><input id="theme-dark" v-model="dark" type="checkbox" />{{ t('Settings.DarkMode') }}</label
      >
    </div>
    <div class="spool-settings-row">
      <div>
        <SpoolStylePicker />
        <label class="playback-option"
          ><input id="spool-realism" v-model="spoolRealism" type="checkbox" />{{ t('Settings.Shadows') }}</label
        >
      </div>
      <div class="spool-sliders">
        <label class="console-setting-slider" for="spool-angle"
          >{{ t('Settings.ViewingAngle') }} <output id="spool-angle-value">{{ spoolAngle }}°</output
          ><span class="slider-track"
            ><input id="spool-angle" v-model.number="spoolAngle" type="range" min="65" max="90" step="1" /><span
              class="slider-ticks"
              ><span style="left: 48%" /></span></span
        ></label>
        <label class="console-setting-slider" for="spool-spacing"
          >{{ t('Settings.SpoolSpacing') }} <output id="spool-spacing-value">{{ spoolSpacing }}</output><span
            class="slider-track"
            ><input id="spool-spacing" v-model.number="spoolSpacing" type="range" min="10" max="60" step="1" /><span
              class="slider-ticks"
              ><span style="left: 30%" /></span></span
        ></label>
      </div>
    </div>
    <label class="playback-option"
      ><input id="unit-logos" v-model="unitLogos" type="checkbox" />{{ t('Settings.UnitLogos') }}</label
    >
    <label class="playback-option"
      ><input id="unit-names" v-model="unitNames" type="checkbox" />{{ t('Settings.UnitNames') }}</label
    >
    <label class="playback-option"
      ><input id="tool-numbers" v-model="toolNumbers" type="checkbox" />{{ t('Settings.ToolNumbers') }}</label
    >
    <label class="playback-option"
      ><input id="show-dimensions" v-model="showDimensions" type="checkbox" />{{ t('Settings.Dimensions') }}</label
    >
    <label v-show="library.available" class="playback-option"
      ><input id="library-layout" v-model="drawer" type="checkbox" />{{ t('Settings.LibraryDrawer') }}</label
    >
    <label class="nozzle-control setting-select" for="language"
      >{{ t('Settings.Language') }}
      <select id="language" v-model="language" :aria-label="t('Settings.LanguageLabel')">
        <option value="">{{ t('Settings.LanguageBrowser') }}</option>
        <option v-for="(entry, code) in LOCALES" :key="code" :value="code">{{ entry.name }}</option>
      </select>
    </label>
    <label class="nozzle-control setting-select" for="status-history"
      >{{ t('Settings.EventWindow') }}
      <select id="status-history" v-model.number="statusHistory" :aria-label="t('Settings.EventWindowLabel')">
        <option v-for="size in EVENT_WINDOWS" :key="size" :value="size">
          {{ t('Settings.Events', { count: size.toLocaleString('en-US') }) }}
        </option>
      </select>
    </label>
    <div class="settings-divider" role="separator" :aria-label="t('Settings.PanelLayout')">
      {{ t('Settings.PanelLayout') }}
    </div>
    <LayoutEditor />
    <template v-if="playback">
      <div
        id="telemetry-settings-divider"
        class="settings-divider"
        role="separator"
        :aria-label="t('Settings.Playback.Title')"
      >
        {{ t('Settings.Playback.Title') }}
      </div>
      <label class="console-setting-slider" for="playback-speed" :data-tooltip="t('Settings.Playback.SpeedTooltip')"
        ><span class="slider-track"
          ><input
            id="playback-speed"
            v-model.number="playbackSpeed"
            type="range"
            min="1"
            :max="PLAYBACK_SPEEDS"
            step="1"
            :aria-label="t('Settings.Playback.Speed')" /></span
        ><span class="slider-ends"
          ><span>{{ t('Settings.Playback.Realtime') }}</span
          ><output id="playback-speed-value">{{
            playbackSpeed > 1 && playbackSpeed < PLAYBACK_SPEEDS
              ? t('Settings.Playback.Rate', { value: playbackSpeed })
              : ''
          }}</output
          ><span>{{ t('Settings.Playback.Rate', { value: PLAYBACK_SPEEDS }) }}</span></span
        ></label
      >
      <div class="playback-speeds">
        <label class="playback-option"
          ><input id="compress-bowden-2" v-model="bowden2" type="checkbox" />{{ t('Settings.Playback.Bowden2') }}</label
        >
        <label class="playback-option"
          ><input id="compress-bowden" v-model="bowden4" type="checkbox" />{{ t('Settings.Playback.Bowden4') }}</label
        >
        <label class="playback-option"
          ><input id="compress-purge" v-model="purge4" type="checkbox" />{{ t('Settings.Playback.Purge4') }}</label
        >
        <label class="playback-option"
          ><input id="compress-purge-8" v-model="purge8" type="checkbox" />{{ t('Settings.Playback.Purge8') }}</label
        >
      </div>
    </template>
    <template v-if="simulated">
      <div class="settings-divider" role="separator" :aria-label="t('Settings.Simulator.Title')">
        {{ t('Settings.Simulator.Title') }}
      </div>
      <label
        class="console-setting-slider"
        for="realtime-factor"
        :data-tooltip="t('Settings.Simulator.RealtimeTooltip')"
        ><span class="slider-track"
          ><input
            id="realtime-factor"
            type="range"
            min="0"
            :max="REALTIME_STOPS"
            step="1"
            :aria-label="t('Settings.Simulator.Title')"
            :value="realtimeDragged ?? realtimeStop(page.realtime)"
            :disabled="page.busy"
            @input="realtimeDragged = Number(($event.target as HTMLInputElement).value)"
            @change="engine().setRealtime(stopFactor(Number(($event.target as HTMLInputElement).value)))" /></span
        ><span class="slider-ends"
          ><span>{{ t('Settings.Simulator.Realtime') }}</span
          ><output id="realtime-value">{{ realtimeText }}</output
          ><span>{{ t('Settings.Simulator.Instant') }}</span></span
        ></label
      >
    </template>
    <div v-if="ui.debugShown" id="debug-settings">
      <div class="settings-divider" role="separator" :aria-label="t('Settings.Debug.Label')">
        {{ t('Settings.Debug.Title') }}
      </div>
      <div class="gate-preview-control">
        <label for="preview-gate-count"
          >{{ t('Settings.Debug.GateCount')
          }}<input
            id="preview-gate-count"
            v-model.number="ui.debug.previewGateCount"
            type="number"
            min="0"
            max="42"
            step="1" /></label
        ><span class="note">{{ t('Settings.Debug.GateCountNote') }}</span>
      </div>
      <label class="playback-option"
        ><input id="slow-animation" v-model="ui.debug.slowAnimation" type="checkbox" />{{
          t('Settings.Debug.SlowAnimation')
        }}</label
      >
      <label class="playback-option"
        ><input id="scale-boundaries" v-model="ui.debug.scaleBoundaries" type="checkbox" />{{
          t('Settings.Debug.ScaleBoundaries')
        }}</label
      >
    </div>
    <hr class="settings-rule" />
    <p id="console-version" class="note">
      <span>{{ version ? t('Settings.Version', { version }) : t('Settings.DevelopmentBuild') }}</span>
      <a href="https://moggieuk.github.io/Happy-Hare-Doc/Happy-Hare-Console/" target="_blank" rel="noopener">{{
        t('Settings.Documentation')
      }}</a>
    </p>
  </section>
</template>
