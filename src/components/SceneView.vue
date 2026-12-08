<!--
  Happy Hare Console
  Scene view

  Copyright (C) 2022-2026  moggieuk#6538 (discord)
                           moggieuk@hotmail.com

  Goal: The filament path, drawn by scene.js into an <svg> that is its alone: nothing here is rendered inside it

  (\_/)
  ( *,*)
  (")_(") Happy Hare Ready

  This file may be distributed under the terms of the GNU GPLv3 license.
-->
<script setup lang="ts">
// What is pressed in it is found by the part it is in.
import { onMounted, ref, watch } from 'vue'
import GateMenu from './GateMenu.vue'
import { engine } from '../composables/useEngine'
import { followParameterLink } from '../composables/useParameterLink'
import { setScene } from '../composables/useScene'
import { tooltipShown } from '../composables/useTooltip'
import { BYPASS } from '../core/bypass.js'
import { gateMenu } from '../core/gate-menu.js'
import { nfcMenu } from '../core/nfc-menu.js'
import { td1Menu } from '../core/td1-menu.js'
import { unitInfo } from '../core/unit-info.js'
import { spoolSpacingPixels } from '../core/util.js'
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
  const units = ((unitInfo(engine().store.unitObjects, -1) || []) as any[]).filter((unit) => unit.td1Device)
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

onMounted(() => {
  const scene = createScene(svg.value, {
    now: () => engine().now(),
    requestFrame: () => engine().redraw(),
    rackHeld: () => tooltipShown() || Boolean(menu.value?.isOpen()) || library.dragging(),
    rackMoved: () => menu.value?.close(),
  })
  setScene({
    ...scene,
    render: (view: object) => scene.render(view, sceneSettings()),
    refreshMenu: () => menu.value?.refresh(),
  })
})
</script>

<template>
  <svg
    id="scene"
    ref="svg"
    :class="{ 'hide-dimensions': !settings.values.showDimensions }"
    viewBox="0 0 850 710"
    role="img"
    aria-label="Filament path from MMU through Bowden to extruder"
    @mousedown="pressed"
    @mouseup="released"
    @keydown="followParameterLink"
  />
  <GateMenu ref="menu" :items="menuItems" :title="menuTitle" @run="engine().send($event)" />
</template>
