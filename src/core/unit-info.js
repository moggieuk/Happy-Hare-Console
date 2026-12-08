/*
 * Happy Hare Console
 * Unit information
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: What is shown under each MMU unit: its name, vendor, climate readings and drying state
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// Read from live printer objects, following Mainsail Happy Hare Edition's unit footer.
import { finite } from './util.ts'

// Klipper sections that report humidity and temperature, tried when a sensor is named without its type
const SENSOR_TYPES = ['aht10', 'aht1x', 'aht2x', 'aht3x', 'bme280', 'htu21d', 'sgp40', 'sht3x', 'temperature_combined']
const DRYING_TEXT = { queued: 'Drying queued', complete: 'Drying complete', cancelled: 'Drying cancelled' }

const stripQuotes = (name) => (typeof name === 'string' ? name.replace(/^"(.*)"$/, '$1') : name)
const reading = (value, suffix) => (finite(value) ? `${value.toFixed(0)}${suffix}` : undefined)

// Happy Hare names the sensor as a [temperature_sensor], which reports no humidity: the chip's own object of the
// same name does
function sensorObject(objects, name) {
  if (!name) return undefined
  const bare = name.split(' ').pop()
  const typed = SENSOR_TYPES.map((type) => objects[`${type} ${bare}`]).filter(Boolean)
  return typed.find((sensor) => finite(sensor.humidity)) ?? objects[name] ?? typed[0]
}

// The footer's climate row: how wide a character of a reading is drawn, the gap after a reading, and the room an
// icon beside a reading and the heater's icon take; `name` is a character of the unit's name
export const CLIMATE = { character: 5.7, gap: 6, icon: 11, heaterIcon: 18, name: 6.2 }
// What a footer `width` wide keeps beside its name (`name`, where shown) and readings. Until both fit it gives up,
// in order, whichever of these makes room: the readings' icons, an idle NFC reader (`reader` is the room it takes;
// an `active` one stays), the logo, the heater, and last, for an active reader only, the readings and the name (`text`)
export function footerFit(info, width, { logo = true, reader = 0, active = false, name = true } = {}) {
  const keep = { icons: true, reader: reader > 0, logo, heater: Boolean(info.heaterIcon), text: true }
  const readings = [info.temperature, info.humidity].filter(Boolean)
  // How far the wider of the two rows overruns; a row with nothing in it has nothing to make room for
  const over = () => {
    const room = width - 20 - (keep.logo ? 48 : 2) - (keep.reader ? reader + 8 : 0)
    const climate =
      (keep.text ? readings : []).reduce(
        (sum, text) => sum + text.length * CLIMATE.character + CLIMATE.gap + (keep.icons ? CLIMATE.icon : 0),
        0,
      ) + (keep.heater ? (info.heater || '').length * CLIMATE.character + CLIMATE.heaterIcon : 0)
    const title = name && keep.text ? (info.display_name || '').length * CLIMATE.name : 0
    return Math.max(0, ...[climate, title].filter(Boolean).map((need) => need - room))
  }
  for (const part of ['icons', ...(active ? [] : ['reader']), 'logo', 'heater', ...(active ? ['text'] : [])]) {
    const before = over()
    if (!before) break
    if (!keep[part]) continue
    keep[part] = false
    if (over() >= before) keep[part] = true
  }
  return keep
}
// Everything a footer would show, for one that has given something up (`fit`, of what was `asked` of footerFit); null
// for one showing it all
export function footerTooltip(info, fit, { logo = true, reader = 0 } = {}) {
  if (fit.text && fit.heater === Boolean(info.heaterIcon) && fit.logo === logo && fit.reader === reader > 0) return null
  const lines = [info.display_name]
  if (info.vendor && info.vendor !== 'Unknown') lines.push(`Vendor: ${info.vendor}`)
  if (info.temperature) lines.push(`Temperature: ${info.temperature}`)
  if (info.humidity) lines.push(`Humidity: ${info.humidity}`)
  if (info.heaterIcon) lines.push(`${info.heaterIcon === 'drying' ? 'Drying' : 'Heater'}: ${info.heater || 'on'}`)
  if (info.nfcReader) lines.push(`Shared NFC reader: ${info.nfcReader}`)
  if (info.td1Device) lines.push(`Off-path TD-1 scanner: ${info.td1Device}`)
  if (info.tooltip) lines.push(info.tooltip)
  return lines.join('\n')
}

// The printer objects the footers read, as a subscription: {object name: fields}
export function unitObjectFields(machine, available) {
  const wanted = { mmu_machine: null }
  const names = (value) =>
    []
      .concat(value || [])
      .map(stripQuotes)
      .filter(Boolean)
  for (let i = 0; i < (machine?.num_units ?? 1); i++) {
    const unit = machine?.[`unit_${i}`]
    if (!unit) continue
    for (const name of [...names(unit.filament_heater), ...names(unit.filament_heaters)])
      if (available.includes(name)) wanted[name] = ['target']
    for (const name of [...names(unit.environment_sensor), ...names(unit.environment_sensors)]) {
      const bare = name.split(' ').pop()
      for (const candidate of [name, ...SENSOR_TYPES.map((type) => `${type} ${bare}`)])
        if (available.includes(candidate)) wanted[candidate] = ['temperature', 'humidity']
    }
  }
  return wanted
}

export function unitInfo(objects, selectedGate) {
  const machine = objects?.mmu_machine
  if (!machine) return null
  const dryingStates = objects.mmu?.drying_state || []
  const units = Array.from({ length: machine.num_units ?? 1 }, (_, i) => machine[`unit_${i}`]).filter(Boolean)
  return units.map((unit, index) => {
    const start = unit.first_gate,
      count = unit.num_gates
    const gates = Array.from({ length: count }, (_, i) => start + i)
    // With one heater or sensor per gate, the unit's row shows the selected gate's
    const selected = (perGate, single) =>
      perGate
        ? selectedGate >= start && selectedGate < start + count
          ? stripQuotes(perGate[selectedGate - start])
          : undefined
        : stripQuotes(single)
    const heater = objects[selected(unit.filament_heaters, unit.filament_heater)]
    const sensor = sensorObject(objects, selected(unit.environment_sensors, unit.environment_sensor))
    const perGateHeaters = Boolean(unit.filament_heaters),
      perGateSensors = Boolean(unit.environment_sensors)
    const several = (text, perGate) => (text && perGate ? `${text} ...` : text)
    const states = dryingStates.slice(start, start + count)
    const drying = states.some((state) => state === 'active' || state === 'queued')
    const heaterTarget = heater
      ? heater.target > 0
        ? several(reading(heater.target, '°C'), perGateHeaters)
        : undefined
      : perGateHeaters
        ? '...'
        : undefined
    const heatingGates = perGateHeaters
      ? gates.filter((_, i) => objects[stripQuotes(unit.filament_heaters[i])]?.target > 0)
      : null
    const heating = heatingGates ? heatingGates.length > 0 : Boolean(heaterTarget)
    let tooltip = null
    if (perGateHeaters || perGateSensors) {
      tooltip =
        gates
          .map((gate, i) => {
            const parts = []
            const gateSensor = sensorObject(objects, stripQuotes(unit.environment_sensors?.[i]))
            const climate = [reading(gateSensor?.temperature, '°C'), reading(gateSensor?.humidity, '%')]
              .filter(Boolean)
              .join('/')
            if (climate) parts.push(climate)
            const gateHeater = objects[stripQuotes(unit.filament_heaters?.[i])]
            if (gateHeater) {
              const target = gateHeater.target > 0 ? reading(gateHeater.target, '°C') : undefined
              const heat =
                drying && states[i] === 'active'
                  ? target
                    ? `Drying: ${target}`
                    : 'Drying'
                  : drying && DRYING_TEXT[states[i]]
                    ? DRYING_TEXT[states[i]]
                    : target
                      ? `Heater: ${target}`
                      : null
              if (heat) parts.push(heat)
            }
            return parts.length ? `Gate ${gate}: ${parts.join(', ')}` : null
          })
          .filter(Boolean)
          .join('\n') || null
    }
    return {
      name: unit.name,
      display_name: unit.display_name || unit.name,
      vendor: unit.vendor || 'Unknown',
      gates,
      // The temperature is shown first: the mark that there are more gates follows the last reading shown
      humidity: perGateSensors && !sensor ? '...' : several(reading(sensor?.humidity, '%'), perGateSensors),
      temperature:
        perGateSensors && !sensor
          ? '...'
          : several(reading(sensor?.temperature, '°C'), perGateSensors && !finite(sensor?.humidity)),
      heater: heaterTarget,
      heating,
      heatingGates,
      heaterIcon: drying ? 'drying' : heating ? 'heater' : null,
      tooltip,
      index,
      nfcReader: stripQuotes(unit.nfc_reader) || null,
      // The gates with a reader of their own
      nfcGates: gates.filter((_, i) => stripQuotes(unit.nfc_readers?.[i])),
      td1Device: stripQuotes(unit.td1_device) || null,
    }
  })
}

// A recording carries no vendor or display name, nor whether a unit makes a bowden move, so a saved file is given
// the units the Console knew
export function savedUnits(machine) {
  if (!machine) return null
  const saved = { num_units: machine.num_units ?? 1 }
  for (let i = 0; i < saved.num_units; i++) {
    const unit = machine[`unit_${i}`]
    if (unit)
      saved[`unit_${i}`] = {
        name: unit.name,
        display_name: unit.display_name,
        vendor: unit.vendor,
        first_gate: unit.first_gate,
        num_gates: unit.num_gates,
        ...(unit.nfc_reader ? { nfc_reader: unit.nfc_reader } : {}),
        ...(unit.nfc_readers?.some(Boolean) ? { nfc_readers: unit.nfc_readers } : {}),
        ...(unit.td1_device ? { td1_device: unit.td1_device } : {}),
        ...(typeof unit.require_bowden_move === 'boolean' ? { require_bowden_move: unit.require_bowden_move } : {}),
      }
  }
  return saved
}

// Unit footers for a loaded recording: the saved units, else the recording's own unit names under the default logo
export function recordedUnitInfo(session, selectedGate) {
  let machine = session?.console_units
  const recorded = session?.state?.printer?.mmu_machine?.units || {}
  if (!machine) {
    const units = Object.entries(recorded)
    if (!units.length) return null
    machine = { num_units: units.length }
    units.forEach(([name, unit], i) => {
      machine[`unit_${i}`] = { name, first_gate: unit.gates?.[0] ?? 0, num_gates: unit.gates?.length ?? 0 }
    })
  }
  // The recording says which units have a shared NFC reader or an off-path TD-1, whatever the Console knew
  return unitInfo({ mmu_machine: machine }, selectedGate)?.map((info) => ({
    ...info,
    nfcReader: recorded[info.name]?.nfc_reader || info.nfcReader,
    td1Device: recorded[info.name]?.td1_device || info.td1Device,
  }))
}

export function extruderTarget(objects, name) {
  const target = objects?.[name]?.target
  return Number.isFinite(target) ? target : null
}
