/*
 * Happy Hare Console
 * Parameter editor control
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The runtime parameters and macro variables that can be edited, read for the unit chosen and applied
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// On the simulator the lists come with its setup, which names its profiles too.
import { parameterCommand, macroCommand, editorParameters, macroCatalog, editorMacroParameters } from './editor.ts'
import type { EditorParameter } from './editor.ts'
import { t } from './i18n.ts'
import type { simulatorApi } from './simulator.ts'
import type { Setup, Store } from './store.ts'
import type { Rpc } from './transport.ts'
import type { PrinterObjects } from './types.ts'

interface Parts {
  store: Store
  rpc: Rpc
  sim: Pick<ReturnType<typeof simulatorApi>, 'setup'>
  action(run: () => Promise<void>): unknown
  message(text: string, failed?: boolean): void
}
type Configfile = NonNullable<PrinterObjects['configfile']> & { config?: Record<string, Record<string, unknown>> }
type Queried<T> = { status: T }
const failed = (error: unknown) => (error as Error).message

// `page.shown()` is called when the simulator's setup has been read, and `page.listed()` when the lists, the units or
// the unit chosen have changed; `action(fn)` runs a command with the page's controls held
export function createEditor(page: { shown(): void; listed(): void }, { store, rpc, sim, action, message }: Parts) {
  // A printer has no simulator RPC: the editor lists come from configfile, mmu.config_changes and the
  // macro objects, and edits are sent as G-code like the command console does.
  let editorStatic: Promise<{ configfile: Configfile; catalog: ReturnType<typeof macroCatalog> }> | null = null
  function reload() {
    editorStatic = null
    return (store.simulator ? refresh() : refreshLive()).catch((error) => message(failed(error), true))
  }
  async function editorState() {
    // configfile once per connection, config_changes every time
    editorStatic ||= rpc<Queried<{ configfile: Configfile }>>('printer.objects.query', {
      objects: { configfile: ['settings', 'config'] },
    })
      .then(({ status }) => ({ configfile: status.configfile, catalog: macroCatalog(status.configfile.config) }))
      .catch((error) => {
        editorStatic = null
        throw error
      })
    const { configfile, catalog } = await editorStatic
    const {
      status: { mmu },
    } = await rpc<Queried<Pick<PrinterObjects, 'mmu'>>>('printer.objects.query', {
      objects: { mmu: ['config_changes'] },
    })
    return { configfile, catalog, mmu }
  }
  async function refreshLive() {
    const state = await editorState(),
      { configfile, catalog } = state,
      unit = store.unit
    const names = ([] as string[]).concat(
      (configfile.settings?.mmu_machine?.units as string | string[] | undefined) || [],
    )
    const macroObjects = Object.fromEntries(
      [...new Set(catalog.map(([macro]) => `gcode_macro ${macro}`))].map((name) => [name, null]),
    )
    const { status: macros } = await rpc<Queried<Record<string, Record<string, unknown>>>>('printer.objects.query', {
      objects: macroObjects,
    })
    store.setup = {
      ...store.setup,
      units: names,
      parameters: editorParameters(state, unit),
      macro_parameters: editorMacroParameters(catalog, macros),
    }
    selectUnit(unit < names.length ? unit : 0)
  }
  async function refresh(probed?: Setup) {
    if (store.offline) return
    if (store.setup?.connection_kind === 'live_machine') return refreshLive()
    const request = ++store.setupRequest
    const setup = probed || (await sim.setup(store.unit))
    if (store.offline || request !== store.setupRequest) return // Only the latest reply is used
    store.setup = setup
    page.shown()
    selectUnit(store.unit < (setup.units || []).length ? store.unit : 0)
  }
  function selectUnit(unit: number) {
    store.unit = unit
    page.listed()
  }
  function chooseUnit(unit: number) {
    store.unit = unit
    return refresh().catch((e) => message(failed(e), true))
  }
  // `parameter` is one of the listed, and `value` what was typed for it
  const apply = (parameter: EditorParameter, value: string) =>
    action(async () => {
      const script = parameter.macro
        ? macroCommand(parameter.macro, parameter.name, value, parameter.value)
        : parameterCommand(store.unit, parameter.name, value)
      await rpc('printer.gcode.script', { script })
      await refresh()
      message(t('Editor.Applied'))
    })
  return {
    forget() {
      editorStatic = null
    },
    reload,
    refresh,
    refreshLive,
    selectUnit,
    chooseUnit,
    apply,
  }
}
