<!--
  Happy Hare Console
  Scene view

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: The filament path: the scene's model worked out into a drawing, which its components render. scene.js, which
        drew it before them, can be switched to from the Debug settings to compare the two

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
// What is pressed in it is found by the part it is in.
import { nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import GateMenu from './GateMenu.vue'
import { engine } from '../composables/useEngine'
import { followParameterLink } from '../composables/useParameterLink'
import { setScene } from '../composables/useScene'
import { tooltipShown } from '../composables/useTooltip'
import { BYPASS } from '../core/bypass.ts'
import { gateMenu } from '../core/gate-menu.ts'
import { nfcMenu } from '../core/nfc-menu.ts'
import { td1Menu } from '../core/td1-menu.ts'
import { unitInfo } from '../core/unit-info.ts'
import { spoolSpacingPixels } from '../core/util.ts'
import { createSceneModel } from '../scene/model/scene.ts'
import type { Drawing, SceneModel } from '../scene/model/scene.ts'
import type { View } from '../scene/model/context.ts'
import SceneDrawing from '../scene/parts/SceneDrawing.vue'
import { createScene } from '../scene/scene.js'
import { useLibrary } from '../stores/library'
import { useSettings } from '../stores/settings'
import { useUi } from '../stores/ui'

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
    heatingPreview: debug.heatingPreview,
    previewGateCount: Number(debug.previewGateCount) || 0,
    nozzleDiameter: debug.nozzleDiameter,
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
    debug.heatingPreview,
    debug.nozzleDiameter,
  ],
  () => engine().redraw(),
)

// A gate's spool or number has the gate's menu. A TD-1 scanner and a unit's shared NFC reader have menus of their
// own: a scanner in the path is known by its gate, the off-path one and the reader, both in a unit's footer, by their unit
type Subject = number | { gate?: number; offpath?: number; nfc?: number }
const SCANNERS =
  '[data-part="td1"],[data-part="td1-reader"],[data-part="td1-pending"],[data-part="td1-waiting"],[data-part="nfc-reader"]'
function scannerOf(element: Element): Subject | null {
  const scanner = element.closest<HTMLElement>(SCANNERS)
  if (!scanner) return null
  if (scanner.dataset.part === 'nfc-reader') return { nfc: Number(scanner.dataset.unit) }
  if (scanner.dataset.part === 'td1') return { gate: Number(scanner.dataset.gate) }
  // A reading waiting shows on the selected unit, which need not be the scanner's
  const units = (unitInfo(engine().store.unitObjects, -1) || []).filter((unit) => unit.td1Device)
  const shown = Number(scanner.closest<HTMLElement>('[data-unit]')?.dataset.unit)
  const owner = units.find((unit) => unit.index === shown) ?? units[0]
  return owner ? { offpath: owner.index } : null
}
function menuItems(subject: Subject) {
  const { unitObjects, connected } = engine().store
  if (typeof subject !== 'object') return gateMenu(unitObjects, subject, connected)
  return subject.nfc === undefined
    ? td1Menu(unitObjects, subject, connected)
    : nfcMenu(unitObjects, subject.nfc, connected)
}
const menuTitle = (subject: Subject) =>
  typeof subject !== 'object'
    ? subject === BYPASS
      ? 'Bypass'
      : `Gate ${subject}`
    : subject.nfc !== undefined
      ? 'NFC · shared reader'
      : subject.offpath === undefined
        ? `TD-1 · Gate ${subject.gate}`
        : 'TD-1 · off-path'

// A scene that is animating is redrawn before the button comes up, so no click follows: the link or gate is taken
// at the press and followed at the release, where a picker it opens stays open
let pressedLink: DOMStringMap | null = null,
  pressedSubject: Subject | null = null
function pressed(event: MouseEvent) {
  const part = event.target as Element,
    primary = event.button === 0
  const link = primary ? part.closest<HTMLElement>('[data-parameter]') : null
  pressedLink = link ? { ...link.dataset } : null
  if (link) event.preventDefault()
  const gate =
    primary && !link ? part.closest<HTMLElement>('[data-part="espooler"],[data-part="gate-status-pill"]') : null
  pressedSubject = gate
    ? 'bypass' in gate.dataset
      ? BYPASS
      : Number(gate.dataset.gate)
    : primary && !link
      ? scannerOf(part)
      : null
}
function released(event: MouseEvent) {
  const link = pressedLink,
    subject = pressedSubject
  pressedLink = pressedSubject = null
  // after the click, if one follows: it would close the picker again
  if (link && event.button === 0) setTimeout(() => followParameterLink(event, link))
  if (subject !== null && event.button === 0 && !engine().store.offline)
    menu.value?.open(subject, event.clientX, event.clientY)
}

