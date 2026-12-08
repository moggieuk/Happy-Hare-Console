<!--
  Happy Hare Console
  Confirmation dialog

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: Show the question useConfirm is waiting on, with its two answers

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { useConfirm } from '../composables/useConfirm'

const { waiting, answer } = useConfirm()
const dialog = ref<HTMLDialogElement | null>(null)
watch(waiting, async (question) => {
  if (!question) return
  await nextTick()
  dialog.value?.showModal()
})
</script>

<template>
  <dialog v-if="waiting" ref="dialog" class="confirm" @close="answer(false)">
    <p>{{ waiting.message }}</p>
    <div class="confirm-actions">
      <button type="button" value="cancel" @click="answer(false)">{{ waiting.cancel }}</button>
      <button type="button" value="ok" @click="answer(true)">{{ waiting.label }}</button>
    </div>
  </dialog>
</template>
