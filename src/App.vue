<!--
  Happy Hare Console
  Application shell

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: The page: its header, the two columns of panels and the overlays shared by them all

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import { onBeforeUnmount, onMounted, watch, watchEffect } from 'vue'
import ConfirmDialog from './components/ConfirmDialog.vue'
import FileSummary from './components/FileSummary.vue'
import ActionPrompt from './components/ActionPrompt.vue'
import SettingsMenu from './components/SettingsMenu.vue'
import ConnectionPanel from './panels/ConnectionPanel.vue'
import ConsolePanel from './panels/ConsolePanel.vue'
import FlowGuardPanel from './panels/FlowGuardPanel.vue'
import FlowGraphPanel from './panels/FlowGraphPanel.vue'
import LibraryPanel from './panels/LibraryPanel.vue'
import ParametersPanel from './panels/ParametersPanel.vue'
import PlaybackPanel from './panels/PlaybackPanel.vue'
import ScenePanel from './panels/ScenePanel.vue'
import SensorsPanel from './panels/SensorsPanel.vue'
import StatusCapturePanel from './panels/StatusCapturePanel.vue'
import ToolMappingPanel from './panels/ToolMappingPanel.vue'
import ToolheadPanel from './panels/ToolheadPanel.vue'
import TracePanel from './panels/TracePanel.vue'
import { publishFrame } from './composables/useFrame'
import { installPressFeedback } from './composables/usePressFeedback'
import { installTooltip } from './composables/useTooltip'
import { startEngine } from './engine.ts'
import { engine } from './composables/useEngine'
import { useConnection } from './stores/connection'
import { useSettings } from './stores/settings'
import { useCapture } from './stores/capture'
import { useConsoleLog } from './stores/consoleLog'
import { usePrompt } from './stores/prompt'
import { useEditor } from './stores/editor'
import { useLibrary } from './stores/library'
import { usePage } from './stores/page'
import { useTrace } from './stores/trace'
import { useFlowGraph } from './stores/flowGraph'
import { useUi } from './stores/ui'
import { localeVersion, t } from './composables/useI18n'
import { FALLBACK, chosenLocale, loadLocale, locale } from './core/i18n.ts'

const settings = useSettings(),
  connection = useConnection(),
  ui = useUi()
watchEffect(() => {
  document.documentElement.dataset.theme = settings.values.theme
})
watchEffect(() => {
  document.documentElement.dataset.pageWidth = ui.expanded ? 'fill' : settings.values.pageWidth
})
watchEffect(() => {
  loadLocale(chosenLocale(settings.values.language, navigator.languages)).catch(() => loadLocale(FALLBACK))
})

// The side column's panels, by their names in the layout
const SIDE_PANELS = [
  ['connection', ConnectionPanel],
  ['playback', PlaybackPanel],
  ['tool-mapping', ToolMappingPanel],
  ['flowguard', FlowGuardPanel],
  ['sensors', SensorsPanel],
  ['parameters', ParametersPanel],
] as const

const stops: Array<() => void> = []
onMounted(() => {
  stops.push(installTooltip(), installPressFeedback())
  startEngine({
    settings,
    connection,
    ui,
    publish: publishFrame,
    page: usePage(),
    consoleLog: useConsoleLog(),
    prompt: usePrompt(),
    trace: useTrace(),
    flowGraph: useFlowGraph(),
    capture: useCapture(),
    editor: useEditor(),
    library: useLibrary(),
  })
  // The scene's text is worked out with each frame, so a frame is all it needs
  stops.push(
    watch(localeVersion, () => {
      document.documentElement.lang = locale().replace('_', '-')
      engine().redraw()
    }),
  )
})
onBeforeUnmount(() => stops.forEach((stop) => stop()))
</script>

<template>
  <header>
    <h1>
      Happy Hare Console <span class="beta">{{ t('App.Beta') }}</span>
    </h1>
    <div class="header-actions">
      <span id="connection" class="connection-status" role="status" :data-state="connection.state">{{
        connection.text
      }}</span>
      <SettingsMenu />
    </div>
  </header>
  <!-- With no panel left in it the side column is gone, and the main area has the page -->
  <main :class="{ 'side-empty': ui.sideEmpty }">
    <div class="left-column">
      <!-- A side panel moved to the main area is drawn there, and is still the same panel -->
      <Teleport v-for="[id, panel] in SIDE_PANELS" :key="id" to="#main-panels" :disabled="!ui.inMain(id)" defer>
        <component :is="panel" />
      </Teleport>
    </div>
    <section id="main-panels">
      <ScenePanel />
      <ToolheadPanel />
      <LibraryPanel />
      <TracePanel />
      <FlowGraphPanel />
      <StatusCapturePanel />
      <!-- The console can be put in the side column, and is still the same panel -->
      <Teleport to=".left-column" :disabled="!ui.inSide('console')" defer>
        <ConsolePanel />
      </Teleport>
    </section>
  </main>
  <ConfirmDialog />
  <FileSummary />
  <ActionPrompt />
</template>
