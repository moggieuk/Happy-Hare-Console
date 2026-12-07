<script setup lang="ts">
import {onBeforeUnmount, onMounted, watchEffect} from 'vue';
import ConfirmDialog from './components/ConfirmDialog.vue';
import SettingsMenu from './components/SettingsMenu.vue';
import ConnectionPanel from './panels/ConnectionPanel.vue';
import ConsolePanel from './panels/ConsolePanel.vue';
import LibraryPanel from './panels/LibraryPanel.vue';
import ParametersPanel from './panels/ParametersPanel.vue';
import PlaybackPanel from './panels/PlaybackPanel.vue';
import ScenePanel from './panels/ScenePanel.vue';
import SensorsPanel from './panels/SensorsPanel.vue';
import StatusCapturePanel from './panels/StatusCapturePanel.vue';
import ToolMappingPanel from './panels/ToolMappingPanel.vue';
import ToolheadPanel from './panels/ToolheadPanel.vue';
import TracePanel from './panels/TracePanel.vue';
import {confirmAction} from './composables/useConfirm';
import {publishFrame} from './composables/useFrame';
import {installPressFeedback} from './composables/usePressFeedback';
import {installTooltip, tooltipShown} from './composables/useTooltip';
import {startLegacy} from './legacy/app.js';
import {useConnection} from './stores/connection';
import {useSettings} from './stores/settings';
import {useCapture} from './stores/capture';
import {useConsoleLog} from './stores/consoleLog';
import {useEditor} from './stores/editor';
import {useLibrary} from './stores/library';
import {usePage} from './stores/page';
import {useTrace} from './stores/trace';
import {useUi} from './stores/ui';

const settings = useSettings(), connection = useConnection(), ui = useUi();
watchEffect(() => { document.documentElement.dataset.theme = settings.values.theme; });

const stops: Array<() => void> = [];
onMounted(() => {
  stops.push(installTooltip(), installPressFeedback());
  // The panels that are not components of their own yet are still driven by the old page's code
  startLegacy({settings, connection, ui, confirm: confirmAction, tooltipShown, publish: publishFrame, page: usePage(), consoleLog: useConsoleLog(), trace: useTrace(), capture: useCapture(), editor: useEditor(), library: useLibrary()});
});
onBeforeUnmount(() => stops.forEach(stop => stop()));
</script>

<template>
  <header>
    <h1>Happy Hare Console <span class="beta">Beta</span></h1>
    <div class="header-actions">
      <span id="connection" class="connection-status" role="status" :data-state="connection.state">{{ connection.text }}</span>
      <SettingsMenu />
    </div>
  </header>
  <main>
    <div class="left-column">
      <ConnectionPanel />
      <PlaybackPanel />
      <ToolMappingPanel />
      <SensorsPanel />
      <ParametersPanel />
    </div>
    <section>
      <ScenePanel />
      <ToolheadPanel />
      <LibraryPanel />
      <TracePanel />
      <StatusCapturePanel />
      <ConsolePanel />
    </section>
  </main>
  <ConfirmDialog />
</template>
