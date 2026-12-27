<!--
  Happy Hare Console
  Clog and tangle detection panel

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: The encoder's clog meter and the sync-feedback FlowGuard meter, each where the selected unit has what it
        reads, and "n/a" where it has neither

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import { computed } from 'vue'
import Panel from '../components/Panel.vue'
import EncoderMeter from '../components/EncoderMeter.vue'
import FlowguardMeter from '../components/FlowguardMeter.vue'
import { useFrame } from '../composables/useFrame'
import { t } from '../composables/useI18n'

const frame = useFrame()
const meters = computed(() => frame.value?.meters)
</script>

<template>
  <Panel
    id="flow-meters"
    tag="section"
    class="card"
    panel="flowguard"
    :name="t('Panels.FlowGuard.Title')"
    :aria-label="t('Panels.FlowGuard.Label')"
  >
    <template #heading
      ><h2>{{ t('Panels.FlowGuard.Title') }}</h2></template
    >
    <div class="flow-meters">
      <EncoderMeter v-if="meters?.encoder" :meter="meters.encoder" />
      <FlowguardMeter v-if="meters?.flowguard" :meter="meters.flowguard" />
      <p v-if="!meters?.encoder && !meters?.flowguard" class="flow-none">{{ t('Panels.FlowGuard.None') }}</p>
    </div>
  </Panel>
</template>
