<!--
  Happy Hare Console
  Scene view

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: The filament path: the scene's model worked out into a drawing, which its components render

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
import { onBeforeUnmount, onMounted, provide, ref, shallowRef, watch } from 'vue'
import GateMenu from './GateMenu.vue'
import { engine } from '../composables/useEngine'
import { followParameterLink } from '../composables/useParameterLink'
import { setScene } from '../composables/useScene'
import { tooltipShown } from '../composables/useTooltip'
import { BYPASS } from '../core/bypass.ts'
import { encoderMenu } from '../core/encoder-menu.ts'
import { gateMenu } from '../core/gate-menu.ts'
import { nfcMenu } from '../core/nfc-menu.ts'
import { sensorMenu } from '../core/sensor-menu.ts'
import type { SensorChange } from '../core/sensor-menu.ts'
import { short } from '../core/util.ts'
import { td1Menu } from '../core/td1-menu.ts'
import { unitInfo } from '../core/unit-info.ts'
import { spoolSpacingPixels } from '../core/util.ts'
import { createSceneModel } from '../scene/model/scene.ts'
import type { Drawing, SceneModel } from '../scene/model/scene.ts'
import type { View } from '../scene/model/context.ts'
import SceneDrawing from '../scene/parts/SceneDrawing.vue'
import { SCENE_MENU } from '../scene/parts/keys.ts'
import type { MenuSubject } from '../scene/parts/keys.ts'
import { useLibrary } from '../stores/library'
import { usePage } from '../stores/page'
import { useSettings } from '../stores/settings'
import { useUi } from '../stores/ui'
import { t } from '../composables/useI18n'

const settings = useSettings(),
  library = useLibrary(),
  debug = useUi().debug
const svg = ref<SVGSVGElement | null>(null),
  menu = ref<InstanceType<typeof GateMenu> | null>(null)

// How the scene is drawn: the remembered choices, the page it is drawn in, and the debug controls
function sceneSettings() {
  const chosen = settings.values
  return {
    spoolSpacing: spoolSpacingPixels(chosen.spoolSpacing),
    spoolAngle: chosen.spoolAngle,
    spoolStyle: chosen.spoolStyle,
    spoolRealism: chosen.spoolRealism,
    unitLogos: chosen.unitLogos,
    unitNames: chosen.unitNames,
    toolNumbers: chosen.toolNumbers,
    dark: chosen.theme === 'dark',
    width: svg.value!.clientWidth,
    reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
    previewGateCount: Number(debug.previewGateCount) || 0,
    scaleBoundaries: debug.scaleBoundaries,
  }
}
watch(
  () => [
    settings.values.spoolStyle,
    settings.values.spoolRealism,
    settings.values.spoolAngle,
    settings.values.spoolSpacing,
    settings.values.unitLogos,
    settings.values.unitNames,
    settings.values.toolNumbers,
    debug.previewGateCount,
    debug.scaleBoundaries,
  ],
  () => engine().redraw(),
)

// A gate's spool or number has the gate's menu. A TD-1 scanner, a unit's shared NFC reader and an encoder have menus
// of their own: a scanner in the path is known by its gate, the off-path one and the reader, both in a unit's footer,
// by their unit
const page = usePage()
// Nothing in a menu can be sent while the page is playing or the printer is in the middle of an action
function menuItems(subject: MenuSubject) {
  const { unitObjects } = engine().store,
    connected = engine().store.connected && page.commandable
  if (typeof subject !== 'object') return gateMenu(unitObjects, subject, connected)
  if ('encoder' in subject) return encoderMenu(unitObjects, subject, connected)
  if ('sensor' in subject) {
    const shown = drawing.value?.unitSensors.find(([name]) => name === subject.sensor)?.[1]
    return sensorMenu(shown, simulated())
  }
  return 'nfc' in subject ? nfcMenu(unitObjects, subject.nfc, connected) : td1Menu(unitObjects, subject, connected)
}
const menuTitle = (subject: MenuSubject) =>
  typeof subject !== 'object'
    ? subject === BYPASS
      ? t('Common.Bypass')
      : t('Common.Gate', { gate: subject })
    : 'sensor' in subject
      ? short(subject.sensor)
      : 'encoder' in subject
        ? subject.gate === undefined
          ? t('Scene.Encoder')
          : t('GateMenu.EncoderGate', { gate: subject.gate })
        : 'nfc' in subject
          ? t('GateMenu.NfcShared')
          : 'gate' in subject
            ? t('GateMenu.Td1Gate', { gate: subject.gate })
            : t('GateMenu.Td1OffPath')

