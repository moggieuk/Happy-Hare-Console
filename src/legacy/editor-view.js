// The Runtime parameters panel: the MMU's parameters and its macros' variables listed, filtered, edited and applied,
// with the unit they are listed for. On the simulator the lists come with its setup, which names its profiles too.
import {parameterCommand, macroCommand, editorParameters, macroCatalog, editorMacroParameters} from '../core/editor.js';
import {options} from './dom.js';

// `shown()` is called when the simulator's setup has been read; `expand(panel)` opens a shut panel;
// `action(fn)` runs a command with the page's controls held
export function createEditorView({panel, unit:unitSelect, parameter, filter:filterBox, value:valueBox, apply, profiles, profileName:profileLabel, profile:running},
    {store, rpc, sim, action, message, shown, expand}) {
  // A printer has no simulator RPC: the editor lists come from configfile, mmu.config_changes and the
  // macro objects, and edits are sent as G-code like the command console does.
  let editorStatic=null;
  function reload() {
    editorStatic=null;
    return (store.simulator ? refresh() : refreshLive()).catch(error=>message(error.message,true));
  }
  async function editorState() {   // configfile once per connection, config_changes every time
    editorStatic ||= rpc('printer.objects.query',{objects:{configfile:['settings','config']}})
      .then(({status})=>({configfile:status.configfile,catalog:macroCatalog(status.configfile.config)}))
      .catch(error=>{ editorStatic=null; throw error; });
    const {configfile,catalog}=await editorStatic;
    const {status:{mmu}}=await rpc('printer.objects.query',{objects:{mmu:['config_changes']}});
    return {configfile,catalog,mmu};
  }
  async function refreshLive() {
    const state=await editorState(), {configfile,catalog}=state, unit=store.unit;
    const names=[].concat(configfile.settings.mmu_machine?.units || []);
    const macroObjects=Object.fromEntries([...new Set(catalog.map(([macro])=>`gcode_macro ${macro}`))].map(name=>[name,null]));
    const {status:macros}=await rpc('printer.objects.query',{objects:macroObjects});
    store.setup={...store.setup,units:names,parameters:editorParameters(state,unit),macro_parameters:editorMacroParameters(catalog,macros)};
    options(unitSelect,names.map((name,i)=>[i,name]));
    selectUnit(unit<names.length ? unit : 0);
    list();
  }
  // Closed, the profile list shows only the chosen profile's name, laid over the browser's own text
  const nameProfile = () => { profileLabel.textContent = profiles.value || "Choose…"; };
  profiles.addEventListener("change", nameProfile);
  async function refresh(probed) {
    if (store.offline) return;
    if (store.setup?.connection_kind==='live_machine') return refreshLive();
    const request=++store.setupRequest;
    const setup = probed || await sim.setup(store.unit);
    if (store.offline || request!==store.setupRequest) return; // Only the latest reply is used
    store.setup = setup;
    shown();
    options(unitSelect, store.setup.units.map((name, i) => [i, name]));
    selectUnit(store.unit < store.setup.units.length ? store.unit : 0);
    options(
      profiles,
      store.setup.profiles.map((p) => [p.name, p.name + " · " + p.description]),
    );
    if (store.setup.profiles.some((p) => p.name === store.setup.profile))
      profiles.value = store.setup.profile;
    else profiles.selectedIndex = -1; // An uploaded configuration is none of the listed profiles
    running.textContent = "Simulator: Running " + store.setup.profile.split("/").at(-1);
    nameProfile();
    list();
  }
  function list() {
    const previous = parameter.value,
      query = filterBox.value.trim().toLowerCase();
    const groups = new Map();
    for (const p of [...store.setup.parameters, ...(store.setup.macro_parameters || [])]) {
      if (!p.name.toLowerCase().includes(query)) continue;
      // Older servers already expose MMU_TEST_CONFIG section names, even when
      // owner metadata is unavailable. Never misclassify these as "Other".
      const label = p.macro ? `Macro · ${p.macro}`
        : p.scope === 'machine' || p.group === 'Machine Wide' ? 'Machine wide'
        : p.scope === 'other' || p.group?.startsWith('Other') ? 'Other calibration'
        : p.group || p.section || 'Parameters';
      if (!groups.has(label)) groups.set(label, []);
      groups.get(label).push(p);
    }
    parameter.replaceChildren(...[...groups].map(([label, matches]) => {
      const group = document.createElement('optgroup');
      group.label = label;
      if (matches[0]?.macro) group.dataset.macro=matches[0].macro;
      const sections = new Map();
      for (const p of matches) {
        const section = p.section || '';
        if (!sections.has(section)) sections.set(section, []);
        sections.get(section).push(p);
      }
      for (const [section, parameters] of sections) {
        if (section) {
          const heading = document.createElement('option');
          heading.disabled = true;
          heading.value = '';
          heading.className = 'parameter-section';
          heading.textContent = section;
          group.append(heading);
        }
        for (const p of parameters) {
          const option = document.createElement('option');
          option.value = p.id || p.name;
          option.textContent = p.name;
          group.append(option);
        }
      }
      return group;
    }));
    if ([...parameter.options].some((o) => !o.disabled && o.value === previous))
      parameter.value = previous;
    show();
  }
  function selectedParameter() {
    return [...(store.setup?.parameters || []), ...(store.setup?.macro_parameters || [])]
      .find(p => (p.id || p.name) === parameter.value);
  }
  function show() {
    const p = selectedParameter();
    apply.textContent = p?.macro ? 'Apply macro variable' : 'Apply MMU_TEST_CONFIG';
    valueBox.value = p?.macro ? p.literal : p
      ? Array.isArray(p.value)
        ? p.value.join(",")
        : (p.value ?? "")
      : "";
  }
  // A link to a parameter or a macro's variables, followed to its place in the lists. `pressed` is a link taken at
  // the press, where the element may have gone by the release
  async function link(event, pressed = null) {
    const target = pressed ? {dataset:pressed} : event.target.closest('[data-parameter]');
    if (!target) return;
    if (event.type === 'keydown' && !['Enter', ' '].includes(event.key)) return;
    event.preventDefault();
    expand(panel);
    try {
      if (target.dataset.macro) {
        filterBox.value='';
        list();
        const menu=parameter;
        const name=target.dataset.macro.trim().split(/\s+/)[0].toUpperCase();
        const groups=[...menu.querySelectorAll('optgroup')];
        const group=[name+'_VARS','_'+name+'_VARS',name].map(candidate=>groups.find(item=>item.dataset.macro?.toUpperCase()===candidate)).find(Boolean);
        if (!group) { message('This macro has no editable variables in the current configuration.',true); return; }
        menu.scrollIntoView({block:'nearest'});
        menu.focus();
        menu.style.setProperty('--macro-picker-padding','400px');
        menu.showPicker();
        requestAnimationFrame(()=>group.scrollIntoView({block:'start',inline:'nearest'}));
        return;
      }
      if (Number(target.dataset.unit) >= 0) selectUnit(Number(target.dataset.unit));
      await refresh();
      filterBox.value = '';
      list();
      const id = target.dataset.parameter;
      if (![...parameter.options].some(option => option.value === id)) {
        message('This item has no editable parameter in the current configuration.', true);
        return;
      }
      parameter.value = id;
      show();
      valueBox.focus();
      valueBox.select();
      parameter.scrollIntoView({block: 'nearest'});
      message('Parameter selected. Apply to update the live configuration.');
    } catch (error) { message(error.message, true); }
  }
  parameter.addEventListener('pointerdown',()=> parameter.style.removeProperty('--macro-picker-padding'));
  parameter.addEventListener('change',()=> parameter.style.removeProperty('--macro-picker-padding'));
  filterBox.oninput = list;
  parameter.onchange = show;
  // The unit select shows store.unit, and choosing in it sets it
  function selectUnit(unit) { store.unit=unit; unitSelect.value=String(unit); }
  unitSelect.onchange = () => { store.unit=Number(unitSelect.value || 0); refresh().catch((e) => message(e.message, true)); };
  apply.onclick = () =>
    action(async () => {
      const p = selectedParameter();
      if (!p) return;
      const script = p.macro ? macroCommand(p.macro, p.name, valueBox.value, p.value)
        : parameterCommand(store.unit, p.name, valueBox.value);
      await rpc("printer.gcode.script", { script });
      await refresh();
      message("Runtime parameter applied.");
    });
  return {forget() { editorStatic=null; }, reload, refresh, refreshLive, selectUnit, link};
}
