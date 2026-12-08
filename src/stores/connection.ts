/*
 * Happy Hare Console
 * Connection store
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: What the header says of the connection: a label, and the state that colors its dot
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { defineStore } from 'pinia'
import { ref } from 'vue'
import { t } from '../core/i18n.ts'

export type ConnectionState = 'connected' | 'pending' | 'warning' | 'offline' | 'disconnected'

export const useConnection = defineStore('connection', () => {
  const text = ref(t('Status.Connection.Connecting'))
  const state = ref<ConnectionState>('pending')
  function setStatus(label: string, to: ConnectionState) {
    text.value = label
    state.value = to
  }
  return { text, state, setStatus }
})
