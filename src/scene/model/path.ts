/*
 * Happy Hare Console
 * Scene model: the path
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The filament path's layout, the links to the editor, and what the fixed toolhead and Bowden are drawn from
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { nozzleSize } from '../../core/purge.ts'
import { branchFade, gateSelectionLit, sceneLayout } from '../../core/scene-geometry.ts'
import { dimensionParameter, sceneLinksActive, type Dimension } from '../../core/parking.ts'
import { bowdenLengthLabel, bowdenLengthValue, bowdenProgressLabel, bowdenUnmeasured } from '../../core/trace-text.ts'
import { BYPASS_UNIT } from '../../core/bypass.ts'
import { finite } from '../../core/util.ts'
import { t } from '../../core/i18n.ts'
import { incomingShade } from './context.ts'
import type { Frame, Link, Memory } from './context.ts'
import type { SpoolOptions } from '../spool.ts'

// A toolhead's name beside the hot end: one too long for the room there is split at the space nearest its middle
const NAME_LINE = 24
export function nameLines(name: string | undefined) {
  if (!name) return []
  if (name.length <= NAME_LINE) return [name]
  const spaces = [...name.matchAll(/ /g)].map((space) => space.index)
  if (!spaces.length) return [name]
  const split = spaces.reduce((best, at) =>
    Math.abs(at - name.length / 2) < Math.abs(best - name.length / 2) ? at : best,
  )
  return [name.slice(0, split), name.slice(split + 1)]
}

export function pathLayout(m: Memory, f: Frame) {
  const { offline, s, view } = f
  const spoolRequests = new Map<number, SpoolOptions>()
  m.renderedSpoolState = s
  const nozzleDiameter = nozzleSize(view.nozzleDiameter)
  const layout = sceneLayout(s, { ...m.settings, nozzleDiameter })
  const { bodyTop, bowdenPath, mmuOffset, nozzleBody, nozzleEntrance, nozzleFunnel, path, virtual } = layout
  const linked = sceneLinksActive({ offline, connected: view.connected, running: Boolean(view.running) })
  const dimensionLink = (dimension: Dimension, label: string): Link => {
    const id = dimensionParameter(s, dimension)
    return id && linked
      ? {
          class: 'editable-dimension',
          role: 'button',
          tabindex: 0,
          'data-parameter': id,
          'data-unit': s.units?.indexOf(s.unit) ?? 0,
          'aria-label': t('Scene.EditDimension', { name: label }),
        }
      : {}
  }
  // Opens a macro's variables in the editor, as the macro names beside the scene do
  const macroLink = (macro: unknown, label: string): Link =>
    macro && linked
      ? {
          class: 'scene-link',
          role: 'button',
          tabindex: 0,
          'data-parameter': 'macro',
          'data-macro': String(macro),
          'aria-label': t('Panels.Scene.BrowseVariables', { macro: label }),
        }
      : {}
  // A bypass of its own has no cover for the Bowden to end at: the tube fades out above the spool
  const open = s.rack_unit === BYPASS_UNIT
  const branchOpacity = virtual ? branchFade(s) : 1
  // Only the gate being left and the gate being reached change brightness; gates passed over stay dim.
  const selectionLit = (branchGate: number) => gateSelectionLit(s, branchGate)
  const extruderTarget = s.extruder_target_temperature ?? view.extruderTarget
  const pathDrawing = {
    // The other gates' branches dim below where they join: null on a selector with one lane
    branchMask: virtual ? { joined: virtual.joined, shade: Math.round(branchOpacity * 255) } : null,
    bodyTop,
    nozzleBody,
    nozzleFunnel,
    nozzleEntrance,
    path,
    bowdenPath,
    openEnd: open ? { top: 420 + mmuOffset, bottom: 470 + mmuOffset } : null,
    buffered: Boolean(s.devices[`${s.unit}:buffer`]),
    filamentColor: incomingShade(s),
    bowdenLink: dimensionLink('bowden', t('Scene.Dimensions.Bowden')),
    // An uncalibrated Bowden's label takes two lines
    bowdenLabel: bowdenUnmeasured(s) ? [t('Scene.Dimensions.Bowden'), bowdenLengthValue(s)] : [bowdenLengthLabel(s)],
    bowdenProgress: bowdenProgressLabel(s),
    extruderTarget: finite(extruderTarget) ? extruderTarget : null,
    toolheadName: nameLines(s.toolhead_name),
  }
  return {
    ...layout,
    spoolRequests,
    dimensionLink,
    macroLink,
    nozzleDiameter,
    branchOpacity,
    selectionLit,
    pathDrawing,
  }
}
