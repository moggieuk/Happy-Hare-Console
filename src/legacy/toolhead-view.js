// The Toolhead movement panel: the chart of where the toolhead is and has been, with its readout and notes.
import {keyPositions, heightMarks, toolheadMapChart, textScale, nameRoom, positionText, parkStatus, liveToolhead, trailStep, NO_TRAIL} from '../core/toolhead-map.js';
import {toolheadSource} from '../core/view-model.js';

// `redraw()` asks for another frame
export function createToolheadView({panel, map, readout, status, note}, {store, settings, redraw}) {
  let toolheadTrail=NO_TRAIL, toolheadShown='';
  // Where the printer says the toolhead is, added to the path it has taken
  function sample() {
    const status=liveToolhead(store.liveState.objects);
    if (status) toolheadTrail=trailStep(toolheadTrail,status.head,status.active);
  }
  // The names keep their size as the chart narrows, so it is drawn again at its new width
  new ResizeObserver(()=>redraw()).observe(map);
  function render(view) {
    const source=toolheadSource(store,view,toolheadTrail), corner=settings.get('originCorner');
    const zMarks=source ? heightMarks(source.macros) : [];
    // What it parked for is Happy Hare's to say, and a recording does not hold it
    const parked=source ? parkStatus(source.macros,store.viewMode==='live' ? source.operation : '',Number(view.state?.filament?.retracted_length) || 0) : '';
    const inputs=source && {limits:source.limits,origin:source.origin,markers:keyPositions(source.macros,source.limits),path:source.path,head:source.head,
      zMarks,flipX:corner.endsWith('right'),flipY:corner.startsWith('rear'),text:source ? Number(textScale(map.clientWidth,map.clientHeight,source.limits,nameRoom(zMarks)).toFixed(2)) : 1};
    const key=JSON.stringify([inputs,source?.note,parked]);
    if (key===toolheadShown) return;
    toolheadShown=key;
    panel.hidden=!source;
    if (!source) return;
    readout.textContent=positionText(source.head);
    status.textContent=parked;
    note.textContent=source.note || '';
    note.hidden=!source.note;
    const {viewBox,markup}=toolheadMapChart(inputs);
    map.setAttribute('viewBox',viewBox);
    map.style.setProperty('--thm-text',inputs.text);
    map.innerHTML=markup;
  }
  return {sample, render};
}
