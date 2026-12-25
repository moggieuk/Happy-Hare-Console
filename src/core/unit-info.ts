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
import { key, t } from './i18n.ts'
import type { MessageKey } from './i18n.ts'

// Klipper sections that report humidity and temperature, tried when a sensor is named without its type
const SENSOR_TYPES = ['aht10', 'aht1x', 'aht2x', 'aht3x', 'bme280', 'htu21d', 'sgp40', 'sht3x', 'temperature_combined']
const DRYING_TEXT: Record<string, MessageKey> = {
  queued: key('Scene.Footer.DryingQueued'),
  complete: key('Scene.Footer.DryingComplete'),
  cancelled: key('Scene.Footer.DryingCancelled'),
}
// Happy Hare's fan modes, by number
const FAN_MODES: MessageKey[] = [key('Scene.Footer.FanOff'), key('Scene.Footer.FanOn'), key('Scene.Footer.FanAuto')]

// One unit of `printer.mmu_machine`, as the footers read it
interface UnitObject {
  name: string
  display_name?: string
  vendor?: string
  first_gate: number
  num_gates: number
  filament_heater?: string
  filament_heaters?: string[]
  environment_sensor?: string
  environment_sensors?: string[]
  fan?: string
  fans?: string[]
  nfc_reader?: string
  nfc_readers?: (string | null | undefined)[]
  td1_device?: string
  require_bowden_move?: boolean
}
type UnitMachine = { num_units?: number } & { [unit: `unit_${number}`]: UnitObject | undefined }
// The fans Happy Hare manages for one unit: a mode for the unit's fan, or for each gate's from `first_gate` on
interface FanStatus {
  unit: string
  first_gate: number
  per_gate: boolean
  modes: (number | null)[]
}
type Objects = Record<string, unknown> & {
  mmu_machine?: UnitMachine
  mmu?: { drying_state?: string[]; drying?: (DryingCycle | null)[]; fans?: FanStatus[] }
}
// A unit's drying cycle, as asked for: `time` is in minutes
interface DryingCycle {
  temp?: number | null
  time?: number | null
  humidity_target?: number | null
}
// A heater, a sensor or a fan's own object
interface Climate {
  target?: number
  temperature?: number
  humidity?: number
  speed?: number
}

const stripQuotes = (name: string | null | undefined) => name?.replace(/^"(.*)"$/, '$1')
const reading = (value: unknown, suffix: string) => (finite(value) ? `${value.toFixed(0)}${suffix}` : undefined)
// Minutes as hours and minutes: "4h", "1h 30m", "45m"
function durationText(minutes: number | null | undefined) {
  if (!finite(minutes) || minutes <= 0) return undefined
  const whole = Math.round(minutes),
    hours = Math.floor(whole / 60),
    rest = whole % 60
  return [hours ? `${hours}h` : '', rest || !hours ? `${rest}m` : ''].filter(Boolean).join(' ')
}
const objectOf = (objects: Objects, name: string | undefined) =>
  name === undefined ? undefined : (objects[name] as Climate | undefined)

// Happy Hare names the sensor as a [temperature_sensor], which reports no humidity: the chip's own object of the
// same name does
function sensorObject(objects: Objects, name: string | undefined) {
  if (!name) return undefined
  const bare = name.split(' ').pop()
  const typed = SENSOR_TYPES.flatMap((type) => objectOf(objects, `${type} ${bare}`) ?? [])
  return typed.find((sensor) => finite(sensor.humidity)) ?? objectOf(objects, name) ?? typed[0]
}

// The fans Happy Hare manages on a unit, each with whether it is turning and its line of the tooltip; none where
// the unit has no managed fan
function unitFans(objects: Objects, unit: UnitObject) {
  const status = objects.mmu?.fans?.find((entry) => entry.unit === unit.name)
  if (!status) return []
  const names = unit.fans ?? [unit.fan]
  return status.modes.flatMap((number, i) => {
    const mode = number === null ? undefined : FAN_MODES[number]
    if (!mode) return []
    const running = (objectOf(objects, stripQuotes(names[i]))?.speed ?? 0) > 0
    const said = { mode: t(mode), state: running ? t('Scene.Footer.FanRunning') : t('Scene.Footer.FanStopped') }
    return {
      running,
      text: status.per_gate
        ? t('Scene.Footer.GateFan', { gate: status.first_gate + i, ...said })
        : t('Scene.Footer.Fan', said),
    }
  })
}

