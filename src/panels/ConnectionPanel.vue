<script setup lang="ts">
import Panel from '../components/Panel.vue';
</script>

<template>
  <Panel id="connection-panel" tag="section" class="card" panel="connection" name="Connection" heading-class="" aria-label="Connection">
    <template #heading><h2>Connection</h2><span id="console-live" class="console-live" role="status" aria-label="Not live"><span aria-hidden="true" />Live</span></template>
    <label>Printer / simulator URL<input id="printer-url" type="text" aria-label="Printer or simulator URL"></label>
    <div class="connect-row"><button id="connect-printer" type="button">Connect</button><span>or</span><button id="load-telemetry" type="button">Load telemetry</button></div>
    <p id="connection-error" class="note error" role="alert" hidden />
    <label id="source-row" hidden>Data source<select id="view-mode"><option value="live">Live status subscription</option><option id="telemetry-option" value="playback">Telemetry stream</option></select></label>
    <p id="telemetry-hint" class="note" hidden>Add [mmu_telemetry] to moonraker.conf to enable the telemetry stream.</p>
    <label id="record-row" hidden>Record to log<select id="record-mode"><option value="off">Off</option><option value="on">On</option><option value="toolchange">Next toolchange only</option></select></label>
    <input id="telemetry-file" type="file" accept=".jsonl,.ndjson,.json" hidden>
    <p id="recording-name" class="note" hidden />
    <div id="simulator-controls" hidden>
      <div id="profile" class="settings-divider" role="separator">Simulator</div>
      <label>Choose simulator profile<span class="profile-choice"><select id="profiles" /><span id="profile-name" aria-hidden="true" /></span></label>
      <div class="connect-row"><button id="restart" type="button">Restart profile</button><span>or</span><button id="load-config" type="button">Load config</button></div>
      <p id="simulator-message" class="note" role="status" hidden />
      <input id="files" type="file" webkitdirectory multiple hidden>
    </div>
  </Panel>
</template>
