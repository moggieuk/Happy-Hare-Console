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
import { onParameterLink } from '../composables/useParameterLink'
import { parameterGroups, parameterText } from '../core/editor.ts'
import { useEditor, type Parameter } from '../stores/editor'
import { usePage } from '../stores/page'
import { t } from '../composables/useI18n'

interface Group {
  id: string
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
const held = computed(() => page.offline || page.busy || !page.commandable)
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

async function link(event: Event) {
  const target = (event.target as Element).closest<HTMLElement>('[data-parameter]')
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
        tell(t('Panels.Parameters.NoMacroVariables'), true)
        return
      }
      menu.value!.scrollIntoView({ block: 'nearest' })
      menu.value!.focus()
      menu.value!.style.setProperty('--macro-picker-padding', '400px')
      menu.value!.showPicker()
      requestAnimationFrame(() => group.scrollIntoView({ block: 'start', inline: 'nearest' }))
      return
    }
    const id = target.dataset.parameter ?? '',
      from = editor.unit
    const look = async (unit?: number) => {
      if (unit !== undefined) engine().selectUnit(unit)
      await engine().refreshEditor()
      filter.value = ''
      await nextTick()
      return ids.value.includes(id)
    }
    let found = await look(Number(target.dataset.unit) >= 0 ? Number(target.dataset.unit) : undefined)
    // A unit has only the parameters of what it is fitted with, so one it lacks is looked for in the others
    const first = editor.unit
    for (let unit = 0; !found && unit < editor.units.length; unit++) if (unit !== first) found = await look(unit)
    if (!found) {
      await look(from)
      tell(t('Panels.Parameters.NoParameter'), true)
      return
    }
    selected.value = id
    show()
    await nextTick()
    valueBox.value!.focus()
    valueBox.value!.select()
    menu.value!.scrollIntoView({ block: 'nearest' })
    tell(
      editor.units.length > 1
        ? t('Panels.Parameters.SelectedIn', { unit: editor.units[editor.unit] })
        : t('Panels.Parameters.Selected'),
    )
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
    :name="t('Panels.Parameters.Title')"
    start-collapsed
    :aria-label="t('Panels.Parameters.Title')"
    :hidden="page.offline"
  >
    <template #heading
      ><h2>{{ t('Panels.Parameters.Title') }}</h2></template
    >
    <label
      >{{ t('Panels.Parameters.Unit')
      }}<select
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
      :placeholder="t('Panels.Parameters.FilterPlaceholder')"
      :aria-label="t('Panels.Parameters.FilterLabel')"
      :disabled="page.offline"
    />
    <label
      >{{ t('Panels.Parameters.Parameter')
      }}<select
        id="parameter"
        ref="menu"
        v-model="selected"
        :disabled="page.offline"
        @change="chosen"
        @pointerdown="unpad"
      >
        <optgroup v-for="group in groups" :key="group.id" :label="group.label" :data-macro="group.macro || undefined">
          <template v-for="section in group.sections" :key="section.section">
            <option v-if="section.section" disabled value="" class="parameter-section">{{ section.section }}</option>
            <option v-for="item in section.parameters" :key="item.id" :value="item.id">{{ item.name }}</option>
          </template>
        </optgroup>
      </select></label
    >
    <label
      >{{ t('Panels.Parameters.Value') }}<input id="value" ref="valueBox" v-model="value" :disabled="page.offline"
    /></label>
    <button id="apply" :disabled="held" @click="parameter && engine().applyParameter(parameter, value)">
      {{ parameter?.macro ? t('Panels.Parameters.ApplyMacro') : t('Panels.Parameters.ApplyConfig') }}
    </button>
    <p class="note">
      {{ t('Panels.Parameters.Note') }}
    </p>
    <p id="message" role="status" :class="{ error: page.message.error }">{{ page.message.text }}</p>
  </Panel>
</template>
