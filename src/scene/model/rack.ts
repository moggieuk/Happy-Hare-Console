/*
 * Happy Hare Console
 * Scene model: the rack
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The rack of units: enclosures, spools, gate pills, the unit footers and the scroll arrows
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { SCENE_WIDTH, rackGrid, bowdenAttachment, tweenTo } from '../../core/scene-geometry.ts'
import { spoolTooltip } from '../../core/trace-text.ts'
import { climateTooltip, footerFit, footerTooltip, CLIMATE } from '../../core/unit-info.ts'
import { clamp01, DEFAULT_COLOR, finite } from '../../core/util.ts'
import { t } from '../../core/i18n.ts'
import { gateToolLabel } from '../../core/ttg-map.ts'
import { unitLogo, ICONS } from '../../core/unit-icons.ts'
import { isBypass, BYPASS_UNIT } from '../../core/bypass.ts'
import type { LibraryEntry } from '../../core/spool-library.ts'
import { spoolWindingRadius, espoolerActive, translucent } from '../spool.ts'
import { readerStatus, pendingSpool, readerWidth, READER_PULSE_MS } from '../nfc-reader.ts'
import type { Nfc } from '../nfc-reader.ts'
import { gateShade, spoolFill, spoolGone } from './context.ts'
import type { Frame, Memory, View } from './context.ts'
import { spoolMotion } from './spools.ts'
import type { Espooler } from './spools.ts'
import type { pathLayout } from './path.ts'
import type { branchParks } from './parks.ts'
import type { selectedTip } from './tip.ts'

type Context = Frame & ReturnType<typeof pathLayout> & ReturnType<typeof branchParks> & ReturnType<typeof selectedTip>
type UnitInfo = NonNullable<View['unitInfo']>[number]
type Fit = ReturnType<typeof footerFit>

const rackScrollTime = 350,
  rackBleedPx = 12,
  // The scene is drawn no larger than it is in a panel this wide: a wider panel shows more of the rack instead
  maxScenePx = 1004,
  rowSpacing = 135

// One 24x24 glyph drawn `size` high with its top left at (x, y)
const glyph = (path: string, x: number, y: number, size: number) => ({
  path,
  transform: `translate(${x} ${y}) scale(${size / 24})`,
})
// The name's line: level with the middle of the logo where there are no readings under it
const footerNameRow = (info: UnitInfo, fit: Fit) =>
  (fit.text && (info.humidity || info.temperature)) || fit.heater ? 15 : 23

// The strip under a unit's gate pills: logo, display name, then temperature, humidity, the fan and the heater or
// drying state.
// `reader` is the room the shared NFC reader takes at the right, centered on the strip's height; `fit` is what a
// narrow strip keeps (`footerFit`)
function unitFooter(
  info: UnitInfo,
  left: number,
  right: number,
  top: number,
  dark: boolean,
  fit: Fit,
  named: boolean,
  reader = 0,
  details: string | null = null,
) {
  const showLogo = fit.logo
  const showName = named && fit.text
  const logo = unitLogo(info.vendor, dark),
    size = logo.square ? 30 : 38
  const logoLeft = left + 10,
    textLeft = logoLeft + (showLogo ? 38 + 10 : 2),
    row = top + (showName || reader ? 33 : 23),
    nameRow = top + footerNameRow(info, fit)
  const climate = (fit.text && (info.humidity || info.temperature)) || fit.fan || (fit.heater && info.heaterIcon)
  let x = textLeft
  const end = right - 10 - (reader ? reader + 8 : 0),
    icons = fit.icons
  const readings = []
  for (const [text, icon, color] of [
    [info.temperature, ICONS.thermometer, '#ff5722'],
    [info.humidity, ICONS.water, '#2196f3'],
  ] as [string | undefined, string, string][]) {
    if (!text || !fit.text) continue
    let mark = null
    if (icons) {
      mark = { ...glyph(icon, x - 2, row - 6.5, 13), color }
      x += CLIMATE.icon
    }
    readings.push({ icon: mark, x, text })
    x += text.length * CLIMATE.character + CLIMATE.gap
  }
  const heat = info.heater || ''
  // The heater sits at the right end and the fan to its left
  const heaterLeft = fit.heater ? end - heat.length * CLIMATE.character - (heat ? CLIMATE.heaterIcon : 16) : end
  return {
    name: info.name,
    left,
    right,
    top,
    row,
    // A strip that has given something up says it all on hover, anywhere along it
    details,
    logo: showLogo ? glyph(logo.path, logoLeft + (38 - size) / 2, top + 4 + (38 - size) / 2, size) : null,
    // A hairline between the logo and the text, fading out at both ends
    rule: showLogo && (showName || climate) ? logoLeft + 38 + 5 : null,
    title: showName
      ? { x: textLeft, y: nameRow, text: info.display_name, clip: reader ? right - 10 - reader - 8 - left : null }
      : null,
    tooltip: details ? null : climateTooltip(info),
    readings,
    heater: fit.heater
      ? {
          text: heat,
          end,
          icon: glyph(ICONS[info.heaterIcon as keyof typeof ICONS], heaterLeft, row - 8, 16),
        }
      : null,
    fan: fit.fan
      ? {
          running: info.fan === 'running',
          icon: glyph(ICONS.fan, heaterLeft - CLIMATE.fanIcon + (fit.heater ? 0 : 2), row - 7, 14),
        }
      : null,
  }
}

export function rack(m: Memory, c: Context) {
  const { s, view, spoolRequests, unitGates, displayGates, mmuOffset, virtual, selectionLit, feedFront, focus } = c
  const { settings, hooks } = m
  let bowdenReach = 1
  // The filament ends inside the unit fade first, before the Bowden itself.
  const endReach = () => clamp01((bowdenReach - 0.7) / 0.3)
  if (!s.tips.length) return { endReach, rackFade: null, bowdenReach, enclosurePaths: '', rackDrawing: null }
  const spoolViewAngle = (settings.spoolAngle * Math.PI) / 180
  const focusGate = s.gate >= 0 ? focus : displayGates[0]
  // Every unit sits side by side on one rack that slides to keep the selected spool under the Bowden exit.
  const layouts = (
    s.unit_layouts?.length ? s.unit_layouts : [{ name: s.unit, gates: unitGates, selector_type: s.selector_type }]
  ).map((layout) => (layout.name === (s.rack_unit ?? s.unit) ? { ...layout, gates: displayGates } : layout))
  // A change of gate takes the rack with it, whatever was open over it
  // One that starts with the rack scrolled by hand slides straight from where it is
  const sliding = s.gate_slide !== undefined
  if (!sliding) m.rackSlideStart = null
  else if (!m.rackSliding && m.rackTween?.value && !c.playing?.reverse && m.rackShift !== null) {
    m.rackSlideStart = m.rackShift
    m.rackSlideHidden = m.bowdenDetached
    m.rackTween = null
  }
  m.rackSliding = sliding
  if (s.gate !== m.rackGate || sliding) {
    m.rackGate = s.gate
    m.rackManualShift = 0
    hooks.rackMoved?.()
  }
  // The scene reaches the panel edges: it bleeds into the card padding, at the same scale. Past its largest size
  // the scale holds and the view opens out to each side by `extend`, so the scene grows no taller
  const sceneWidth = settings.width,
    scaledWidth = Math.min(sceneWidth, maxScenePx),
    perPixel = scaledWidth > 2 * rackBleedPx ? SCENE_WIDTH / (scaledWidth - 2 * rackBleedPx) : 0,
    extend = (Math.max(0, sceneWidth - maxScenePx) / 2) * perPixel,
    bleed = rackBleedPx * perPixel + extend
  const rackOptions = {
    focus: focusGate,
    spacing: settings.spoolSpacing,
    angle: spoolViewAngle,
    bleed,
    extend,
    fullOpacity: s.gate_full_opacity ?? 1,
    slide: sliding
      ? {
          from: s.gate_from as number,
          to: s.gate_to as number,
          t: s.gate_slide as number,
          start: m.rackSlideStart,
          hidden: m.rackSlideHidden,
          progress: s.gate_progress,
        }
      : null,
  }
  const targetGrid = rackGrid(layouts, { ...rackOptions, manual: m.rackManualShift })
  m.rackManualShift = targetGrid.manual
  // The arrows scroll with a short ease instead of jumping.
  m.rackTween = tweenTo(settings.reducedMotion ? null : m.rackTween, m.rackManualShift, hooks.now(), rackScrollTime)
  if (!m.rackTween.done) hooks.requestFrame()
  const grid =
    m.rackTween.value === m.rackManualShift
      ? targetGrid
      : rackGrid(layouts, { ...rackOptions, manual: m.rackTween.value })
  m.rackShift = grid.shift
  ;({ detached: m.bowdenDetached, reach: bowdenReach } = bowdenAttachment(
    m.bowdenDetached,
    grid.reach,
    grid.manual,
    rackOptions.spacing,
    s.gate_slide !== undefined,
  ))
  const visible = grid.lanes
    .filter((lane) => lane.x > -140 - extend && lane.x < SCENE_WIDTH + 140 + extend)
    .sort((a, b) => a.row - b.row || b.x - a.x)
  const lastRowY = Math.max(0, grid.rows - 1) * rowSpacing
  const enclosureBottom = 659 + lastRowY + mmuOffset
  m.viewBox = `${-bleed} 0 ${SCENE_WIDTH + 2 * bleed} ${enclosureBottom + 8}`
  const shells = grid.units.map((unit) => {
    const enclosureLeft = unit.left,
      enclosureRight = unit.right,
      unitLastRow = (unit.rows - 1) * rowSpacing
    const glassLeft = enclosureLeft + 6,
      glassRight = enclosureRight - 6
    return {
      unit,
      enclosureLeft,
      enclosureRight,
      glassLeft,
      glassRight,
      unitLastRow,
      coverPath: `M${glassLeft} ${585 + mmuOffset} V${510 + mmuOffset} Q${glassLeft} ${470 + mmuOffset} ${glassLeft + 40} ${470 + mmuOffset} H${glassRight - 40} Q${glassRight} ${470 + mmuOffset} ${glassRight} ${510 + mmuOffset} V${585 + mmuOffset} Z`,
      lowerHousingPath: unitLastRow
        ? `M${enclosureLeft} ${580 + mmuOffset} Q${enclosureLeft} ${575 + mmuOffset} ${enclosureLeft + 5} ${575 + mmuOffset} H${enclosureRight - 5} Q${enclosureRight} ${575 + mmuOffset} ${enclosureRight} ${580 + mmuOffset} V${585 + unitLastRow + mmuOffset} H${enclosureLeft} Z`
        : '',
    }
  })
  const coverPath = shells.map((shell) => shell.coverPath).join('')
  // A bypass of its own is a spool in the open: its unit has no glass over it
  const glazed = shells.filter((shell) => shell.unit.name !== BYPASS_UNIT),
    glassPath = glazed.map((shell) => shell.coverPath).join('')
  const lowerHousingPath = shells.map((shell) => shell.lowerHousingPath).join('')
  const enclosurePath = coverPath + lowerHousingPath
  const lanesOf = (unit: string, row: number) =>
    grid.lanes.filter((lane) => lane.unit === unit && lane.row === row).sort((a, b) => a.x - b.x)
  // The glow of a heated unit, or of each heated gate where the gates have heaters of their own
  let heating: { x: number; y: number; width: number }[] | null = null
  if (view.unitInfo?.some((info) => info.heating)) {
    heating = []
    for (const { unit, glassLeft, glassRight } of shells)
      for (let row = 0; row < unit.rows; row++) {
        const lanes = lanesOf(unit.name, row)
        const heat = view.unitInfo?.find((info) => info.name === unit.name)
        const heated = heat?.heatingGates
        const regions = heated
          ? lanes.map((lane, i) => ({
              heating: heated.includes(lane.index),
              left: i ? (lanes[i - 1].x + lane.x) / 2 : glassLeft,
              right: i < lanes.length - 1 ? (lane.x + lanes[i + 1].x) / 2 : glassRight,
            }))
          : [{ left: glassLeft, right: glassRight, heating: Boolean(heat?.heating) }]
        for (const region of regions.filter((r) => r.heating))
          heating.push({ x: region.left, y: 470 + mmuOffset + row * rowSpacing, width: region.right - region.left })
      }
  }
  const spoolDepth = 34 / 3,
    spoolScale = 3.3
  const spools = visible.map(({ index, x: laneX, row, lift }) => {
    const operation = (s.espoolers as Record<number, Espooler | undefined>)?.[index]
    const active = espoolerActive(operation)
    // Offset the winding slightly left of the filament lane.
    const x = laneX - (spoolDepth * Math.sin(spoolViewAngle) * spoolScale) / 2
    const y = 549.6 + row * rowSpacing - lift + mmuOffset
    const color = s.gate_colors[index] || DEFAULT_COLOR
    const percent = spoolFill(s, index)
    const branch = virtual?.branches.find((branch) => branch.gate === index)
    // The filament from the spool up to where it parks in its branch
    let feed = null
    if (branch && s.gate_status?.[index] !== 0 && !spoolGone(s, index)) {
      const top = 470 + mmuOffset,
        bottom = y - spoolWindingRadius(percent) * spoolScale,
        feedTop = Math.min(bottom, Math.max(top, feedFront(index)))
      const opacity =
        (0.2 + 0.3 * selectionLit(index)) * endReach() * (s.gate_eject?.gate === index ? 1 - s.gate_eject.fade : 1)
      feed = { x: branch.x, top, bottom, feedTop, opacity, color: gateShade(s, index) }
    }
    const spoolId = s.gate_map?.spool_id?.[index]
    const request = {
      idPrefix: `gate-${index}`,
      style: settings.spoolStyle,
      color: translucent(color, s.gate_color_alpha?.[index]),
      fillPercent: percent,
      showFillPercent: finite(s.spool_percentages?.[index]),
      // Filament at the gate of a spool whose weight says it is used up
      usedUp: percent === 0 && !spoolGone(s, index),
      windingOpacity: s.gate_eject?.gate === index ? 1 - s.gate_eject.fade : 1,
      shadowStyle: settings.spoolRealism ? 'blur' : 'crisp',
      windingLines: settings.spoolRealism,
      viewAngle: spoolViewAngle,
      ...spoolMotion(m, index, operation),
      glow: index === s.gate ? Math.max(0, 1 - Math.abs(index - focus)) : 0,
      // The tag's mark only where the gate has a reader of its own to read it
      tag: Boolean(view.unitInfo?.some((info) => info.nfcGates?.includes(index))),
    }
    spoolRequests.set(index, request)
    return {
      index,
      x,
      y,
      feed,
      shelfY: 575 + row * rowSpacing + mmuOffset,
      bypass: isBypass(s, index),
      spoolId: (spoolId ?? 0) > 0 ? spoolId : null,
      active,
      percent,
      tooltip: spoolTooltip(s, index),
      scale: spoolScale,
      request,
    }
  })
  const dividers = []
  for (const { unit } of shells)
    for (let row = 0; s.has_per_gate_heaters && unit.name === s.unit && row < unit.rows; row++) {
      const lanes = lanesOf(unit.name, row)
      const top = 470 + mmuOffset + row * rowSpacing,
        bottom = 575 + mmuOffset + row * rowSpacing
      for (let i = 1; i < lanes.length; i++) {
        const x = (lanes[i - 1].x + lanes[i].x) / 2
        const perspective = Math.max(0, Math.cos(spoolViewAngle) / Math.cos((74 * Math.PI) / 180))
        const shift = 10 * perspective,
          bend = 18 * perspective
        dividers.push({
          id: `spool-divider-blur-${row}-${i}`,
          x,
          top,
          bottom,
          shift,
          d:
            perspective < 0.001
              ? `M${x} ${top} V${bottom}`
              : `M${x} ${top} C${x + shift * 0.55} ${top + bend * 0.3} ${x + shift} ${top + bend * 0.5} ${x + shift} ${top + bend} V${bottom}`,
        })
      }
    }
  const highlights = glazed.map(
    ({ glassLeft, glassRight }) =>
      `M${glassLeft + 4} ${510 + mmuOffset} Q${glassLeft + 4} ${474 + mmuOffset} ${glassLeft + 40} ${474 + mmuOffset} H${glassRight - 40} Q${glassRight - 4} ${474 + mmuOffset} ${glassRight - 4} ${510 + mmuOffset}`,
  )
  const cabinets = shells.map(({ enclosureLeft, enclosureRight, unitLastRow }) => ({
    x: enclosureLeft,
    y: 575 + unitLastRow + mmuOffset,
    width: enclosureRight - enclosureLeft,
  }))
  const shelves = []
  for (const { unit, enclosureLeft, enclosureRight } of shells)
    for (let row = 0; row < unit.rows - 1; row++)
      shelves.push({ x: enclosureLeft, y: 575 + row * rowSpacing + mmuOffset, width: enclosureRight - enclosureLeft })
  const pills = visible.map(({ index, x: laneX, row }) => {
    const status = s.gate_status?.[index]
    const x = laneX + 4
    const toolLabel = settings.toolNumbers ? gateToolLabel(s.gate_map?.ttg_map, index) : ''
    // A smaller badge of the gate's own kind, without its border, overlapping the gate badge's top left corner
    const toolWidth = toolLabel.length * 4.8 + 8,
      toolRight = x - 8,
      toolTop = 582 + row * rowSpacing + mmuOffset
    // The bypass has a name where a gate has its number, and no tool of its own
    const bypass = isBypass(s, index)
    return {
      index,
      bypass,
      x,
      y: 587 + row * rowSpacing + mmuOffset,
      half: bypass ? 22 : 16,
      // The bypass is no gate with a state to show: its border is there, for the badge to be the size of the others
      border: bypass ? 'transparent' : status === 0 ? '#858b91' : (status as number) > 0 ? '#399b64' : '#d58a30',
      // A pill is selected only while its spool is fully raised.
      selected: index === s.gate && focus === index,
      tooltip: bypass
        ? spoolTooltip(s, index)
        : status === 0
          ? t('Scene.Gates.Empty', { gate: index })
          : (status as number) > 0
            ? t('Scene.Gates.Available', { gate: index })
            : t('Scene.Gates.Unknown', { gate: index }),
      tool: toolLabel && !bypass ? { x: toolRight - toolWidth, y: toolTop, width: toolWidth, label: toolLabel } : null,
    }
  })
  // A spool waiting with no tag shows on the selected unit, a bypass of its own included, and on the first where
  // none is, in place of its reader
  const nfc = s.nfc as Nfc
  const known = shells.filter(({ unit }) => view.unitInfo?.some((entry) => entry.name === unit.name))
  const selectedUnit = (
    [...known, ...shells.filter(({ unit }) => unit.name === BYPASS_UNIT)].find(
      ({ unit }) => unit.name === (s.rack_unit ?? s.unit),
    ) ?? known[0]
  )?.unit.name
  const footers = shells.map(({ unit, enclosureLeft, enclosureRight, unitLastRow }) => {
    const info = view.unitInfo?.find((entry) => entry.name === unit.name)
    const status =
      (unit.name === selectedUnit ? pendingSpool(nfc, view.clock?.now) : null) ??
      (info?.nfcReader ? readerStatus(nfc, info.index, info.name, view.clock?.now) : null)
    const footerTop = 611 + unitLastRow + mmuOffset
    // An off-path TD-1 scanner stands in, idle, where the unit has no reader
    const scanner = info?.nfcReader ? null : info?.td1Device
    const room = info?.nfcReader || scanner || status ? readerWidth(status, info?.nfcReader) : 0
    const asked = {
      logo: settings.unitLogos !== false,
      reader: room,
      active: Boolean(status),
      name: settings.unitNames !== false,
    }
    const fit = info ? footerFit(info, enclosureRight - enclosureLeft, asked) : null
    const reader = fit ? fit.reader : Boolean(status)
    // The rings turn only while the countdown runs
    const counting = Boolean(status) && status?.remaining !== null && view.clock?.running
    if (reader && counting) hooks.requestFrame()
    return {
      key: unit.name,
      strip:
        info && fit
          ? unitFooter(
              info,
              enclosureLeft,
              enclosureRight,
              footerTop,
              settings.dark,
              fit,
              settings.unitNames !== false,
              reader ? room : 0,
              footerTooltip(info, fit, asked),
            )
          : null,
      reader: reader
        ? {
            name: info?.nfcReader,
            scanner,
            unit: info?.index ?? unit.name,
            status,
            right: enclosureRight - 10,
            spool: status?.spoolId
              ? ((view.spools as LibraryEntry[] | null)?.find((entry) => entry.id === status.spoolId) ?? null)
              : null,
            y: footerTop + 23,
            phase:
              !status || status.uid === null
                ? null
                : counting && !settings.reducedMotion
                  ? (hooks.now() % READER_PULSE_MS) / READER_PULSE_MS
                  : 0.4,
          }
        : null,
    }
  })
  // Narrow vertical arrows at the panel edges scroll to units that are off screen; the rack fades out beneath them.
  const rackFade =
    grid.overflow.left || grid.overflow.right
      ? {
          left: grid.overflow.left,
          right: grid.overflow.right,
          bleed,
          top: 440 + mmuOffset,
          bottom: enclosureBottom,
        }
      : null
  const arrows = []
  for (const side of [-1, 1]) {
    if (!(side < 0 ? grid.overflow.left : grid.overflow.right)) continue
    // The same size whatever the row count, level with the middle of a single row unit.
    const height = 105,
      top = (470 + 659) / 2 + mmuOffset - height / 2,
      width = 16,
      left = side < 0 ? -bleed + 2 : SCENE_WIDTH + bleed - 2 - width,
      middle = top + height / 2
    arrows.push({
      side,
      label: side < 0 ? t('Scene.ScrollLeft') : t('Scene.ScrollRight'),
      x: left,
      y: top,
      width,
      height,
      d: `M${left + width / 2 - side * 4} ${middle - 30} L${left + width / 2 + side * 4} ${middle} L${left + width / 2 - side * 4} ${middle + 30}`,
    })
  }
  return {
    endReach,
    rackFade,
    bowdenReach,
    enclosurePaths: enclosurePath,
    rackDrawing: {
      enclosurePath,
      // The enclosure goes behind the short filament fade; the glass stays above it.
      enclosure: glassPath + lowerHousingPath,
      heating,
      spools,
      lowerHousingPath,
      glassPath,
      dividers,
      highlights,
      cabinets,
      shelves,
      pills,
      footers,
      arrows,
    },
  }
}
