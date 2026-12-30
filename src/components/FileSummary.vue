<!--
 * Happy Hare Console
 * File summary dialog
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Tells whoever chose or dropped a file what it holds, and asks whether to load it, or why it was not loaded
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { usePage } from '../stores/page'
import { t } from '../composables/useI18n'

const page = usePage()
const dialog = ref<HTMLDialogElement | null>(null)
const refusal = ref<HTMLDialogElement | null>(null)
watch(
  () => page.fileSummary,
  async (summary) => {
    if (!summary) return
    await nextTick()
    if (!dialog.value?.open) dialog.value?.showModal()
  },
)
watch(
  () => page.fileError,
  async (error) => {
    if (!error) return
    await nextTick()
    if (!refusal.value?.open) refusal.value?.showModal()
  },
)
</script>

<template>
  <dialog v-if="page.fileSummary" ref="dialog" class="confirm file-summary" @close="page.answerFile(false)">
    <h2>{{ page.fileSummary.name }}</h2>
    <p>{{ page.fileSummary.kind }}</p>
    <dl>
      <template v-for="{ label, value } in page.fileSummary.rows" :key="label">
        <dt>{{ label }}</dt>
        <dd>{{ value }}</dd>
      </template>
    </dl>
    <div class="confirm-actions">
      <button type="button" value="cancel" @click="page.answerFile(false)">{{ t('Common.Cancel') }}</button>
      <button type="button" value="ok" autofocus @click="page.answerFile(true)">
        {{ t('FileSummary.Ok') }}
      </button>
    </div>
  </dialog>
  <dialog
    v-if="page.fileError"
    ref="refusal"
    class="confirm file-summary"
    role="alertdialog"
    @close="page.fileError = ''"
  >
    <h2>{{ t('FileSummary.Refused') }}</h2>
    <p>{{ page.fileError }}</p>
    <div class="confirm-actions">
      <button type="button" value="ok" autofocus @click="page.fileError = ''">{{ t('Common.Close') }}</button>
    </div>
  </dialog>
</template>
