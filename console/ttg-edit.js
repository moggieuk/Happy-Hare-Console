/* Copyright (C) 2022-2026 Paul Morgan. GPLv3. */
// Editing the tool-to-gate map in its chart. A click on it begins: on a gate it picks the arrows that end there, on a
// tool or an arrow that one arrow; dragging a gate onto another takes the picked arrows with it. Edits are held until nothing has
// been done for a while, then sent together. What an edit means is in ttg-map.js; this follows the pointer.
import {mappedWith, ttgEditCommands, movedTools, ttgDrop} from './ttg-map.js';

const START_PX=5, SETTLE_MS=4000, BADGE='[data-part="ttg-tool"],[data-part="ttg-gate"]';
const NS='http://www.w3.org/2000/svg';

// `panel` is the card the chart is in: a press anywhere on it begins or keeps up the edit. `mapOf()` gives the
// printer's map; `editable()` whether it can be changed now; `redraw()` draws the chart again
// from state(); `run(commands)` sends them
export function createTtgEdit({svg, panel, mapOf, editable, redraw, run, idleMs=5000}) {
  let edits={}, selection=null, editing=false, timer=0, settle=0, pending=null, drag=null;

  const named=element=>element?.dataset.part === 'ttg-tool' ? {tool:Number(element.dataset.tool)}
    : element ? {gate:Number(element.dataset.gate)} : null;
  const badgeAt=(x,y)=>document.elementsFromPoint(x,y).map(element=>element.closest?.(BADGE)).find(element=>element && svg.contains(element)) || null;
  const inChart=(x,y)=>new DOMPoint(x,y).matrixTransform(svg.getScreenCTM().inverse());
  const rest=()=>{ clearTimeout(timer); clearTimeout(settle); timer=setTimeout(()=>finish(true),idleMs); };
  // What was sent stays drawn until the printer has had time to report it, so the chart does not jump back
  function leave(commands, held) {
    clearTimeout(timer); clearTimeout(settle);
    selection=null; editing=false; edits=held;
    if (Object.keys(held).length) settle=setTimeout(()=>{ if (!editing && !drag && !pending) { edits={}; redraw(); } },SETTLE_MS);
    redraw();
    if (commands.length) run(commands);
  }
  function finish(send) {
    const commands=send && editable() ? ttgEditCommands(mapOf(),edits) : [];
    leave(commands,commands.length ? edits : {});
  }
  // The chart is redrawn under the pointer, so the mark is put on whichever badge is there now
  function mark(target) {
    svg.querySelectorAll('.ttg-badge.drop').forEach(badge=>{ if (badge !== target) badge.classList.remove('drop'); });
    target?.classList.add('drop');
  }
  function follow(x,y) {
    const action=ttgDrop(drag.tools,named(badgeAt(x,y))?.gate,mappedWith(mapOf(),edits));
    const shown=JSON.stringify(drag.action) !== JSON.stringify(action);
    drag.action=action;
    // The arrows are drawn as the drop would leave them
    if (shown) redraw();
    mark(action ? badgeAt(x,y) : null);
    if (!drag.band.isConnected) svg.append(drag.band);
    const to=inChart(x,y);
    drag.band.setAttribute('d',`M ${drag.from.x} ${drag.from.y} L ${to.x} ${to.y}`);
  }
  function begin(x,y) {
    const {source,element}=pending, tools=movedTools(source.gate,mappedWith(mapOf(),edits),selection);
    pending=null;
    clearTimeout(timer); clearTimeout(settle);
    const box=element.getBoundingClientRect(), band=document.createElementNS(NS,'path');
    band.setAttribute('class','ttg-band');
    drag={tools,band,from:inChart(box.left+box.width/2,box.top+box.height/2),action:null};
    svg.classList.add('dragging');
    selection={tools,gate:source.gate}; editing=true;
    redraw();
    follow(x,y);
  }
  function end(act) {
    document.removeEventListener('pointermove',move);
    document.removeEventListener('pointerup',up);
    document.removeEventListener('pointercancel',cancel);
    if (pending) {
      // A press that did not move picks what it was on; one on the chart itself only begins the edit
      if (act) { selection=pending.source || selection; editing=true; rest(); redraw(); }
      pending=null;
      return;
    }
    if (!drag) return;
    const {action}=drag;
    mark(null);
    drag.band.remove();
    drag=null;
    svg.classList.remove('dragging');
    if (act && action) { edits={...edits,...action.edits}; selection=action.selection; }
    rest(); redraw();
    // The press that ends a drag is not a click on whatever it ended over
    const swallow=event=>{ event.stopPropagation(); event.preventDefault(); };
    document.addEventListener('click',swallow,{capture:true,once:true});
    setTimeout(()=>document.removeEventListener('click',swallow,{capture:true}));
  }
  function move(event) {
    if (drag) { follow(event.clientX,event.clientY); event.preventDefault(); return; }
    // Only a gate with arrows on it is dragged; a tool is picked
    if (pending && pending.source?.gate !== undefined && Math.hypot(event.clientX-pending.x,event.clientY-pending.y) >= START_PX
        && movedTools(pending.source.gate,mappedWith(mapOf(),edits),selection).length) begin(event.clientX,event.clientY);
  }
  const up=()=>end(true), cancel=()=>end(false);
  function down(event) {
    const element=event.target.closest?.(BADGE), arrow=event.target.closest?.('path[data-tool]');
    if (event.button !== 0 || drag || pending || event.target.closest?.('button') || !editable()) return;
    pending={source:element ? named(element) : arrow ? {tool:Number(arrow.dataset.tool)} : null,element,x:event.clientX,y:event.clientY};
    event.preventDefault();
    document.addEventListener('pointermove',move,{passive:false});
    document.addEventListener('pointerup',up);
    document.addEventListener('pointercancel',cancel);
  }
  panel.addEventListener('pointerdown',down);
  // A press anywhere else ends the edit, sending what was changed
  document.addEventListener('pointerdown',event=>{ if (editing && !drag && !pending && !panel.contains(event.target)) finish(true); },true);
  document.addEventListener('keydown',event=>{
    if (event.key !== 'Escape' || !(editing || drag || pending)) return;
    end(false);
    finish(false);
  });
  return {
    state:()=>({editing,edits:drag?.action ? {...edits,...drag.action.edits} : edits,selection:drag?.action?.selection || selection,
      edited:editing && ttgEditCommands(mapOf(),edits).length > 0}),
    // The map as it was before the edit, which goes on
    undo() { end(false); edits={}; selection=null; rest(); redraw(); },
    // Back to the map Happy Hare is configured with, whatever was being edited
    reset() { end(false); leave(editable() ? ['MMU_TTG_MAP RESET=1 QUIET=1'] : [],{}); },
  };
}