const hooks = {
  now: () => engine().now(),
  requestFrame: () => engine().redraw(),
  rackHeld: () => tooltipShown() || Boolean(menu.value?.isOpen()) || library.dragging(),
  rackMoved: () => menu.value?.close(),
}
// One of the two draws the scene: the model, whose drawing the components render, or scene.js into an <svg> of its own
const model = shallowRef<SceneModel | null>(null),
  drawing = shallowRef<Drawing | null>(null)
let classic: ReturnType<typeof createScene> | null = null
function build() {
  drawing.value = null
  classic = debug.classicScene ? createScene(svg.value, hooks) : null
  model.value = debug.classicScene ? null : createSceneModel(hooks)
}
// The <svg> is another one for each of them, so the page has it before the scene is built
watch(
  () => debug.classicScene,
  async () => {
    await nextTick()
    build()
    engine().redraw()
  },
)
const drawer = () => classic ?? model.value!
function render(view: object) {
  if (classic) return classic.render(view, sceneSettings())
  const drawn = model.value!.render(view as View, sceneSettings())
  drawing.value = drawn
  return { warnings: drawn.warnings, unitSensors: drawn.unitSensors }
}
// A click on the background brings the rack straight back to the selected gate, as the idle timer would
function background(event: MouseEvent) {
  if (!(event.target as Element).closest('[role="button"],[data-sensor],[data-part="espooler"],[data-tooltip]'))
    model.value?.resetRack()
}
// Any pointer, key or tooltip use counts as activity: a rack left scrolled by hand is brought back only once idle
const ACTIVITY = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'focusin']
const active = () => model.value?.active()

onMounted(() => {
  build()
  for (const type of ACTIVITY) document.addEventListener(type, active, { passive: true, capture: true })
  setScene({
    render,
    advanceSpools: (now, playing) =>
      classic
        ? classic.advanceSpools(now, playing as Parameters<typeof classic.advanceSpools>[1])
        : model.value!.advanceSpools(now, playing as Parameters<SceneModel['advanceSpools']>[1]),
    updateSpoolMotion: () => drawer().updateSpoolMotion(),
    returnRackWhenIdle: () => drawer().returnRackWhenIdle(),
    returnRackFor: (script) => drawer().returnRackFor(script),
    resetSpoolArrows: () => drawer().resetSpoolArrows(),
    clear: () => (classic ? classic.clear() : (drawing.value = null)),
    refreshMenu: () => menu.value?.refresh(),
  })
})
onBeforeUnmount(() => {
  for (const type of ACTIVITY) document.removeEventListener(type, active, { capture: true })
})
</script>

<template>
  <svg
    v-if="debug.classicScene"
    id="scene"
    key="classic"
    ref="svg"
    :class="{ 'hide-dimensions': !settings.values.showDimensions }"
    viewBox="0 0 850 710"
    role="img"
    aria-label="Filament path from MMU through Bowden to extruder"
    @mousedown="pressed"
    @mouseup="released"
    @keydown="followParameterLink"
  />
  <svg
    v-else
    id="scene"
    key="components"
    ref="svg"
    :class="{ 'hide-dimensions': !settings.values.showDimensions }"
    :viewBox="drawing?.viewBox ?? '0 0 850 710'"
    role="img"
    aria-label="Filament path from MMU through Bowden to extruder"
    @mousedown="pressed"
    @mouseup="released"
    @click="background"
    @keydown="followParameterLink"
  >
    <SceneDrawing
      v-if="drawing && model"
      :drawing="drawing"
      :renderers="model.spoolRenderers"
      @scroll="model.scrollRack($event)"
    />
  </svg>
  <GateMenu ref="menu" :items="menuItems" :title="menuTitle" @run="engine().send($event)" />
</template>
