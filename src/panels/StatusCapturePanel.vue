<script setup lang="ts">
import Panel from '../components/Panel.vue';
</script>

<template>
  <Panel id="status-capture-card" class="card collapsible" panel="trace" name="Status capture" heading-class="trace-heading" hidden>
    <template #heading><h2 id="capture-title" tabindex="0">Status capture</h2></template>
    <div id="status-capture" role="log" aria-label="Status capture" />
    <div class="trace-footer">
      <div class="controls timeline-control">
        <input id="status-timeline" aria-label="Status update position" type="range" min="0" max="0" value="0">
        <div id="status-ticks" class="slider-ticks" aria-hidden="true" />
      </div>
      <button id="save-status" type="button" aria-label="Save capture" disabled>Save</button>
    </div>
  </Panel>
</template>
