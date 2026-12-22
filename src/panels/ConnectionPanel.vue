<!--
  Happy Hare Console
  Connection panel

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: Connect to a printer or the simulator, choose the data source, and load a recording

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import Panel from '../components/Panel.vue'
import { engine } from '../composables/useEngine'
import { useRecordingDrop } from '../composables/useRecordingDrop'
import { connectionControls, recordControl, connectIdle } from '../core/telemetry-stream.ts'
import { usePage } from '../stores/page'
import { REALTIME_STOPS, realtimeSpeed, realtimeStop, stopFactor } from '../core/simulator.ts'
import { t } from '../composables/useI18n'

const page = usePage()
const typed = ref('')
watch(
  () => page.connectionUrl,
  (url) => {
    if (!typed.value) typed.value = url
  },
  { immediate: true },
)
const controls = computed(() =>
  connectionControls({
    kind: page.kind,
    offline: page.offline,
    connected: page.connected,
    viewMode: page.viewMode,
    telemetryAvailable: page.telemetryAvailable,
    records: page.records,
  }),
)
const record = computed(() =>
  recordControl({
    viewMode: page.viewMode,
    offline: page.offline,
    simulator: page.simulator,
    connected: page.connected,
    mode: page.recordMode,
  }),
)
const idle = computed(() =>
  connectIdle({
    offline: page.offline,
    connected: page.connected,
    typed: typed.value,
    url: page.connectionUrl,
    kept: page.urls,
  }),
)
const held = computed(() => page.offline || page.busy)
// The addresses connected to before drop down from the address box; choosing one connects to it
const urlBox = ref<HTMLElement | null>(null),
  urlsOpen = ref(false)
function urlPicked(url: string) {
  urlsOpen.value = false
  typed.value = url
  engine().connect(url)
}
const pressedElsewhere = (event: Event) => {
  if (urlsOpen.value && !urlBox.value?.contains(event.target as Node)) urlsOpen.value = false
}
const escaped = (event: KeyboardEvent) => {
  if (event.key === 'Escape') urlsOpen.value = false
}
onMounted(() => {
  document.addEventListener('pointerdown', pressedElsewhere)
  document.addEventListener('keydown', escaped)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', pressedElsewhere)
  document.removeEventListener('keydown', escaped)
})
const simulated = computed(() => page.simulator && page.connected && !page.offline)
// The stop the slider is being dragged over is named as it goes, until the simulator has answered
const realtimeDragged = ref<number | null>(null)
const realtimeFactor = computed(() =>
  realtimeDragged.value === null ? page.realtime : stopFactor(realtimeDragged.value),
)
const realtimeText = computed(() => {
  const factor = realtimeFactor.value
  return factor > 0 && factor < 1 ? t('Panels.Connection.SpeedRate', { value: realtimeSpeed(factor) }) : ''
})
watch(
  () => [page.realtime, page.busy],
  () => {
    if (!page.busy) realtimeDragged.value = null
  },
)
const recording = ref<HTMLInputElement | null>(null),
  folder = ref<HTMLInputElement | null>(null)
async function chosen() {
  await engine().loadRecording(recording.value!.files?.[0])
  recording.value!.value = ''
}
const recordingDrop = useRecordingDrop()
// A choice that did not take is shown as it still is
async function viewChosen(event: Event) {
  const select = event.target as HTMLSelectElement
  engine().changeView(select.value)
  await nextTick()
  select.value = page.viewMode
}
// Whether the printer is writing the stream to its log: set there, with MMU_TELEMETRY
const recordText = computed(() =>
  t('Panels.Connection.TelemetryLog', {
    mode:
      record.value.value === 'on'
        ? t('Panels.Connection.RecordOn')
        : record.value.value === 'toolchange'
          ? t('Panels.Connection.RecordToolchange')
          : t('Panels.Connection.RecordOff'),
  }),
)
function configChosen() {
  const files = [...(folder.value!.files || [])]
  folder.value!.value = ''
  engine().loadConfig(files)
}
</script>

