/*
 * Happy Hare Console
 * Parameter editor
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Runtime parameter and macro variable editing for a printer or the simulator
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// Everything is applied by sending MMU_TEST_CONFIG / SET_GCODE_VARIABLE through printer.gcode.script, so each edit is
// validated by Happy Hare / Klipper and appears in telemetry as a configuration change. The lists below are built from
// the same state the live view uses (configfile.settings plus mmu.config_changes).
import { effective } from './live-config.ts'
import { t } from './i18n.ts'
import type { Parameters, PrinterObjects } from './types.ts'

// A parameter or macro variable as the editor lists it
export interface EditorParameter {
  name: string
  value?: unknown
  id?: string
  kind?: string
  section?: string
  group?: string
  scope?: string
  macro?: string
  literal?: string
}
// A macro and one of its variables
type Variable = [macro: string, name: string]

export function parameterCommand(unit: number, name: string, value: unknown) {
  const text = String(value)
  if (/[\r\n;"]/.test(text)) throw Error(t('Editor.Errors.Quotes'))
  return `MMU_TEST_CONFIG UNIT=${unit} ${name.toUpperCase()}=${JSON.stringify(text)}`
}

// ---- Python literals (SET_GCODE_VARIABLE values are Python literals) ----------------------

export function pyRepr(value: unknown): string {
  if (value === null || value === undefined) return 'None'
  if (typeof value === 'boolean') return value ? 'True' : 'False'
  if (typeof value === 'number') return String(value)
  if (typeof value === 'string') return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n')}'`
  if (Array.isArray(value)) return `[${value.map(pyRepr).join(', ')}]`
  return `{${Object.entries(value as object)
    .map(([k, v]) => `${pyRepr(k)}: ${pyRepr(v)}`)
    .join(', ')}}`
}

// Escaping every character keeps quotes and newlines from creating extra G-code.
const pyString = (text: string) =>
  "'" + [...text].map((c) => '\\U' + (c.codePointAt(0) ?? 0).toString(16).padStart(8, '0')).join('') + "'"
const kindOfValue = (value: unknown) =>
  value === null
    ? 'none'
    : typeof value === 'boolean'
      ? 'bool'
      : typeof value === 'number'
        ? 'number'
        : typeof value === 'string'
          ? 'string'
          : Array.isArray(value)
            ? 'list'
            : 'dict'
function kindOfLiteral(text: string) {
  if (/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(text)) return 'number'
  if (/^(True|False)$/.test(text)) return 'bool'
  if (text === 'None') return 'none'
  if (/^[[(]/.test(text)) return 'list'
  if (text[0] === '{') return 'dict'
  if (/^'/.test(text)) return 'string'
  return null
}

export function macroCommand(macro: string, name: string, text: string, current: unknown) {
  const typed = text.trim(),
    kind = kindOfLiteral(typed)
  let literal
  if (kind === null) {
    if (typeof current !== 'string') throw Error(t('Editor.Errors.Literal'))
    literal = pyString(text)
  } else {
    if (kind !== kindOfValue(current)) throw Error(t('Editor.Errors.Type'))
    if (/["\r\n;]/.test(typed)) throw Error(t('Editor.Errors.SingleLine'))
    literal = typed
  }
  return `SET_GCODE_VARIABLE MACRO=${macro} VARIABLE=${name} VALUE="${literal}"`
}

// ---- Editor lists for a connected printer ---------------------------------------------------

const primitive = (value: unknown) =>
  value === null ||
  ['number', 'string', 'boolean'].includes(typeof value) ||
  (Array.isArray(value) && value.every((item) => item === null || typeof item !== 'object'))

function parameters(values: Parameters, fields: ((name: string) => boolean) | null) {
  return Object.entries(values)
    .filter(([name, value]) => (!fields || fields(name)) && primitive(value))
    .map(([name, value]) => ({ name, kind: typeof value, value, section: '' }))
}

// Parameter sections only contain tunable options, so every entry is accepted by MMU_TEST_CONFIG.
// Toolhead and other hardware sections also hold pins, so only toolhead_* values are offered.
export function editorParameters(
  objects: Pick<PrinterObjects, 'configfile' | 'mmu'>,
  unitIndex: number,
): EditorParameter[] {
  const names = ([] as unknown[]).concat(objects.configfile?.settings?.mmu_machine?.units || []),
    name = names[unitIndex]
  if (!name) return []
  const toolhead = effective(objects, `mmu_unit ${name}`).toolhead || 'default'
  const groups: [string, string, Parameters, ((name: string) => boolean) | null][] = [
    ['Machine Wide', 'machine', effective(objects, 'mmu_parameters'), null],
    [t('Editor.Groups.Unit', { unit: unitIndex }), 'unit', effective(objects, `mmu_unit_parameters ${name}`), null],
    [
      t('Editor.Groups.Toolhead', { toolhead: String(toolhead), unit: unitIndex }),
      'unit',
      effective(objects, `mmu_toolhead ${toolhead}`),
      (n) => n.startsWith('toolhead_'),
    ],
  ]
  return groups.flatMap(([group, scope, values, fields]) =>
    parameters(values, fields).map((p) => ({ ...p, group, scope })),
  )
}

// Variables assigned by a macro body, outputs and saved state are not tuning variables.
export function macroCatalog(config: Record<string, Record<string, unknown>> | null | undefined): Variable[] {
  const macros = Object.entries(config || {}).filter(([section]) => section.startsWith('gcode_macro '))
  const assigned = new Set<string>()
  for (const [, options] of macros)
    for (const line of String(options.gcode || '').split('\n')) {
      if (!/SET_GCODE_VARIABLE/i.test(line)) continue
      const macro = /\bMACRO=([A-Za-z0-9_]+)/i.exec(line),
        variable = /\bVARIABLE=([A-Za-z0-9_]+)/i.exec(line)
      if (macro && variable) assigned.add(`${macro[1].toUpperCase()}:${variable[1]}`)
    }
  return macros.flatMap(([section, options]) => {
    const macro = section.slice(12)
    return Object.keys(options)
      .filter((key) => key.startsWith('variable_'))
      .map((key) => key.slice(9))
      .filter(
        (name) =>
          !/^(_|output_|saved_)/.test(name) &&
          /^[a-z][a-z0-9_]*$/.test(name) &&
          !assigned.has(`${macro.toUpperCase()}:${name}`),
      )
      .map((name): Variable => [macro, name])
  })
}

export function editorMacroParameters(
  catalog: Variable[],
  values: Record<string, Record<string, unknown> | undefined>,
): EditorParameter[] {
  return catalog
    .filter(([macro, name]) => values[`gcode_macro ${macro}`]?.[name] !== undefined)
    .map(([macro, name]) => {
      const value = values[`gcode_macro ${macro}`]?.[name]
      return {
        id: `macro:${macro}:${name}`,
        name,
        macro,
        value,
        literal: pyRepr(value),
        kind: 'macro',
        group: macro,
        section: t('Editor.MacroVariables'),
      }
    })
}

// The parameters and macro variables whose name has `query`, as the list shows them: grouped by owner, and within a
// group by section
export function parameterGroups(parameters: EditorParameter[], query = '') {
  type Listed = { id: string; name: string }
  const wanted = query.trim().toLowerCase(),
    groups = new Map<string, { id: string; label: string; macro: string; sections: Map<string, Listed[]> }>()
  for (const p of parameters) {
    if (!p.name.toLowerCase().includes(wanted)) continue
    // Older servers already expose MMU_TEST_CONFIG section names, even when owner metadata is unavailable: these
    // are never "Other"
    const named = p.group || p.section
    const [id, label] = p.macro
      ? [`macro:${p.macro}`, t('Editor.Groups.Macro', { macro: p.macro })]
      : p.scope === 'machine' || p.group === 'Machine Wide'
        ? ['machine', t('Editor.Groups.Machine')]
        : p.scope === 'other' || p.group?.startsWith('Other')
          ? ['other', t('Editor.Groups.Other')]
          : named
            ? [`group:${named}`, named]
            : ['parameters', t('Editor.Groups.Parameters')]
    const group = groups.get(id) || { id, label, macro: p.macro || '', sections: new Map<string, Listed[]>() }
    groups.set(id, group)
    const section = p.section || '',
      listed = group.sections.get(section) || []
    group.sections.set(section, listed)
    listed.push({ id: p.id || p.name, name: p.name })
  }
  return [...groups.values()].map((group) => ({
    ...group,
    sections: [...group.sections].map(([section, parameters]) => ({ section, parameters })),
  }))
}
// What the value box shows for a parameter
export const parameterText = (p: EditorParameter | null | undefined) =>
  p?.macro ? p.literal : p ? (Array.isArray(p.value) ? p.value.join(',') : (p.value ?? '')) : ''
