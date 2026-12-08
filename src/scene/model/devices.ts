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
  const { encoderAnchor, sensorPoint, isBufferSensor, encoderPoint, selectionLit } = c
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
      if (encoderAnchor) {
        const sensor = unitSensors.find(([name]) => name === encoderAnchor.name) as Sensor
        const anchor = sensorPoint(...sensor)
        const top = Math.min(pt.y, anchor.y),
          bottom = Math.max(pt.y, anchor.y)
        const unitIndex = s.units?.indexOf(s.unit) ?? 0
        if (Object.hasOwn(s.configuration?.parameters?.[unitIndex] || {}, 'gate_endstop_to_encoder'))
          offset = {
            d: `M${pt.x - 106} ${anchor.y} H${pt.x - 94} M${pt.x - 106} ${pt.y} H${pt.x - 94} ${dimensionArrow(pt.x - 100, top + 2, bottom - 2)}`,
            link: dimensionLink('encoder-offset', t('Scene.Dimensions.EncoderOffset')),
            x: pt.x - 108,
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
      encoder = {
        x: pt.x,
        y: pt.y,
        angle: gearAngle(device.rotation ?? device.encoder_pos ?? 0, 1, 11),
        label: finite(reading) ? t('Scene.EncoderReading', { mm: reading.toFixed(1) }) : t('Scene.Encoder'),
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