// Only a connected simulator's sensors can be put in a state
const simulated = () => page.simulator && page.connected && !page.offline
// A sensor's item changes the simulator; every other item is a command
function run(command: string, item: { sensor?: SensorChange }, subject: unknown) {
  if (item.sensor) engine().setSensor((subject as { sensor: string }).sensor, item.sensor)
  else engine().send(command)
}
// A part that is clicked opens its menu there
provide(SCENE_MENU, (subject, event) => {
  const { store } = engine()
  if (store.offline) return
  if (typeof subject === 'object' && 'sensor' in subject && !simulated()) return
  if (typeof subject === 'object' && 'offpath' in subject) {
    // A reading waiting shows on the selected unit, which need not be the scanner's
    const shown = subject.offpath
    const units = (unitInfo(store.unitObjects, -1) || []).filter((unit) => unit.td1Device)
    const owner = units.find((unit) => unit.index === shown) ?? units[0]
    if (!owner) return
    subject = { offpath: owner.index }
  }
  menu.value?.open(subject, event.clientX, event.clientY)
})

const hooks = {
  now: () => engine().now(),
  requestFrame: () => engine().redraw(),
  rackHeld: () => tooltipShown() || Boolean(menu.value?.isOpen()) || library.dragging(),
  rackMoved: () => menu.value?.close(),
}
// The model works each frame out into a drawing, which the components render
const model = createSceneModel(hooks),
  drawing = shallowRef<Drawing | null>(null)
function render(view: object) {
  const drawn = (drawing.value = model.render(view as View, sceneSettings()))
  return { warnings: drawn.warnings, unitSensors: drawn.unitSensors }
}
// A label that is clicked opens its parameter in the editor. A click on the background brings the rack straight
// back to the selected gate, as the idle timer would
function clicked(event: MouseEvent) {
  followParameterLink(event)
  if (
    !(event.target as Element).closest(
      '[role="button"],[data-sensor],[data-part="espooler"],[data-part="encoder"],[data-tooltip]',
    )
  )
    model.resetRack()
}
// Any pointer, key or tooltip use counts as activity: a rack left scrolled by hand is brought back only once idle
const ACTIVITY = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'focusin']
const active = () => model.active()

// A wider scene shows more of the rack, so it is drawn again when its width changes
let observer: ResizeObserver | null = null,
  drawnWidth = 0
onMounted(() => {
  drawnWidth = svg.value!.clientWidth
  if (typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(() => {
      const width = svg.value?.clientWidth ?? drawnWidth
      if (width === drawnWidth) return
      drawnWidth = width
      engine().redraw()
    })
    observer.observe(svg.value!)
  }
  for (const type of ACTIVITY) document.addEventListener(type, active, { passive: true, capture: true })
  setScene({
    render,
    advanceSpools: (now, playing) => model.advanceSpools(now, playing as Parameters<SceneModel['advanceSpools']>[1]),
    updateSpoolMotion: model.updateSpoolMotion,
    returnRackWhenIdle: model.returnRackWhenIdle,
    returnRackFor: model.returnRackFor,
    resetSpoolArrows: model.resetSpoolArrows,
    ejectReach: model.ejectReach,
    clear: () => (drawing.value = null),
    refreshMenu: () => menu.value?.refresh(),
  })
})
onBeforeUnmount(() => {
  observer?.disconnect()
  for (const type of ACTIVITY) document.removeEventListener(type, active, { capture: true })
})
</script>

<template>
  <svg
    id="scene"
    ref="svg"
    :class="{ 'hide-dimensions': !settings.values.showDimensions, offline: page.offline, simulated: simulated() }"
    :viewBox="drawing?.viewBox ?? '0 0 850 710'"
    role="img"
    :aria-label="t('Scene.Label')"
    @click="clicked"
    @keydown="followParameterLink"
  >
    <SceneDrawing v-if="drawing" :drawing="drawing" :renderers="model.spoolRenderers" @scroll="model.scrollRack" />
  </svg>
  <GateMenu ref="menu" :items="menuItems" :title="menuTitle" @run="run" />
</template>
