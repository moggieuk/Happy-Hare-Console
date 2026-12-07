<script setup lang="ts">
import Panel from '../components/Panel.vue';
</script>

<template>
  <Panel class="card collapsible" panel="console" name="Console" heading-class="">
    <template #heading><h2 tabindex="0" data-tooltip="Live commands and responses · latest 500 lines. Independent of trace replay." aria-description="Live commands and responses · latest 500 lines. Independent of trace replay.">Console</h2><button id="clear-console" type="button">Clear</button></template>
    <div id="mini-console" role="log" aria-label="Simulator console" aria-live="polite" />
    <form id="command-form" class="command-row">
      <label for="command">Console command</label>
      <div class="command-input"><input id="command" value="MMU_LOAD" autocomplete="off" spellcheck="false"><button id="send" type="submit">Run</button></div>
    </form>
  </Panel>
</template>