<template>
  <Panel
    id="connection-panel"
    tag="section"
    class="card"
    panel="connection"
    :name="t('Panels.Connection.Title')"
    heading-class=""
    :aria-label="t('Panels.Connection.Title')"
    v-on="recordingDrop"
  >
    <template #heading
      ><h2>{{ t('Panels.Connection.Title') }}</h2>
      <span
        id="console-live"
        class="console-live"
        :class="{ active: page.live }"
        role="status"
        :aria-label="page.live ? t('Panels.Connection.Live') : t('Panels.Connection.NotLive')"
        ><span aria-hidden="true" />{{ t('Panels.Connection.Live') }}</span
      ></template
    >
    <label
      >{{ t('Panels.Connection.Url')
      }}<span ref="urlBox" class="url-choice"
        ><input
          id="printer-url"
          v-model="typed"
          type="text"
          :aria-label="t('Panels.Connection.UrlLabel')"
          @pointerdown="urlsOpen = false"
          @input="urlsOpen = false"
        /><button
          v-if="page.urls.length"
          id="url-history-toggle"
          type="button"
          class="url-toggle"
          :aria-expanded="urlsOpen"
          :aria-label="t('Panels.Connection.PastUrls')"
          :data-tooltip="t('Panels.Connection.PastUrls')"
          @click.prevent="urlsOpen = !urlsOpen"
        ></button>
        <ul v-if="urlsOpen && page.urls.length" id="url-history" class="url-history">
          <li v-for="url in page.urls" :key="url">
            <button type="button" class="url-pick" @click.prevent="urlPicked(url)">{{ url }}</button><button
              type="button"
              class="url-forget"
              :aria-label="t('Panels.Connection.ForgetUrl', { url })"
              :data-tooltip="t('Panels.Connection.Forget')"
              @click.prevent="engine().forgetUrl(url)"
            >
              ×
            </button>
          </li>
        </ul></span
      ></label
    >
    <div class="connect-row">
      <button id="connect-printer" type="button" :disabled="idle" @click="engine().connect(typed)">
        {{ page.offline ? t('Panels.Connection.Reconnect') : t('Panels.Connection.Connect') }}</button><span>{{
        t('Panels.Connection.Or')
      }}</span
      ><button id="load-telemetry" type="button" @click="recording?.click()">
        {{ t('Panels.Connection.LoadTelemetry') }}
      </button>
    </div>
    <p id="connection-error" class="note error" role="alert" :hidden="!page.connectionError">
      {{ page.connectionError }}
    </p>
    <label id="source-row" :hidden="!controls.sourceRow"
      >{{ t('Panels.Connection.DataSource')
      }}<select id="view-mode" :value="page.viewMode" @change="viewChosen">
        <option value="live">{{ t('Panels.Connection.SourceLive') }}</option>
        <option id="telemetry-option" value="playback" :disabled="!controls.telemetryOption">
          {{ t('Panels.Connection.SourceTelemetry') }}
        </option>
      </select></label
    >
    <p id="telemetry-hint" class="note" :hidden="!controls.hint">
      {{ t('Panels.Connection.TelemetryHint') }}
    </p>
    <p id="record-row" class="note" :hidden="!record.visible">{{ recordText }}</p>
    <input id="telemetry-file" ref="recording" type="file" accept=".jsonl,.ndjson,.json" hidden @change="chosen" />
    <p id="recording-name" class="note" :hidden="!page.offline">{{ page.recordingName }}</p>
    <div id="simulator-controls" :hidden="!controls.simulator">
      <div id="profile" class="settings-divider" role="separator">
        {{
          page.running
            ? t('Panels.Connection.SimulatorRunning', { profile: page.running })
            : t('Panels.Connection.Simulator')
        }}
      </div>
      <label
        >{{ t('Panels.Connection.ChooseProfile')
        }}<span class="profile-choice"
          ><select id="profiles" v-model="page.profile" :disabled="held">
            <option v-for="profile in page.profiles" :key="profile.name" :value="profile.name">
              {{ profile.name }} · {{ profile.description }}
            </option></select
          ><span id="profile-name" aria-hidden="true">{{
            page.profile || t('Panels.Connection.NoProfile')
          }}</span></span
        ></label
      >
      <div class="connect-row">
        <button id="restart" type="button" :disabled="held" @click="engine().restartProfile(page.profile)">
          {{ t('Panels.Connection.RestartProfile') }}</button><span>{{ t('Panels.Connection.Or') }}</span
        ><button id="load-config" type="button" :disabled="held" @click="folder?.click()">
          {{ t('Panels.Connection.LoadConfig') }}
        </button>
      </div>
      <p
        id="simulator-message"
        class="note"
        :class="{ error: page.simulatorMessage.error }"
        role="status"
        :hidden="!page.simulatorMessage.text"
      >
        {{ page.simulatorMessage.text }}
      </p>
      <input
        id="files"
        ref="folder"
        type="file"
        webkitdirectory
        multiple
        hidden
        :disabled="held"
        @change="configChosen"
      />
      <template v-if="simulated">
        <label
          id="simulator-speed"
          class="console-setting-slider prefixed"
          for="realtime-factor"
          :data-tooltip="t('Panels.Connection.SpeedTooltip')"
          >{{ t('Panels.Connection.Speed')
          }}<span class="slider-track"
            ><input
              id="realtime-factor"
              type="range"
              min="0"
              :max="REALTIME_STOPS"
              step="1"
              :aria-label="t('Panels.Connection.SpeedTitle')"
              :value="realtimeDragged ?? realtimeStop(page.realtime)"
              :disabled="page.busy"
              @input="realtimeDragged = Number(($event.target as HTMLInputElement).value)"
              @change="engine().setRealtime(stopFactor(Number(($event.target as HTMLInputElement).value)))" /></span
          ><span class="slider-ends"
            ><span :class="{ at: realtimeFactor >= 1 }">{{ t('Panels.Connection.SpeedRealtime') }}</span
            ><output id="realtime-value">{{ realtimeText }}</output
            ><span :class="{ at: realtimeFactor <= 0 }">{{ t('Panels.Connection.SpeedInstant') }}</span></span
          ></label
        >
      </template>
    </div>
  </Panel>
</template>
