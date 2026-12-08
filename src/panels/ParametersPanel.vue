<!--
  Happy Hare Console
  Runtime parameters panel

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: List a unit's runtime parameters and macro variables, and apply a new value to one

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import Panel from '../components/Panel.vue'
import { engine } from '../composables/useEngine'
import { onParameterLink, type LinkData } from '../composables/useParameterLink'
import { parameterGroups, parameterText } from '../core/editor.ts'
import { useEditor, type Parameter } from '../stores/editor'
import { usePage } from '../stores/page'

interface Group {
  label: string
  macro: string
  sections: { section: string; parameters: { id: string; name: string }[] }[]
}
const page = usePage(),
  editor = useEditor()
const panel = ref<InstanceType<typeof Panel> | null>(null)
const menu = ref<HTMLSelectElement | null>(null),
  valueBox = ref<HTMLInputElement | null>(null)
const filter = ref(''),
  selected = ref(''),
  value = ref('')
const groups = computed<Group[]>(() => parameterGroups(editor.parameters, filter.value))
const ids = computed(() =>
  groups.value.flatMap((group) =>
    group.sections.flatMap((section) => section.parameters.map((parameter) => parameter.id)),
  ),
)
const parameter = computed<Parameter | undefined>(() =>
  editor.parameters.find((item) => (item.id || item.name) === selected.value),
)
const held = computed(() => page.offline || page.busy)
const show = () => {
  value.value = String(parameterText(parameter.value))
}
// A list read again or filtered keeps the parameter chosen where it still has it, and shows its value afresh
watch(
  groups,
  () => {
    if (!ids.value.includes(selected.value)) selected.value = ids.value[0] ?? ''
    show()
  },
  { flush: 'sync' },
)
const tell = (text: string, error = false) => {
  page.message = { text, error }
}
const unpad = () => menu.value?.style.removeProperty('--macro-picker-padding')
const chosen = () => {
  unpad()
  show()
}

async function link(event: Event, pressed: LinkData | null = null) {
  const target = pressed ? { dataset: pressed } : (event.target as Element).closest<HTMLElement>('[data-parameter]')
  if (!target) return
  if (event.type === 'keydown' && !['Enter', ' '].includes((event as KeyboardEvent).key)) return
  event.preventDefault()
  panel.value?.expand()
  try {
    if (target.dataset.macro) {
      filter.value = ''
      await nextTick()
      const name = target.dataset.macro.trim().split(/\s+/)[0].toUpperCase()
      const listed = [...menu.value!.querySelectorAll('optgroup')]
      const group = [name + '_VARS', '_' + name + '_VARS', name]
        .map((candidate) => listed.find((item) => item.dataset.macro?.toUpperCase() === candidate))
        .find(Boolean)
      if (!group) {
        tell('This macro has no editable variables in the current configuration.', true)
        return
      }
      menu.value!.scrollIntoView({ block: 'nearest' })
      menu.value!.focus()
      menu.value!.style.setProperty('--macro-picker-padding', '400px')
      menu.value!.showPicker()
      requestAnimationFrame(() => group.scrollIntoView({ block: 'start', inline: 'nearest' }))
      return
    }
    if (Number(target.dataset.unit) >= 0) engine().selectUnit(Number(target.dataset.unit))
    await engine().refreshEditor()
    filter.value = ''
    await nextTick()
    const id = target.dataset.parameter ?? ''
    if (!ids.value.includes(id)) {
      tell('This item has no editable parameter in the current configuration.', true)
      return
    }
    selected.value = id
    show()
    await nextTick()
    valueBox.value!.focus()
    valueBox.value!.select()
    menu.value!.scrollIntoView({ block: 'nearest' })
    tell('Parameter selected. Apply to update the live configuration.')
  } catch (error) {
    tell((error as Error).message, true)
  }
}
onMounted(() => onParameterLink(link))
onBeforeUnmount(() => onParameterLink(null))
</script>

<template>
  <Panel
    id="runtime-parameters"
    ref="panel"
    tag="aside"
    panel="parameters"
    name="Runtime parameters"
    start-collapsed
    aria-label="Runtime parameters"
    :hidden="page.offline"
  >
    <template #heading><h2>Runtime parameters</h2></template>
    <label
      >MMU unit<select
        id="unit"
        :value="editor.unit"
        :disabled="page.offline"
        @change="engine().chooseUnit(Number(($event.target as HTMLSelectElement).value || 0))"
      >
        <option v-for="(name, at) in editor.units" :key="at" :value="at">{{ name }}</option>
      </select></label
    >
    <input
      id="filter"
      v-model="filter"
      type="search"
      placeholder="Filter parameters and variables"
      aria-label="Filter parameter and macro variable names"
      :disabled="page.offline"
    />
    <label
      >Parameter<select
        id="parameter"
        ref="menu"
        v-model="selected"
        :disabled="page.offline"
        @change="chosen"
        @pointerdown="unpad"
      >
        <optgroup
          v-for="group in groups"
          :key="group.label"
          :label="group.label"
          :data-macro="group.macro || undefined"
        >
          <template v-for="section in group.sections" :key="section.section">
            <option v-if="section.section" disabled value="" class="parameter-section">{{ section.section }}</option>
            <option v-for="item in section.parameters" :key="item.id" :value="item.id">{{ item.name }}</option>
          </template>
        </optgroup>
      </select></label
    >
    <label>Value<input id="value" ref="valueBox" v-model="value" :disabled="page.offline" /></label>
    <button id="apply" :disabled="held" @click="parameter && engine().applyParameter(parameter, value)">
      {{ parameter?.macro ? 'Apply macro variable' : 'Apply MMU_TEST_CONFIG' }}
    </button>
    <p class="note">
      Runtime settings and macro variables apply to the live system. Macro values use Python literals. Changes are
      temporary.
    </p>
    <p id="message" role="status" :class="{ error: page.message.error }">{{ page.message.text }}</p>
  </Panel>
</template>
