<script setup lang="ts">
import Panel from '../components/Panel.vue';
</script>

<template>
  <Panel id="tool-mapping" tag="section" class="card" panel="tool-mapping" name="Tool mapping" heading-class="" aria-label="Tool mapping" hidden>
    <template #heading><h2>Tool mapping</h2><span class="ttg-tools"><button id="ttg-undo" type="button" data-tooltip="Undo the last change" hidden>Undo</button><span id="ttg-editing" class="console-live editing" role="status" hidden><span aria-hidden="true" />Edit</span><button id="ttg-reset" type="button" data-tooltip="Reset the map and the endless spool groups to their configured defaults">Reset</button></span></template>
    <svg id="ttg-map" role="img" aria-label="Tools and the gates they are mapped to, with endless spool groups" />
  </Panel>
</template>
