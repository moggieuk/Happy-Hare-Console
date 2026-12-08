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
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useSettings, type Settings } from '../stores/settings'
import { usePage } from '../stores/page'
import { useLibrary } from '../stores/library'
import { useUi } from '../stores/ui'
import LayoutEditor from './LayoutEditor.vue'
import SpoolStylePicker from './SpoolStylePicker.vue'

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
  statusHistory = setting('statusHistory')
// One speed of a pair at a time: unticking the one chosen gives the usual speed
const speed = (key: 'bowdenSpeed' | 'purgeSpeed', rate: number) =>
  computed({ get: () => settings.values[key] === rate, set: (on) => settings.set(key, on ? rate : 1) })
const bowden2 = speed('bowdenSpeed', 2),
  bowden4 = speed('bowdenSpeed', 4),
  purge4 = speed('purgeSpeed', 4),
  purge8 = speed('purgeSpeed', 8)
const playback = computed(() => page.viewMode !== 'live')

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
onMounted(() => {
  document.addEventListener('pointerdown', pressedElsewhere)
  document.addEventListener('keydown', escaped)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', pressedElsewhere)
  document.removeEventListener('keydown', escaped)
})
</script>

<template>
  <button
    id="settings-toggle"
    ref="toggle"
    type="button"
    aria-label="Settings"
    aria-haspopup="true"
    :aria-expanded="open"
    aria-controls="console-settings"
    data-tooltip="Settings"
    @click="open = !open"
  >
    <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
      <path
        d="M19.14 12.94c.04-.3.06-.61.06-.94s-.02-.64-.07-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.49.49 0 0 0-.59-.22l-2.39.96a7.03 7.03 0 0 0-1.62-.94l-.36-2.54a.48.48 0 0 0-.48-.41h-3.84a.48.48 0 0 0-.47.41l-.36 2.54c-.59.24-1.13.56-1.62.94l-2.39-.96a.48.48 0 0 0-.59.22L2.74 8.87a.48.48 0 0 0 .12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32a.48.48 0 0 0-.12-.61l-2.01-1.58zM12 15.6A3.6 3.6 0 1 1 12 8.4a3.6 3.6 0 0 1 0 7.2z"
      />
    </svg>
  </button>
  <section v-show="open" id="console-settings" ref="menu" class="card settings-menu" aria-label="Console settings">
    <div class="heading">
      <h2>Settings</h2>
      <label class="playback-option"><input id="theme-dark" v-model="dark" type="checkbox" />Dark mode</label>
    </div>
    <div class="spool-settings-row">
      <div>
        <SpoolStylePicker />
        <label class="playback-option"
          ><input id="spool-realism" v-model="spoolRealism" type="checkbox" />Shadows</label
        >
      </div>
      <div class="spool-sliders">
        <label class="console-setting-slider" for="spool-angle"
          >Viewing angle <output id="spool-angle-value">{{ spoolAngle }}°</output
          ><span class="slider-track"
            ><input id="spool-angle" v-model.number="spoolAngle" type="range" min="65" max="90" step="1" /><span
              class="slider-ticks"
              ><span style="left: 48%" /></span></span
        ></label>
        <label class="console-setting-slider" for="spool-spacing"
          >Spool spacing <output id="spool-spacing-value">{{ spoolSpacing }}</output><span class="slider-track"
            ><input id="spool-spacing" v-model.number="spoolSpacing" type="range" min="10" max="60" step="1" /><span
              class="slider-ticks"
              ><span style="left: 30%" /></span></span
        ></label>
      </div>
    </div>
    <label class="playback-option"><input id="unit-logos" v-model="unitLogos" type="checkbox" />Show unit logos</label>
    <label class="playback-option"><input id="unit-names" v-model="unitNames" type="checkbox" />Show unit names</label>
    <label class="playback-option"
      ><input id="tool-numbers" v-model="toolNumbers" type="checkbox" />Show tool numbers</label
    >
    <label class="playback-option"
      ><input id="show-dimensions" v-model="showDimensions" type="checkbox" />Show dimensions</label
    >
    <label v-show="library.available" class="playback-option"
      ><input id="library-layout" v-model="drawer" type="checkbox" />Show Spoolman library as drawer</label
    >
    <label class="nozzle-control setting-select" for="status-history"
      >Event window size
      <select id="status-history" v-model.number="statusHistory" aria-label="Events kept for replay">
        <option :value="500">500 events</option>
        <option :value="1000">1,000 events</option>
        <option :value="2500">2,500 events</option>
        <option :value="5000">5,000 events</option>
        <option :value="10000">10,000 events</option>
      </select>
    </label>
    <div class="settings-divider" role="separator" aria-label="Panel layout">Panel layout</div>
    <LayoutEditor />
    <template v-if="playback">
      <div id="telemetry-settings-divider" class="settings-divider" role="separator" aria-label="Telemetry playback">
        Telemetry playback
      </div>
      <div class="playback-speeds">
        <label class="playback-option"
          ><input id="compress-bowden-2" v-model="bowden2" type="checkbox" />x2 Bowden speed</label
        >
        <label class="playback-option"
          ><input id="compress-bowden" v-model="bowden4" type="checkbox" />x4 Bowden speed</label
        >
        <label class="playback-option"
          ><input id="compress-purge" v-model="purge4" type="checkbox" />x4 purge speed</label
        >
        <label class="playback-option"
          ><input id="compress-purge-8" v-model="purge8" type="checkbox" />x8 purge speed</label
        >
      </div>
      <div id="debug-settings">
        <div class="settings-divider" role="separator" aria-label="Debug controls">Debug (temporary)</div>
        <label class="nozzle-control" for="nozzle-diameter"
          >Nozzle size
          <select id="nozzle-diameter" v-model.number="ui.debug.nozzleDiameter" aria-label="Nozzle diameter">
            <option :value="0.2">0.2mm</option>
            <option :value="0.4">0.4mm</option>
            <option :value="0.6">0.6mm</option>
            <option :value="0.8">0.8mm</option>
          </select>
        </label>
        <div class="gate-preview-control">
          <label for="preview-gate-count"
            >Gate count (preview)<input
              id="preview-gate-count"
              v-model.number="ui.debug.previewGateCount"
              type="number"
              min="0"
              max="42"
              step="1" /></label
          ><span class="note">0 = actual count · visual only</span>
        </div>
        <label class="playback-option"
          ><input id="heating-preview" v-model="ui.debug.heatingPreview" type="checkbox" />Heating preview (visual
          only)</label
        >
        <label class="playback-option"
          ><input id="slow-animation" v-model="ui.debug.slowAnimation" type="checkbox" />Slow animation 10×
          (debug)</label
        >
        <label class="playback-option"
          ><input id="classic-scene" v-model="ui.debug.classicScene" type="checkbox" />Classic scene renderer
          (compare)</label
        >
      </div>
    </template>
    <hr class="settings-rule" />
    <p id="console-version" class="note">{{ version ? `Version ${version}` : 'Development build' }}</p>
  </section>
</template>
