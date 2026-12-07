<script setup lang="ts">
import Panel from '../components/Panel.vue';
</script>

<template>
  <Panel id="sensor-readout" tag="section" class="card" panel="sensors" name="Sensors &amp; Components" start-collapsed aria-label="Sensors and shared components">
    <template #heading><h2>Sensors &amp; Components</h2></template>
    <div id="sensors" />
    <div id="devices" />
  </Panel>
</template>
