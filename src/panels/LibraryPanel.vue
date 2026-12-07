<script setup lang="ts">
import Panel from '../components/Panel.vue';
</script>

<template>
  <Panel id="spool-library" class="card collapsible" panel="library" name="Spoolman library" start-collapsed heading-class="library-heading" hidden>
    <template #heading>
      <h2 data-short="Spoolman">Spoolman library</h2>
      <div class="library-search">
        <input id="library-filter" type="search" placeholder="Material, filament, vendor" aria-label="Show spools whose material, filament name or vendor has this">
        <select id="library-color" aria-label="Show spools of about this color"><option value="">Any color</option></select>
      </div>
      <div class="library-tools">
        <span id="library-count" />
        <button id="library-refresh" type="button" data-tooltip="Read the spools from Spoolman again">Refresh</button>
      </div>
    </template>
    <p id="library-status" hidden />
    <div id="spool-wall"><div id="spool-rack" /></div>
    <p id="library-mode" hidden />
  </Panel>
</template>
