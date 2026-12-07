/* Copyright (C) 2022-2026 Paul Morgan. GPLv3. */
// The Spool library panel. The Spoolman library is read through Moonraker, which passes on none of Spoolman's changes, so it is read again
// when the panel opens, when the gate map's spools change, when Moonraker says something of Spoolman, and now and then
import {libraryEntries, spoolLibraryMarkup, spoolGhostMarkup, spoolsQuery, rackLayout, filterEntries, COLOR_NAMES} from '../core/spool-library.js';
import {dropAction, dragRefusal, spoolmanModeLine, spoolmanModeParts, canAssign} from '../core/spool-drop.js';
import {createSpoolDrag} from './spool-drag.js';
import {sceneLinksActive} from '../core/parking.js';
import {escape} from '../core/util.js';

// `card` is the panel, `wall` and `rack` what hold its spools, `scene` the view it can be a drawer of and `page` the
// page's main area; `redraw()` asks for another frame and `send(script)` runs a drop's commands
export function createLibraryView({card, wall, rack, layout, mode, status, count, filter, color, refresh, scene, page},
    {store, settings, rpc, redraw, send}) {
  const library={available:false,hostname:'',spools:null,error:'',version:0,gates:'',shown:'',reading:false};
  const open=()=>library.available && !store.offline && !card.classList.contains('collapsed');
  async function probe() {
    Object.assign(library,{available:false,spools:null,error:'',gates:''});
    const [info,printer]=await Promise.all([rpc('server.info').catch(()=>null),rpc('printer.info').catch(()=>null)]);
    library.available=Boolean(info?.components?.includes('spoolman'));
    library.hostname=printer?.hostname || '';
    read();
  }
  async function read() {
    if (!open() || library.reading || !store.socketOpen) return;
    library.reading=true;
    try {
      const status=await rpc('server.spoolman.status');
      const reply=status?.spoolman_connected ? await rpc('server.spoolman.proxy',spoolsQuery) : null;
      library.error=!reply ? 'Spoolman is not connected.' : reply.error ? `Spoolman: ${reply.error.message || reply.error.status_code}` : '';
      library.spools=reply && !reply.error && Array.isArray(reply.response) ? reply.response : [];
    } catch (error) { library.error=error.message; library.spools=[]; }
    library.reading=false;
    library.version++;
    redraw();
  }
  // The spools are sized to the wall: see rackLayout. What the wall would be on a page at its full width is the wall as
  // it is and the width the page has lost, while the page still has its two columns
  function size() {
    const style=getComputedStyle(page);
    const width=rack.clientWidth-parseFloat(getComputedStyle(rack).paddingLeft)-parseFloat(getComputedStyle(rack).paddingRight);
    if (!(width > 0)) return;
    // A panel set to half the main area's width holds eight to a shelf
    const half=card.classList.contains('half') && !card.classList.contains('library-drawer') && card.offsetWidth < card.parentElement.clientWidth*.75;
    if (!half && style.gridTemplateColumns.trim().split(/\s+/).length > 1) library.fullWidth=width+Math.max(0,parseFloat(style.maxWidth)-parseFloat(style.width));
    const layout=half ? rackLayout(width,width,8,8) : rackLayout(width,library.fullWidth || width);
    wall.style.setProperty('--unit',`${(layout.unit*.999).toFixed(3)}px`);
  }
  new ResizeObserver(size).observe(card);
  function render(view) {
    library.state=view.state;
    card.hidden=!library.available || store.offline;
    layout.closest('label').hidden=!library.available;
    // Where nothing can be dragged, nothing offers to be
    document.body.classList.toggle('spools-fixed',!canAssign(store.unitObjects.mmu?.spoolman_support));
    if (card.hidden || card.classList.contains('collapsed')) return;
    const gateSpoolIds=view.state?.gate_map?.spool_id || [], units=view.unitInfo || [];
    const line=store.offline ? '' : spoolmanModeLine(store.unitObjects.mmu?.spoolman_support);
    const modeLinked=sceneLinksActive({offline:store.offline,connected:store.identified,running:false});
    size();
    const gates=gateSpoolIds.join(',');
    // Read again shortly after: Happy Hare tells Spoolman of a gate's spool after the gate map has changed
    if (gates!==library.gates) { library.gates=gates; read(); setTimeout(read,3000); }
    const {style,realism}=spoolStyle();
    const key=[library.version,gates,units.map(unit=>unit.display_name).join(','),library.hostname,style,realism,library.error,line,modeLinked,filter.value,color.value].join('|');
    if (key===library.shown) return;
    library.shown=key;
    const entries=libraryEntries(library.spools,{gateSpoolIds,units,hostname:library.hostname});
    library.entries=entries;
    const shown=filterEntries(entries,{text:filter.value,color:color.value});
    mode.hidden=!line;
    const parts=spoolmanModeParts(store.unitObjects.mmu?.spoolman_support);
    mode.innerHTML=!line ? '' : !modeLinked ? escape(line)
      : `<span class="library-mode-link" role="button" tabindex="0" data-parameter="spoolman_support" aria-label="Edit spoolman_support">${escape(parts.label)}</span> · ${escape(parts.note)}`;
    status.hidden=!library.error;
    status.textContent=library.error;
    count.textContent=!library.spools ? '' : shown.length===entries.length ? `${entries.length} spool${entries.length===1 ? '' : 's'}` : `${shown.length} of ${entries.length} spools`;
    rack.innerHTML=spoolLibraryMarkup(shown,{style,realism});
  }
  refresh.onclick=read;
  color.append(...COLOR_NAMES.map(name=>new Option(name,name)));
  filter.oninput=redraw;
  color.onchange=redraw;
  // The library is a drawer at the foot of the view, two shelves deep, unless a panel of its own is chosen
  function place() {
    const view=scene.closest('.card'), drawer=settings.get('libraryLayout')==='drawer';
    card.classList.toggle('card',!drawer);
    card.classList.toggle('library-drawer',drawer);
    if (drawer) view.append(card); else view.after(card);
    size();
    redraw();
  }
  // As a drawer its title opens and shuts it, as its arrow does
  card.querySelector('h2').onclick=()=>{
    if (card.classList.contains('library-drawer')) card.querySelector('.collapse-toggle')?.click();
  };
  place();
  // A spool is dragged from the rack to a gate, between gates, or from a gate back to the rack: see spool-drop.js
  const spoolStyle=()=>({style:settings.get('spoolStyle'),realism:settings.get('spoolRealism')});
  function draggedSpool(element) {
    if (!store.connected || !canAssign(store.unitObjects.mmu?.spoolman_support)) return null;
    const state=library.state, map=state?.gate_map || {};
    if (element.classList.contains('library-spool')) {
      const spool=library.entries?.find(entry=>entry.id===Number(element.dataset.spoolId));
      return spool && !(spool.place && !spool.place.here) ? {spool,fromGate:null} : null;
    }
    const gate=Number(element.dataset.gate), id=map.spool_id?.[gate];
    if (!(id > 0) || 'bypass' in element.dataset) return null;
    // A spool Spoolman has not told of is carried as the gate describes it
    const spool=library.entries?.find(entry=>entry.id===id) || {id,color:state.gate_colors?.[gate],alpha:state.gate_color_alpha?.[gate] || 'ff',colored:true,
      material:map.material?.[gate] || '',name:map.filament_name?.[gate] || '',vendor:map.vendor?.[gate] || '',temperature:map.temperature?.[gate],
      initial:map.initial_weight?.[gate],remaining:map.remaining_weight?.[gate],percent:state.spool_percentages?.[gate] ?? null};
    return {spool:{...spool,place:{here:true,gate}},fromGate:gate};
  }
  function refusedSpool(element) {
    const context={mode:store.unitObjects.mmu?.spoolman_support,connected:store.connected};
    if (element.classList.contains('library-spool')) return dragRefusal({...context,place:library.entries?.find(entry=>entry.id===Number(element.dataset.spoolId))?.place});
    const gate=Number(element.dataset.gate);
    if ('bypass' in element.dataset) return '';
    return dragRefusal({...context,gate,spoolId:library.state?.gate_map?.spool_id?.[gate]});
  }
  const spoolDrag=createSpoolDrag({wall,library:card,aside:mode,scene,sourceOf:draggedSpool,refusal:refusedSpool,
    actionFor:(source,target)=>{
      const mmu=store.unitObjects.mmu || {};
      return dropAction(source,target,{mode:mmu.spoolman_support,connected:store.connected,enabled:mmu.enabled,
        loadedGate:mmu.filament_pos > 0 ? mmu.gate : -1,gateSpoolIds:mmu.gate_spool_id || library.state?.gate_map?.spool_id || [],gateStatus:mmu.gate_status || []});
    },
    ghost:source=>spoolGhostMarkup(source.spool,spoolStyle()),
    run:action=>action.commands.forEach(send)});
  card.addEventListener('click',event=>{ if (event.target.closest('.collapse-toggle')) setTimeout(()=>{ read(); redraw(); }); });
  setInterval(read,30000);
  return {place, probe, read, render, entries:()=>library.entries, dragging:()=>spoolDrag.active()};
}
