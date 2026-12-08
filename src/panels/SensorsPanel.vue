<!--
  Happy Hare Console
  Sensors and components panel

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: The sensors and devices of the MMU as chips, with what each one reads

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import { computed } from 'vue'
import Panel from '../components/Panel.vue'
import { engine } from '../composables/useEngine'
import { useFrame } from '../composables/useFrame'
import { sensorChips, deviceRows } from '../core/readout.ts'
import { usePage } from '../stores/page'
import { t } from '../composables/useI18n'

const page = usePage(),
  frame = useFrame()
const sensors = computed(() =>
  frame.value?.unitSensors
    ? sensorChips(frame.value.unitSensors, { offline: page.offline, atLatest: frame.value.atLatest })
    : [],
)
const held = computed(() => page.offline || !frame.value?.atLatest || page.busy || !page.simulator)
const devices = computed<string[][]>(() => (frame.value ? deviceRows(frame.value.state) : []))
</script>

<template>
  <Panel
    id="sensor-readout"
    tag="section"
    class="card"
    panel="sensors"
    :name="t('Panels.Sensors.Title')"
    start-collapsed
    :aria-label="t('Panels.Sensors.Label')"
  >
    <template #heading
      ><h2>{{ t('Panels.Sensors.Title') }}</h2></template
    >
    <div id="sensors">
      <button
        v-for="sensor in sensors"
        :key="sensor.name"
        type="button"
        class="chip sensor-chip"
        :class="sensor.state"
        :disabled="held"
        :aria-pressed="sensor.enabled"
        :aria-label="sensor.description"
        :data-tooltip="sensor.tooltip"
        @click="engine().toggleSensor(sensor.name, !sensor.enabled)"
      >
        {{ sensor.label }}
      </button>
    </div>
    <div id="devices">
      <template v-for="[name, status] in devices" :key="name"
        ><span class="device-name">{{ name }}</span
        ><span class="chip">{{ status }}</span></template
      >
    </div>
  </Panel>
</template>
