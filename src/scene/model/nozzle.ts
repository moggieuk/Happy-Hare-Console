/*
 * Happy Hare Console
 * Scene model: the nozzle
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Filament inside the toolhead (retained pieces, residual, the tip and the nozzle fill), and the purged
 *       material below the nozzle
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { EXTRUDER_X as E, BOWDEN_EXIT_X as EXIT } from '../../core/scene-geometry.ts'
import { excessFilamentLabel, bowdenUnmeasured, retractionLabel } from '../../core/trace-text.ts'
import { fragmentTipShape } from '../../core/filament-motion.ts'
import { purgeOutletColor, purgeCoils, purgeStrandLength, meltColor } from '../../core/purge.ts'
import { finite, round1 } from '../../core/util.ts'
import { t } from '../../core/i18n.ts'
import { incomingShade, meltShade, spoolFill } from './context.ts'
import type { Frame } from './context.ts'
import type { pathLayout } from './path.ts'
import type { selectedTip } from './tip.ts'
import type { tips } from './tips.ts'

// Just above the heater block's top edge
const LABEL_STOP = 369

type Context = Frame & ReturnType<typeof pathLayout> & ReturnType<typeof selectedTip> & ReturnType<typeof tips>

export function nozzle(c: Context) {
  const { s, gate, tip, end, mmuColumn, dimensionLink, nozzleExit, shadowEndX, shadowEndY, nozzleFunnel } = c
  const { tube, length, progress, tipScale, coneOffset, shapedTipOpacity, shapedTip } = c
  const yAt = (position: number) => tube.getPointAtLength(progress(position) * length).y
  const unabsorbed = s.bowden_unabsorbed_mm || 0
  const excess =
    finite(unabsorbed) && unabsorbed !== 0
      ? {
          x: E + 16,
          y: bowdenUnmeasured(s) ? 14 : 30,
          lineX: EXIT - 20,
          text: excessFilamentLabel(unabsorbed),
        }
      : null
  const residual = s.filament?.residual_mm || 0
  const fragment = s.filament?.fragment_mm || 0
  const retainedColor = meltShade(s, meltColor(s))
  const residualTop = yAt(end - residual)
  const nozzleZero = yAt(end)
  // A retained piece: the cut fragment in the toolhead, its length beside it and its tip where it has one
  let retained = null
  if (s.retained_segment && !(s.retained_segment as { residual_only?: boolean }).residual_only) {
    const segment = s.retained_segment
    const top = yAt(segment.start)
    const cone = fragmentTipShape(segment, end - residual) === 'cone'
    const bottom = tube.getPointAtLength(
      Math.max(progress(segment.start) * length, progress(segment.end) * length - (cone ? tipScale : 0)),
    ).y
    const cutLength = Math.max(0, segment.end - segment.start)
    let label = null
    if (cutLength > 0.01) {
      const centerY = yAt((segment.start + segment.end) / 2)
      // The length follows the fragment down to the heater block, and from there points at it
      label = {
        y: Math.max(200, Math.min(LABEL_STOP, centerY)),
        pointer: centerY > LABEL_STOP ? centerY : null,
        text: t('Scene.CutFragment', { mm: round1(cutLength) }),
      }
    }
    const segmentColor = meltShade(s, segment.color as string)
    retained = {
      top,
      bottom,
      color: segmentColor,
      label,
      // The shrinking fragment's cone must never cover the incoming filament behind it.
      tip: cone
        ? {
            clipHeight: Math.max(0, nozzleExit - top),
            shape: shapedTip(segment.end, segmentColor, 'fragment-tip', segment.hair_length ?? 15),
          }
        : null,
    }
  } else if (fragment > 0 && !Object.hasOwn(s, 'retained_segment')) {
    retained = {
      top: yAt(end - residual - fragment),
      bottom: residualTop,
      color: retainedColor,
      label: null,
      tip: null,
    }
  }
  // A cosmetic seam keeps touching cut pieces distinct until the joint reaches the nozzle.
  const cutJoint = s.retained_segment as ({ residual_only?: boolean } & NonNullable<typeof s.retained_segment>) | null
  const joint =
    cutJoint && !cutJoint.residual_only && cutJoint.start < end - 0.01 && tip >= cutJoint.start - 0.01
      ? { y: yAt(cutJoint.start), opacity: Math.max(0, Math.min(1, (end - cutJoint.start) / 5)) }
      : null
  const arrived = tip >= end - 0.01
  const flooding = s.nozzle_fill_fraction != null && s.nozzle_fill_fraction < 1 && arrived
  // Once the incoming end reaches zero, do not leave an old-color rim around its cone.
  const funnelColor = arrived
    ? incomingShade(s)
    : meltShade(s, s.nozzle_outlet_color || purgeOutletColor(s, s.extruded_mm || 0))
  const plan = s.purge_transition
  // The tip is seen in the melt until all of the old melt has been pushed out: it has then become the melt, which is
  // drawn as the fade to what the outlet still holds
  const meltingTip = tip >= end - 0.001 && plan && s.extruded_mm < plan.start_mm + plan.retained_mm - 1e-6
  const fillHeight = (nozzleExit - nozzleZero) * (s.nozzle_fill_fraction ?? 1)
  const attached =
    spoolFill(s, gate) > 0 && (s.tip_shapes?.[gate] === 'cone' || meltingTip || (s.cone_edge_opacity as number) > 0)
      ? shapedTip(tip, incomingShade(s), 'attached-tip')
      : null
  // Where the incoming filament's body has got to in the melt, and a square-ended fragment in it: the melt is drawn
  // only below them, as a translucent colour over it would be seen twice
  const front =
    residual > 0 && tip > end - residual
      ? tube.getPointAtLength(
          Math.max(progress(end - residual) * length, progress(tip) * length - coneOffset + c.bodyLead),
        ).y
      : residualTop
  const covered = Math.max(front, retained && !retained.tip ? retained.bottom : residualTop)
  return {
    nozzleDrawing: {
      excess,
      // The melt goes down first: a cut fragment passing through it keeps its own color
      residual:
        residual > 0
          ? {
              top: Math.min(nozzleZero, covered),
              color: retainedColor,
              link: dimensionLink('residual', t('Scene.Dimensions.Residual')),
              mm: residual,
            }
          : null,
      retraction: retractionLabel(s),
      nozzleZero,
      retained,
      joint,
      // Below the nozzle only the MMU column may show filament, so a tip never draws across the toolhead.
      // A tip in the nozzle stays there as the fade comes down over it: taking it away first would show what it had covered
      clip: { column: mmuColumn.right, funnel: nozzleFunnel },
      funnel:
        residual > 0 || tip >= end - 0.01
          ? flooding
            ? s.nozzle_fill_from
              ? `#${meltShade(s, s.nozzle_fill_from)}`
              : 'var(--scene-tube, #edf4f8)'
            : `#${funnelColor}`
          : null,
      // The fade comes down behind a tip that is in the nozzle, not over it
      fill:
        tip >= end - 0.01 || finite(s.purge_transition?.nozzle_arrival_mm)
          ? {
              bottom: nozzleZero + Math.max(0.001, fillHeight),
              height: fillHeight,
              from: incomingShade(s),
              to: meltShade(s, s.nozzle_outlet_color || purgeOutletColor(s, s.extruded_mm || 0)),
            }
          : null,
      tipOpacity: shapedTipOpacity,
      attached,
      // Keep the dissolving tip edge above the flood, clipped to the complete nozzle bore.
      edge: attached?.edge ?? null,
      shadows: `M${E - 5.5} 435 Q${E - 3.5} 435 ${E - 3.5} 437 V449 L${E - shadowEndX} ${shadowEndY} V${nozzleExit} M${E + 5.5} 435 Q${E + 3.5} 435 ${E + 3.5} 437 V449 L${E + shadowEndX} ${shadowEndY} V${nozzleExit}`,
    },
  }
}

export function purge(c: Context) {
  const { s, nozzleDiameter, nozzleWidth, nozzleExit } = c
  const { amount: coilAmount, layers, pitch, coils, drop } = purgeCoils(s, nozzleDiameter)
  if (!(coilAmount > 0)) return { purgeDrawing: null }
  const strandWidth = nozzleWidth * 1.5 // Visual emphasis only; volume uses the selected diameter.
  const landing = 498 - Math.max(0, layers - 1) * pitch
  const strandTip = nozzleExit + (landing - nozzleExit) * Math.min(1, coilAmount / 1.2)
  const stem = Math.min(strandTip, 463)
  return {
    purgeDrawing: {
      strandWidth,
      nozzleWidth,
      coils: coils.map((coil) => ({
        path: coil.path,
        color: meltShade(s, coil.color),
        reveal: `${coil.fraction * 100} 100`,
      })),
      stream:
        `M${E} ${nozzleExit} V${stem}` +
        (strandTip > stem
          ? ` C${E + 3} ${stem + (strandTip - stem) / 3} ${E - 4} ${stem + ((strandTip - stem) * 2) / 3} ${E} ${strandTip}`
          : ''),
      streamColor: meltShade(s, purgeOutletColor(s, s.extruded_mm)),
      drop: drop * 75,
      length: t('Scene.Strand', {
        mm: purgeStrandLength((s.extruded_mm || 0) - (s.purge_base_mm || 0), nozzleDiameter).toFixed(1),
      }),
    },
  }
}
