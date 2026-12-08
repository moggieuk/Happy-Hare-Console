<!--
  Happy Hare Console
  Status row

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: An object and its fields as they are listed everywhere: the heading bold, each field on its own line
        with its name grayed

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
// With a `note` the fields open and close under the heading.
defineProps<{ heading: string; fields: string[][]; note?: string | null }>()
</script>

<template>
  <details v-if="note" class="capture-row">
    <summary>
      <span class="capture-object">{{ heading }}</span><span class="capture-note">{{ note }}</span>
    </summary>
    <span v-for="[field, value] in fields" :key="field" class="capture-field"
      ><span class="capture-key">{{ field }}: </span>{{ value }}</span
    >
  </details>
  <div v-else class="capture-row">
    <span class="capture-object">{{ heading }}</span>
    <span v-for="[field, value] in fields" :key="field" class="capture-field"
      ><span class="capture-key">{{ field }}: </span>{{ value }}</span
    >
  </div>
</template>
