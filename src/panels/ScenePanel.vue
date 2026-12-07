<script setup lang="ts">
import Panel from '../components/Panel.vue';
</script>

<template>
  <Panel class="card" panel="scene" name="Playback window" :collapsible="false" heading-class="">
    <template #heading>
      <h2 id="mode" tabindex="0" data-tooltip="Live view animates subscribed printer state. Telemetry playback reconstructs recorded movement." aria-description="Live view animates subscribed printer state. Telemetry playback reconstructs recorded movement.">Live</h2>
      <span id="position" />
    </template>
    <div class="scene-container">
      <div class="scene-annotations">
        <div id="scene-macros" />
        <div id="filament-error" class="scene-alert" data-kind="error" role="alert" hidden>
          <span class="warning-bang" aria-hidden="true">!</span>
          <span id="filament-error-message" />
          <div class="alert-actions"><button id="pause-unlock" type="button">Unlock</button><button id="pause-resume" type="button">Resume</button></div>
        </div>
        <div id="filament-notice" class="scene-alert" data-kind="notice" role="status" hidden>
          <span class="warning-bang" aria-hidden="true">i</span>
          <span id="filament-notice-message" />
        </div>
        <div id="filament-warning" class="scene-alert" data-kind="warning" role="status" hidden>
          <span class="warning-bang" aria-hidden="true">!</span>
          <span id="filament-warning-message" />
        </div>
      </div>
      <svg id="scene" viewBox="0 0 850 710" role="img" aria-label="Filament path from MMU through Bowden to extruder" />
    </div>
  </Panel>
</template>
