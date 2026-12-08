/*
 * Happy Hare Console
 * Parameter editor store
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: What the Runtime parameters panel lists: the units, the one chosen, and its parameters and macro
 *       variables
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { defineStore } from 'pinia'
import { ref, shallowRef } from 'vue'

export interface Parameter {
  id?: string
  name: string
  macro?: string
  literal?: string
  value?: unknown
  [key: string]: unknown
}

export const useEditor = defineStore('editor', () => {
  const units = shallowRef<string[]>([])
  const unit = ref(0)
  const parameters = shallowRef<Parameter[]>([])
  function listed(store: any) {
    units.value = store.setup?.units || []
    unit.value = store.unit
    parameters.value = [...(store.setup?.parameters || []), ...(store.setup?.macro_parameters || [])]
  }
  return { units, unit, parameters, listed }
})
