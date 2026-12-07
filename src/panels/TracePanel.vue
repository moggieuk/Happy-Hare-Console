<script setup lang="ts">
import Panel from '../components/Panel.vue';
</script>

<template>
  <Panel class="card collapsible" panel="trace" name="Movement trace" heading-class="trace-heading">
    <template #heading>
      <h2 id="trace-title" tabindex="0" data-short="Trace">Movement trace</h2>
      <label class="trace-options"><input id="show-internal" type="checkbox" data-tooltip="Show diagnostic updates; playback skips these rows">Show internal updates</label>
    </template>
    <div id="trace" role="log" />
    <div class="trace-footer">
      <div class="controls timeline-control">
        <input id="timeline" aria-label="Trace position" type="range" min="0" max="0" value="0">
        <div id="toolchange-ticks" aria-hidden="true" />
      </div>
      <button id="save-motion" type="button" aria-label="Save telemetry" hidden>Save</button>
    </div>
  </Panel>
</template>
