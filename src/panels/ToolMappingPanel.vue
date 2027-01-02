<!--
  Happy Hare Console
  Tool mapping panel

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: The tool to gate chart and the endless spool groups, and the edits made on it

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import { onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import Panel from '../components/Panel.vue'
import { confirmAction } from '../composables/useConfirm'
import { engine } from '../composables/useEngine'
import { useFrame } from '../composables/useFrame'
import { createTtgEdit } from '../composables/ttg-edit.ts'
import { realGates } from '../core/bypass.ts'
import { ttgMapChart, mappedWith } from '../core/ttg-map.ts'
import { usePage } from '../stores/page'
import type { Frame } from '../composables/useFrame'
import { t } from '../composables/useI18n'

type Shown = Frame['state'] | null | undefined

const frame = useFrame(),
  page = usePage()
const panel = ref<InstanceType<typeof Panel> | null>(null),
  svg = ref<SVGSVGElement | null>(null)
const shown = reactive({ present: false, editing: false, edited: false, interactive: false })
let drawn = '',
  state: Shown = null,
  map: number[] = [],
  groups: number[] = []
let edit: ReturnType<typeof createTtgEdit> | null = null

// Happy Hare sets the groups itself from the gate map where it is told to, and ignores any it is given
const groupsEditable = () =>
  !Number(engine().store.setup?.parameters?.find((parameter) => parameter.name === 'endless_spool_auto_groups')?.value)
// The map can be changed while the chart shows the printer as it is now, and the printer is idle
function editable() {
  const store = engine().store
  return Boolean(store.connected && store.identified && store.unitObjects.mmu?.enabled !== false && page.commandable)
}
// Drawn at once, and only when what it shows changes: an edit marks what is under the pointer as soon as it is drawn
function render(next: Shown) {
  if (!edit || !svg.value) return
  const gateMap = next?.gate_map,
    numGates = realGates(next)
  state = next
  map = gateMap?.ttg_map || []
  groups = gateMap?.endless_spool_groups || []
  const editing = edit.state()
  const inputs = {
    numGates,
    ttgMap: mappedWith(map, editing.edits),
    groups: mappedWith(groups, editing.groupEdits),
    gateStatus: next?.gate_status || [],
    tool: next?.tool ?? -1,
    gate: next?.gate ?? -1,
    editing: editing.editing,
    selection: editing.selection,
    interactive: editable(),
    groupsEditable: groupsEditable(),
    edited: editing.edited,
  }
  const key = JSON.stringify(inputs)
  if (key === drawn) return
  drawn = key
  Object.assign(shown, {
    present: Boolean(numGates),
    editing: editing.editing,
    edited: editing.edited,
    interactive: inputs.interactive,
  })
  svg.value.classList.toggle('editable', inputs.interactive)
  if (!numGates) return
  const { viewBox, markup } = ttgMapChart(inputs)
  svg.value.setAttribute('viewBox', viewBox)
  svg.value.innerHTML = markup
}
onMounted(() => {
  if (!svg.value || !panel.value) return
  edit = createTtgEdit({
    svg: svg.value,
    panel: panel.value.$el,
    mapOf: () => map,
    groupsOf: () => groups,
    editable,
    redraw: () => render(state),
    run: (commands) => commands.forEach((command) => engine().send(command)),
    ask: (apply, keep) =>
      confirmAction(t('Panels.ToolMapping.ApplyQuestion'), t('Panels.ToolMapping.Apply'), apply, {
        cancel: t('Panels.ToolMapping.KeepEditing'),
        cancelled: keep,
      }),
  })
})
onBeforeUnmount(() => edit?.destroy())
watch(frame, (view) => render(view?.state))
watch(
  () => page.commandable,
  () => render(state),
)
const reset = () => confirmAction(t('Panels.ToolMapping.ResetQuestion'), t('Common.Reset'), () => edit?.reset())
</script>

<template>
  <Panel
    id="tool-mapping"
    ref="panel"
    tag="section"
    class="card"
    panel="tool-mapping"
    :name="t('Panels.ToolMapping.Title')"
    heading-class=""
    :aria-label="t('Panels.ToolMapping.Title')"
    :hidden="!shown.present"
  >
    <template #heading
      ><h2>{{ t('Panels.ToolMapping.Title') }}</h2>
      <span class="ttg-tools"
        ><button
          id="ttg-undo"
          type="button"
          :data-tooltip="t('Panels.ToolMapping.UndoTooltip')"
          :hidden="!shown.edited"
          @click="edit?.undo()"
        >
          {{ t('Panels.ToolMapping.Undo') }}</button
        ><span id="ttg-editing" class="console-live editing" role="status" :hidden="!shown.editing"
          ><span aria-hidden="true" />{{ t('Panels.ToolMapping.Editing') }}</span
        ><button
          id="ttg-reset"
          type="button"
          :data-tooltip="t('Panels.ToolMapping.ResetTooltip')"
          :hidden="shown.editing"
          :disabled="!shown.interactive"
          @click="reset"
        >
          {{ t('Common.Reset') }}
        </button></span
      ></template
    >
    <svg id="ttg-map" ref="svg" role="img" :aria-label="t('Panels.ToolMapping.MapLabel')" />
    <!-- Said only while the map can be changed and is not being: its line is kept, so the panel's height holds -->
    <p
      id="ttg-hint"
      class="note"
      :class="{ off: !shown.interactive || shown.editing }"
      :aria-hidden="!shown.interactive || shown.editing"
    >
      {{ t('Panels.ToolMapping.ClickToEdit') }}
    </p>
  </Panel>
</template>
