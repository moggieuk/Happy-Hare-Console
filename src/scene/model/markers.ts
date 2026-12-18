/*
 * Happy Hare Console
 * Scene model: sensor markers
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The sensors as marked on the path, each with its name, its homing ring and its pulse
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { BUFFER_CENTER_X } from '../../core/scene-geometry.ts'
import { finite, short as sensorName } from '../../core/util.ts'
import { key, t } from '../../core/i18n.ts'
import type { MessageKey } from '../../core/i18n.ts'
import type { Frame, Memory } from './context.ts'
import { homingRing, sensorPulseRing } from './rings.ts'
import type { pathLayout } from './path.ts'
import type { pathSensors } from './sensors.ts'
import type { gateScales } from './scales.ts'
import type { selectedTip } from './tip.ts'

type Context = Frame &
  ReturnType<typeof pathLayout> &
  ReturnType<typeof pathSensors> &
  ReturnType<typeof gateScales> &
  ReturnType<typeof selectedTip>

// How near a toolhead blade is to a sensor before it is in the way of the sensor's name
const BLADE_CLEARANCE = 16

// The MMU's own sensors are labeled by what they are; any other keeps the name the printer gives it
const SENSOR_LABELS: Record<string, MessageKey> = {
  touch: key('Scene.Sensors.Touch'),
  entry: key('Scene.Sensors.Entry'),
  exit: key('Scene.Sensors.Exit'),
  'shared exit': key('Scene.Sensors.SharedExit'),
}
const labelText = (label: string) => (Object.hasOwn(SENSOR_LABELS, label) ? t(SENSOR_LABELS[label]) : label)

export function sensorMarkers(m: Memory, c: Context) {
  const { viewMode, sensorPulse, gate, virtual, selectionLit, isTouchSensor, sensorPoint, isBufferSensor } = c
  const merged = virtual as NonNullable<typeof virtual>
  const { s, tube, length, progress } = c
  const bladeYs = (s.cutters || [])
    .filter((cutter) => cutter.kind === 'toolhead')
    .map((cutter) => tube.getPointAtLength(progress(cutter.position) * length).y)
  const branchSensors: Record<string, { y: number; gates: Set<number> }> = {}
  const markers = []
  for (const [name, d] of c.displayedSensors) {
    if (isBufferSensor(name)) continue
    const suffix = sensorName(name).match(/^mmu_.*_(\d+)$/)
    if (suffix && Number(suffix[1]) !== gate && !virtual) continue
    if (d.position === null && !isTouchSensor(name)) continue
    const pt = sensorPoint(name, d, true)
    const short = name.split(':').at(-1) as string
    const sensorLabel = isTouchSensor(name)
      ? 'touch'
      : /^mmu_entry(?:_\d+)?$/.test(short)
        ? 'entry'
        : /^mmu_exit(?:_\d+)?$/.test(short)
          ? 'exit'
          : short === 'mmu_shared_exit'
            ? 'shared exit'
            : short
    // Leave a one-unit gap outside the tube and the five-unit sensor radius. MMU-side labels sit left of the
    // tube, toolhead-side labels right of it.
    const sensorX = pt.x - 16
    const mmuSide = isTouchSensor(name) || pt.x < BUFFER_CENTER_X
    // The blade is drawn where the extruder sensor's name is: the name moves to the far end of the line to its dimension
    const besideBlade =
      short === 'extruder' &&
      finite(s.layout?.extruder_gears) &&
      bladeYs.some((y) => Math.abs(y - pt.y) < BLADE_CLEARANCE)
    const branchGate =
      virtual && ['entry', 'exit'].includes(sensorLabel)
        ? virtual.branches.find((branch) => branch.gate === (suffix ? Number(suffix[1]) : gate))?.gate
        : undefined
    // The gates' own sensors share one label, left of the first gate
    const branchLabel = branchGate !== undefined
    if (branchLabel) (branchSensors[sensorLabel] ||= { y: pt.y, gates: new Set() }).gates.add(branchGate)
    markers.push({
      name,
      // A branch's sensors brighten with its gear as the selection arrives, rather than switching at once.
      lit: branchLabel ? selectionLit(branchGate) : null,
      disabled: d.state === null,
      label:
        !branchLabel || branchGate === merged.branches[0].gate
          ? {
              x: besideBlade ? pt.x - 76 : mmuSide ? pt.x - 29 : pt.x + 29,
              anchor: mmuSide || besideBlade ? 'end' : 'start',
              text: labelText(sensorLabel),
            }
          : null,
      x: sensorX,
      y: pt.y,
      fill: d.state === true ? '#399b64' : d.state === false ? '#fff' : '#9ba5ae',
      homing: homingRing(m, name),
      pulse: sensorPulseRing(m, sensorPulse, name),
    })
  }
  // A status subscription reports only the selected gate's sensors: the other gates' are there, their state unknown
  const unreported = []
  if (viewMode === 'live' && virtual)
    for (const [label, { y, gates }] of Object.entries(branchSensors)) {
      for (const branch of virtual.branches) {
        if (gates.has(branch.gate)) continue
        const x = sensorPoint(`mmu_${label}_${branch.gate}`, { position: 0 }, true).x
        unreported.push({
          gate: branch.gate,
          lit: selectionLit(branch.gate),
          label: branch === virtual.branches[0] ? labelText(label) : null,
          x,
          y,
        })
      }
    }
  return { sensorDrawing: { markers, unreported } }
}
