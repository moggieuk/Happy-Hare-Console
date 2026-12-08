<!--
  Happy Hare Console
  Spool style picker

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: Choose how the spools are drawn, from a preview of each style

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import { computed, ref } from 'vue'
import { renderSpool } from '../scene/spool.ts'
import type { SpoolStyle } from '../core/settings.ts'
import { useSettings } from '../stores/settings'

const STYLES: [SpoolStyle, string][] = [
  ['cardboard-windowed', 'Cardboard · windowed'],
  ['dark-windowed', 'Black plastic · windowed'],
  ['cardboard-solid', 'Cardboard · solid'],
  ['dark-solid', 'Black plastic · solid'],
]
const settings = useSettings()
const menu = ref<HTMLDetailsElement | null>(null)
function preview(style: SpoolStyle, idPrefix: string) {
  const realism = settings.values.spoolRealism
  return `<svg viewBox="0 0 40 44" aria-hidden="true"><g transform="translate(14 22)">${renderSpool({
    idPrefix,
    style,
    color: '36ad79',
    fillPercent: 90,
    shadowStyle: realism ? 'blur' : 'crisp',
    windingLines: realism,
    viewAngle: (77 * Math.PI) / 180,
  })}</g></svg>`
}
// The summary has its own resources: sharing a choice's would duplicate SVG ids
const current = computed(() => preview(settings.values.spoolStyle, 'spool-preview-current'))
function choose(style: SpoolStyle) {
  settings.set('spoolStyle', style)
  if (menu.value) menu.value.open = false
}
</script>

<template>
  <div id="spool-type-label" class="setting-label">Spool type</div>
  <details id="spool-style-menu" ref="menu" class="spool-style-picker">
    <summary aria-labelledby="spool-type-label"><span id="spool-style-current" v-html="current" /></summary>
    <div id="spool-style-grid" role="group" aria-label="Spool type">
      <label v-for="[style, name] in STYLES" :key="style" class="spool-style-choice" :data-tooltip="name">
        <input
          type="radio"
          name="spool-style"
          :value="style"
          :aria-label="name"
          :checked="settings.values.spoolStyle === style"
          @change="choose(style)"
        />
        <span class="spool-style-preview" v-html="preview(style, `spool-preview-${style}`)" />
      </label>
    </div>
  </details>
</template>
