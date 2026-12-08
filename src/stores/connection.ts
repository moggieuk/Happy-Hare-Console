/* Copyright (C) 2022-2026 Paul Morgan. GPLv3. */
// What the header says of the connection: a label, and the state that colors its dot.
import { defineStore } from 'pinia'
import { ref } from 'vue'

export type ConnectionState = 'connected' | 'pending' | 'warning' | 'offline' | 'disconnected'

export const useConnection = defineStore('connection', () => {
  const text = ref('Connecting…')
  const state = ref<ConnectionState>('pending')
  function setStatus(label: string, to: ConnectionState) {
    text.value = label
    state.value = to
  }
  return { text, state, setStatus }
})