// The footer's climate row: how wide a character of a reading is drawn, the gap after a reading, and the room an
// icon beside a reading, the heater's icon and the fan's take; `name` is a character of the unit's name
export const CLIMATE = { character: 5.7, gap: 6, icon: 11, heaterIcon: 18, fanIcon: 16, name: 6.2 }
// What a footer `width` wide keeps beside its name (`name`, where shown) and readings. Until both fit it gives up,
// in order, whichever of these makes room: the readings' icons, an idle NFC reader (`reader` is the room it takes;
// an `active` one stays), the logo, the fan, the heater, and last, for an active reader only, the readings and the name (`text`)
type UnitInfo = NonNullable<ReturnType<typeof unitInfo>>[number]
export function footerFit(
  info: Partial<Pick<UnitInfo, 'temperature' | 'humidity' | 'heater' | 'heaterIcon' | 'fan' | 'display_name'>>,
  width: number,
  { logo = true, reader = 0, active = false, name = true } = {},
) {
  const keep = {
    icons: true,
    reader: reader > 0,
    logo,
    fan: Boolean(info.fan),
    heater: Boolean(info.heaterIcon),
    text: true,
  }
  const readings = [info.temperature, info.humidity].flatMap((text) => text || [])
  // How far the wider of the two rows overruns; a row with nothing in it has nothing to make room for
  const over = () => {
    const room = width - 20 - (keep.logo ? 48 : 2) - (keep.reader ? reader + 8 : 0)
    const climate =
      (keep.text ? readings : []).reduce(
        (sum, text) => sum + text.length * CLIMATE.character + CLIMATE.gap + (keep.icons ? CLIMATE.icon : 0),
        0,
      ) +
      (keep.fan ? CLIMATE.fanIcon : 0) +
      (keep.heater ? (info.heater || '').length * CLIMATE.character + CLIMATE.heaterIcon : 0)
    const title = name && keep.text ? (info.display_name || '').length * CLIMATE.name : 0
    return Math.max(0, ...[climate, title].filter(Boolean).map((need) => need - room))
  }
  const parts: (keyof typeof keep)[] = active
    ? ['icons', 'logo', 'fan', 'heater', 'text']
    : ['icons', 'reader', 'logo', 'fan', 'heater']
  for (const part of parts) {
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
export function footerTooltip(info: UnitInfo, fit: ReturnType<typeof footerFit>, { logo = true, reader = 0 } = {}) {
  if (
    fit.text &&
    fit.fan === Boolean(info.fan) &&
    fit.heater === Boolean(info.heaterIcon) &&
    fit.logo === logo &&
    fit.reader === reader > 0
  )
    return null
  const lines = [info.display_name]
  if (info.vendor && info.vendor !== 'Unknown') lines.push(t('Scene.Footer.Vendor', { vendor: info.vendor }))
  const climate = climateTooltip(info)
  if (climate) lines.push(climate)
  if (info.nfcReader) lines.push(t('Scene.Footer.NfcReader', { name: info.nfcReader }))
  if (info.td1Device) lines.push(t('Scene.Footer.Td1Scanner', { name: info.td1Device }))
  return lines.join('\n')
}
// What hovering a footer's climate row says: the unit's readings, its heater or drying cycle, its fans, then each
// gate's own; null for a unit with none of them
export function climateTooltip(
  info: Partial<
    Pick<UnitInfo, 'temperature' | 'humidity' | 'heater' | 'heaterIcon' | 'dryingTooltip' | 'fanTooltip' | 'tooltip'>
  >,
) {
  const lines = []
  if (info.temperature) lines.push(t('Scene.Footer.Temperature', { reading: info.temperature }))
  if (info.humidity) lines.push(t('Scene.Footer.Humidity', { reading: info.humidity }))
  if (info.heaterIcon)
    lines.push(
      info.heaterIcon === 'drying'
        ? t('Scene.Footer.Drying', { target: info.heater || t('Scene.Footer.On') })
        : t('Scene.Footer.Heater', { target: info.heater || t('Scene.Footer.On') }),
    )
  for (const more of [info.dryingTooltip, info.fanTooltip, info.tooltip]) if (more) lines.push(more)
  return lines.join('\n') || null
}

// The printer objects the footers read, as a subscription: {object name: fields}
export function unitObjectFields(machine: UnitMachine | null | undefined, available: string[]) {
  const wanted: Record<string, string[] | null> = { mmu_machine: null }
  const names = (value?: string | string[]) => [value || []].flat().flatMap((name) => stripQuotes(name) || [])
  for (let i = 0; i < (machine?.num_units ?? 1); i++) {
    const unit = machine?.[`unit_${i}`]
    if (!unit) continue
    for (const name of [...names(unit.filament_heater), ...names(unit.filament_heaters)])
      if (available.includes(name)) wanted[name] = ['target']
    for (const name of [...names(unit.fan), ...names(unit.fans)]) if (available.includes(name)) wanted[name] = ['speed']
    for (const name of [...names(unit.environment_sensor), ...names(unit.environment_sensors)]) {
      const bare = name.split(' ').pop()
      for (const candidate of [name, ...SENSOR_TYPES.map((type) => `${type} ${bare}`)])
        if (available.includes(candidate)) wanted[candidate] = ['temperature', 'humidity']
    }
  }
  return wanted
}

export function unitInfo(objects: Objects | null | undefined, selectedGate: number) {
  const machine = objects?.mmu_machine
  if (!machine) return null
  const dryingStates = objects.mmu?.drying_state || []
  const units = Array.from({ length: machine.num_units ?? 1 }, (_, i) => machine[`unit_${i}`] ?? []).flat()
  return units.map((unit, index) => {
    const start = unit.first_gate,
      count = unit.num_gates
    const gates = Array.from({ length: count }, (_, i) => start + i)
    // With one heater or sensor per gate, the unit's row shows the selected gate's
    const selected = (perGate: string[] | undefined, single: string | undefined) =>
      perGate
        ? selectedGate >= start && selectedGate < start + count
          ? stripQuotes(perGate[selectedGate - start])
          : undefined
        : stripQuotes(single)
    const heater = objectOf(objects, selected(unit.filament_heaters, unit.filament_heater))
    const sensor = sensorObject(objects, selected(unit.environment_sensors, unit.environment_sensor))
    const perGateHeaters = Boolean(unit.filament_heaters),
      perGateSensors = Boolean(unit.environment_sensors)
    const several = (text: string | undefined, perGate: boolean) => (text && perGate ? `${text} ...` : text)
    const states = dryingStates.slice(start, start + count)
    const drying = states.some((state) => state === 'active' || state === 'queued')
    const heaterTarget = heater
      ? (heater.target ?? 0) > 0
        ? several(reading(heater.target, '°C'), perGateHeaters)
        : undefined
      : perGateHeaters
        ? '...'
        : undefined
    const heatingGates = perGateHeaters
      ? gates.filter((_, i) => (objectOf(objects, stripQuotes(unit.filament_heaters?.[i]))?.target ?? 0) > 0)
      : null
    const heating = heatingGates ? heatingGates.length > 0 : Boolean(heaterTarget)
    const fans = unitFans(objects, unit)
    // How long and how dry the cycle was asked to be
    const cycle = objects.mmu?.drying?.[index]
    const dryingTime = durationText(cycle?.time),
      dryingHumidity = reading(cycle?.humidity_target, '%')
    const dryingLines = [
      dryingTime ? t('Scene.Footer.DryingTime', { time: dryingTime }) : null,
      dryingHumidity ? t('Scene.Footer.TargetHumidity', { reading: dryingHumidity }) : null,
    ].filter(Boolean)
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
            const gateHeater = objectOf(objects, stripQuotes(unit.filament_heaters?.[i]))
            if (gateHeater) {
              const target = (gateHeater.target ?? 0) > 0 ? reading(gateHeater.target, '°C') : undefined
              const heat =
                drying && states[i] === 'active'
                  ? target
                    ? t('Scene.Footer.Drying', { target })
                    : t('Scene.Footer.DryingActive')
                  : drying && DRYING_TEXT[states[i]]
                    ? t(DRYING_TEXT[states[i]])
                    : target
                      ? t('Scene.Footer.Heater', { target })
                      : null
              if (heat) parts.push(heat)
            }
            return parts.length ? t('Scene.Footer.GateReadings', { gate, readings: parts.join(', ') }) : null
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
      // A unit with several fans shows one turning while any of them is
      fan: fans.length ? (fans.some((fan) => fan.running) ? 'running' : 'stopped') : null,
      dryingTooltip: dryingLines.join('\n') || null,
      fanTooltip: fans.map((fan) => fan.text).join('\n') || null,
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
export function savedUnits(machine: UnitMachine | null | undefined) {
  if (!machine) return null
  const count = machine.num_units ?? 1
  const saved: UnitMachine = { num_units: count }
  for (let i = 0; i < count; i++) {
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
interface RecordedUnit {
  gates?: number[]
  nfc_reader?: string
  td1_device?: string
}
export function recordedUnitInfo(
  session:
    | { console_units?: UnitMachine; state?: { printer?: { mmu_machine?: { units?: Record<string, RecordedUnit> } } } }
    | null
    | undefined,
  selectedGate: number,
) {
  let machine = session?.console_units
  const recorded = session?.state?.printer?.mmu_machine?.units || {}
  if (!machine) {
    const units = Object.entries(recorded)
    if (!units.length) return null
    const made: UnitMachine = { num_units: units.length }
    units.forEach(([name, unit], i) => {
      made[`unit_${i}`] = { name, first_gate: unit.gates?.[0] ?? 0, num_gates: unit.gates?.length ?? 0 }
    })
    machine = made
  }
  // The recording says which units have a shared NFC reader or an off-path TD-1, whatever the Console knew
  return unitInfo({ mmu_machine: machine }, selectedGate)?.map((info) => ({
    ...info,
    nfcReader: recorded[info.name]?.nfc_reader || info.nfcReader,
    td1Device: recorded[info.name]?.td1_device || info.td1Device,
  }))
}

export function extruderTarget(objects: Record<string, unknown> | null | undefined, name: string) {
  const target = (objects?.[name] as Climate | undefined)?.target
  return finite(target) ? target : null
}
