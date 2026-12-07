<script setup lang="ts">
import Panel from '../components/Panel.vue';
import {useSettings} from '../stores/settings';

const settings = useSettings();
</script>

<template>
  <Panel id="toolhead-movement" class="card collapsible" panel="toolhead-movement" name="Toolhead movement" start-collapsed heading-class="" hidden>
    <template #heading>
      <h2 data-short="Toolhead">Toolhead movement</h2>
      <span id="thm-status" class="thm-status" role="status" />
      <label class="thm-corner">Origin
        <select id="thm-corner" :value="settings.values.originCorner" aria-label="The corner of the build plate that X 0, Y 0 is at"
          @change="settings.set('originCorner', ($event.target as HTMLSelectElement).value)">
          <option value="front-left">Front left</option><option value="front-right">Front right</option>
          <option value="rear-left">Rear left</option><option value="rear-right">Rear right</option>
        </select>
      </label>
    </template>
    <div id="thm-readout" class="thm-readout" />
    <p id="thm-note" hidden />
    <svg id="thm-map" role="img" aria-label="The build plate from above, with the toolhead's path and its height beside it" />
  </Panel>
</template>
