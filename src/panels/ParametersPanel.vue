<script setup lang="ts">
import Panel from '../components/Panel.vue';
</script>

<template>
  <Panel id="runtime-parameters" tag="aside" panel="parameters" name="Runtime parameters" start-collapsed aria-label="Runtime parameters">
    <template #heading><h2>Runtime parameters</h2></template>
    <label>MMU unit<select id="unit" /></label>
    <input id="filter" type="search" placeholder="Filter parameters and variables" aria-label="Filter parameter and macro variable names">
    <label>Parameter<select id="parameter" /></label>
    <label>Value<input id="value"></label>
    <button id="apply">Apply MMU_TEST_CONFIG</button>
    <p class="note">
      Runtime settings and macro variables apply to the live system. Macro values use Python literals. Changes are
      temporary.
    </p>
    <p id="message" role="status" />
  </Panel>
</template>
