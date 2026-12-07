// The Tool mapping panel: the tool to gate chart and the endless spool groups, and the edits made on it.
import {realGates} from '../core/bypass.js';
import {ttgMapChart, mappedWith} from '../core/ttg-map.js';
import {createTtgEdit} from './ttg-edit.js';

// `send(script)` runs a command; `confirm` asks before a change is made: see confirmAction
export function createToolMappingView({panel, svg, editing, undo, reset}, {store, send, confirm}) {
  // The tool-to-gate chart, redrawn only when what it shows changes
  let toolMappingShown='', toolMapLive=[], toolGroupsLive=[], toolMapState=null;
  // Happy Hare sets the groups itself from the gate map where it is told to, and ignores any it is given
  const groupsEditable=()=>!Number(store.setup?.parameters?.find(parameter=>parameter.name==='endless_spool_auto_groups')?.value);
  // The map can be changed while the chart shows the printer as it is now
  const toolMapEditable=()=>store.connected && store.identified && store.unitObjects.mmu?.enabled !== false
    && (store.viewMode==='live' ? store.replay.following : store.live && !store.paused && !store.playing);
  const ttgEdit=createTtgEdit({svg,panel,mapOf:()=>toolMapLive,groupsOf:()=>toolGroupsLive,editable:toolMapEditable,
    redraw:()=>render(toolMapState),run:commands=>commands.forEach(send),
    ask:(apply,keep)=>confirm('Apply the changes to the tool map and endless spool groups?','Apply',apply,{cancel:'Keep editing',cancelled:keep})});
  reset.onclick=()=>confirm('Reset the tool to gate map and the endless spool groups to their configured defaults?','Reset',()=>ttgEdit.reset());
  undo.onclick=()=>ttgEdit.undo();
  function render(state) {
    const map=state?.gate_map, numGates=realGates(state);
    toolMapState=state; toolMapLive=map?.ttg_map || []; toolGroupsLive=map?.endless_spool_groups || [];
    const edit=ttgEdit.state();
    const inputs={numGates,ttgMap:mappedWith(toolMapLive,edit.edits),groups:mappedWith(toolGroupsLive,edit.groupEdits),gateStatus:state?.gate_status || [],tool:state?.tool ?? -1,gate:state?.gate ?? -1,
      editing:edit.editing,selection:edit.selection,interactive:toolMapEditable(),groupsEditable:groupsEditable(),edited:edit.edited};
    const key=JSON.stringify(inputs);
    if (key===toolMappingShown) return;
    toolMappingShown=key;
    panel.hidden=!numGates;
    editing.hidden=!edit.editing;
    undo.hidden=!edit.edited;
    reset.hidden=edit.editing;
    reset.disabled=!inputs.interactive;
    svg.classList.toggle('editable',inputs.interactive);
    if (!numGates) return;
    const {viewBox,markup}=ttgMapChart(inputs);
    svg.setAttribute('viewBox',viewBox);
    svg.innerHTML=markup;
  }
  return {render};
}
