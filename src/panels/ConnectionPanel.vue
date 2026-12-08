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
import { computed, nextTick, ref, watch } from 'vue'
import Panel from '../components/Panel.vue'
import { engine } from '../composables/useEngine'
import { connectionControls, recordControl, connectIdle } from '../core/telemetry-stream.js'
import { recordingFile } from '../core/util.js'
import { usePage } from '../stores/page'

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
  connectIdle({ offline: page.offline, connected: page.connected, typed: typed.value, url: page.connectionUrl }),
)
const held = computed(() => page.offline || page.busy)

const recording = ref<HTMLInputElement | null>(null),
  folder = ref<HTMLInputElement | null>(null)
async function chosen() {
  await engine().loadRecording(recording.value!.files?.[0])
  recording.value!.value = ''
}
// A recording dropped on the panel loads as one chosen with the button does
const fileDragged = (event: DragEvent) => [...(event.dataTransfer?.types || [])].includes('Files')
function dragOver(event: DragEvent) {
  if (!fileDragged(event)) return
  event.preventDefault()
  event.dataTransfer!.dropEffect = 'copy'
  ;(event.currentTarget as HTMLElement).classList.add('drop-target')
}
function dragLeave(event: DragEvent) {
  const panel = event.currentTarget as HTMLElement
  if (!panel.contains(event.relatedTarget as Node | null)) panel.classList.remove('drop-target')
}
function dropped(event: DragEvent) {
  if (!fileDragged(event)) return
  event.preventDefault()
  ;(event.currentTarget as HTMLElement).classList.remove('drop-target')
  engine().loadRecording(recordingFile(event.dataTransfer!.files))
}
// A choice that did not take is shown as it still is
async function viewChosen(event: Event) {
  const select = event.target as HTMLSelectElement
  engine().changeView(select.value)
  await nextTick()
  select.value = page.viewMode
}
async function recordChosen(event: Event) {
  const select = event.target as HTMLSelectElement
  if (!(await engine().setRecordMode(select.value))) select.value = record.value.value
}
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
    name="Connection"
    heading-class=""
    aria-label="Connection"
    @dragover="dragOver"
    @dragleave="dragLeave"
    @drop="dropped"
  >
    <template #heading
      ><h2>Connection</h2>
      <span
        id="console-live"
        class="console-live"
        :class="{ active: page.live }"
        role="status"
        :aria-label="page.live ? 'Live' : 'Not live'"
        ><span aria-hidden="true" />Live</span
      ></template
    >
    <label
      >Printer / simulator URL<input id="printer-url" v-model="typed" type="text" aria-label="Printer or simulator URL"
    /></label>
    <div class="connect-row">
      <button id="connect-printer" type="button" :disabled="idle" @click="engine().connect(typed)">
        {{ page.offline ? 'Reconnect' : 'Connect' }}</button><span>or</span
      ><button id="load-telemetry" type="button" @click="recording?.click()">Load telemetry</button>
    </div>
    <p id="connection-error" class="note error" role="alert" :hidden="!page.connectionError">
      {{ page.connectionError }}
    </p>
    <label id="source-row" :hidden="!controls.sourceRow"
      >Data source<select id="view-mode" :value="page.viewMode" @change="viewChosen">
        <option value="live">Live status subscription</option>
        <option id="telemetry-option" value="playback" :disabled="!controls.telemetryOption">Telemetry stream</option>
      </select></label
    >
    <p id="telemetry-hint" class="note" :hidden="!controls.hint">
      Add [mmu_telemetry] to moonraker.conf to enable the telemetry stream.
    </p>
    <label id="record-row" :hidden="!record.visible"
      >Record to log<select id="record-mode" :value="record.value" @change="recordChosen">
        <option value="off">Off</option>
        <option value="on">On</option>
        <option value="toolchange">Next toolchange only</option>
      </select></label
    >
    <input id="telemetry-file" ref="recording" type="file" accept=".jsonl,.ndjson,.json" hidden @change="chosen" />
    <p id="recording-name" class="note" :hidden="!page.offline">{{ page.recordingName }}</p>
    <div id="simulator-controls" :hidden="!controls.simulator">
      <div id="profile" class="settings-divider" role="separator">
        {{ page.running ? `Simulator: Running ${page.running}` : 'Simulator' }}
      </div>
      <label
        >Choose simulator profile<span class="profile-choice"
          ><select id="profiles" v-model="page.profile" :disabled="held">
            <option v-for="profile in page.profiles" :key="profile.name" :value="profile.name">
              {{ profile.name }} · {{ profile.description }}
            </option></select
          ><span id="profile-name" aria-hidden="true">{{ page.profile || 'Choose…' }}</span></span
        ></label
      >
      <div class="connect-row">
        <button id="restart" type="button" :disabled="held" @click="engine().restartProfile(page.profile)">
          Restart profile</button
        ><span>or</span
        ><button id="load-config" type="button" :disabled="held" @click="folder?.click()">Load config</button>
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
    </div>
  </Panel>
</template>
