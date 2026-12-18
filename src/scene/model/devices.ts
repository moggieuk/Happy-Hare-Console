/*
 * Happy Hare Console
 * Scene model: devices
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The devices on the path: the TD-1 scanners, the encoder with its offset, and the sync-feedback buffer
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { bufferFade, gearAngle } from '../../core/scene-geometry.ts'
import { lastEncoderReading } from '../../core/parking.ts'
import { finite, round1, dimensionArrow } from '../../core/util.ts'
import { t } from '../../core/i18n.ts'
import type { BufferDevice, EncoderDevice } from '../../core/types.ts'
import { bufferDrawing } from '../buffer-view.ts'
import type { Frame, Memory } from './context.ts'
import { homingRing, sensorPulseRing } from './rings.ts'
import type { pathLayout } from './path.ts'
import type { pathSensors, Sensor } from './sensors.ts'
import type { rack } from './rack.ts'

type Context = Frame & ReturnType<typeof pathLayout> & ReturnType<typeof pathSensors> & ReturnType<typeof rack>

const sensorFill = (state: boolean | null | undefined) =>
  state === true ? '#399b64' : state === false ? '#fff' : '#9ba5ae'

export function devices(m: Memory, c: Context) {
  const { viewMode, live, playing, played, events, sensorPulse, e, s, dimensionLink, unitSensors } = c
  const { encoderAnchor, sensorPoint, isBufferSensor, encoderPoint, encoderPoints, selectionLit } = c
  const scanners = c.scanners.map(({ branch, ...place }) => ({
    ...place,
    lit: branch ? selectionLit(place.scanner.gate) : 1,
  }))
  let offset = null,
    encoder = null,
    buffer = null,
    bufferFirst = false
  for (const [name, d] of Object.entries(s.devices)) {
    if (name.includes(':') && name.split(':')[0] !== s.unit) continue
    if (name.endsWith(':encoder')) {
      const device = d as EncoderDevice
      const pt = encoderPoint()
      // Wheels on the gates' branches share one name and dimension, left of the first
      const left = encoderPoints[0]?.x ?? pt.x
      const angle = (wheel: EncoderDevice) => gearAngle(wheel.rotation ?? wheel.encoder_pos ?? 0, 1, 11)
      if (encoderAnchor) {
        const sensor = unitSensors.find(([name]) => name === encoderAnchor.name) as Sensor
        const anchor = sensorPoint(...sensor)
        const top = Math.min(pt.y, anchor.y),
          bottom = Math.max(pt.y, anchor.y)
        const unitIndex = s.units?.indexOf(s.unit) ?? 0
        if (Object.hasOwn(s.configuration?.parameters?.[unitIndex] || {}, 'gate_endstop_to_encoder'))
          offset = {
            d: `M${left - 106} ${anchor.y} H${left - 94} M${left - 106} ${pt.y} H${left - 94} ${dimensionArrow(left - 100, top + 2, bottom - 2)}`,
            link: dimensionLink('encoder-offset', t('Scene.Dimensions.EncoderOffset')),
            x: left - 108,
            y: (top + bottom) / 2 - 6.5,
            value: t('Scene.EncoderOffsetValue', {
              mm: `${encoderAnchor.offset > 0 ? '+' : ''}${round1(encoderAnchor.offset)}`,
            }),
          }
      }
      // Device positions are interpolated alongside each captured move.
      const reading = lastEncoderReading(
        events,
        live && playing ? events.find((event) => event.seq === played) : e,
        s.unit,
        viewMode === 'live' ? s : null,
      )
      const selected = encoderPoints.find((point) => point === pt)
      encoder = {
        labelX: left - 46,
        y: pt.y,
        reading: finite(reading) ? t('Scene.Length', { mm: reading.toFixed(1) }) : null,
        wheels: encoderPoints.length
          ? encoderPoints.map((point) => ({
              ...point,
              angle: angle(
                point === selected && point.gate === s.gate
                  ? device
                  : (Object.entries(s.devices).find(
                      ([wheel, at]) =>
                        wheel.startsWith(`${s.unit}:gate_encoder:`) &&
                        (at as EncoderDevice).gates?.includes(point.gate),
                    )?.[1] as EncoderDevice),
              ),
              // Dimmed like the other gates' sensors
              lit: 0.55 + 0.45 * selectionLit(point.gate),
            }))
          : [{ gate: null, x: pt.x, y: pt.y, angle: angle(device), lit: 1 }],
      }
    }
    if (name.endsWith(':buffer')) {
      const shown = bufferFade(s, c.bowdenReach),
        gapShade = Math.round(255 * (1 - shown))
      bufferFirst = !encoder
      buffer = {
        shown,
        // The gap the buffer cuts in the Bowden tube: black while shown, white once faded away
        gapFill: `rgb(${gapShade},${gapShade},${gapShade})`,
        ...bufferDrawing(
          s,
          d as BufferDevice,
          unitSensors.filter(([sensor]) => isBufferSensor(sensor)),
          sensorFill,
          {
            homingRing: (sensor) => homingRing(m, sensor),
            pulseRing: (sensor) => sensorPulseRing(m, sensorPulse, sensor),
          },
        ),
      }
    }
  }
  return { deviceDrawing: { scanners, scannerLabel: c.scannerLabel, offset, encoder, buffer, bufferFirst } }
}
