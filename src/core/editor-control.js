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
import { parameterCommand, macroCommand, editorParameters, macroCatalog, editorMacroParameters } from './editor.js'

// `page.shown()` is called when the simulator's setup has been read, and `page.listed()` when the lists, the units or
// the unit chosen have changed; `action(fn)` runs a command with the page's controls held
export function createEditor(page, { store, rpc, sim, action, message }) {
  // A printer has no simulator RPC: the editor lists come from configfile, mmu.config_changes and the
  // macro objects, and edits are sent as G-code like the command console does.
  let editorStatic = null
  function reload() {
    editorStatic = null
    return (store.simulator ? refresh() : refreshLive()).catch((error) => message(error.message, true))
  }
  async function editorState() {
    // configfile once per connection, config_changes every time
    editorStatic ||= rpc('printer.objects.query', { objects: { configfile: ['settings', 'config'] } })
      .then(({ status }) => ({ configfile: status.configfile, catalog: macroCatalog(status.configfile.config) }))
      .catch((error) => {
        editorStatic = null
        throw error
      })
    const { configfile, catalog } = await editorStatic
    const {
      status: { mmu },
    } = await rpc('printer.objects.query', { objects: { mmu: ['config_changes'] } })
    return { configfile, catalog, mmu }
  }
  async function refreshLive() {
    const state = await editorState(),
      { configfile, catalog } = state,
      unit = store.unit
    const names = [].concat(configfile.settings.mmu_machine?.units || [])
    const macroObjects = Object.fromEntries(
      [...new Set(catalog.map(([macro]) => `gcode_macro ${macro}`))].map((name) => [name, null]),
    )
    const { status: macros } = await rpc('printer.objects.query', { objects: macroObjects })
    store.setup = {
      ...store.setup,
      units: names,
      parameters: editorParameters(state, unit),
      macro_parameters: editorMacroParameters(catalog, macros),
    }
    selectUnit(unit < names.length ? unit : 0)
  }
  async function refresh(probed) {
    if (store.offline) return
    if (store.setup?.connection_kind === 'live_machine') return refreshLive()
    const request = ++store.setupRequest
    const setup = probed || (await sim.setup(store.unit))
    if (store.offline || request !== store.setupRequest) return // Only the latest reply is used
    store.setup = setup
    page.shown()
    selectUnit(store.unit < store.setup.units.length ? store.unit : 0)
  }
  function selectUnit(unit) {
    store.unit = unit
    page.listed()
  }
  function chooseUnit(unit) {
    store.unit = unit
    return refresh().catch((e) => message(e.message, true))
  }
  // `parameter` is one of the listed, and `value` what was typed for it
  const apply = (parameter, value) =>
    action(async () => {
      const script = parameter.macro
        ? macroCommand(parameter.macro, parameter.name, value, parameter.value)
        : parameterCommand(store.unit, parameter.name, value)
      await rpc('printer.gcode.script', { script })
      await refresh()
      message('Runtime parameter applied.')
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
