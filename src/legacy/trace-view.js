// The Telemetry view's trace: a row for each step, the toolchange marks on its timeline, and the step shown kept in sight.
import {timelineMarkers, orderedSteps, isInternalUpdate} from '../core/steps.js';
import {changeRows, traceText, toolheadText, configurationLabel} from '../core/trace-text.js';
import {syncChildren, timelineTicks} from './dom.js';
import {statusRow} from './status-capture.js';

// What a trace row shows, as one string: a row is rebuilt only when this changes
function traceRowKey(e, showDetails, compressed) {
  return [showDetails, compressed && e.fast_bowden, traceText(e), e.label || e.telemetry?.start?.label, e.origin,
    Boolean(e.telemetry?.outcome), (e.changes || []).map(c=>`${c.name}=${JSON.stringify(c.after)}`).join()].join('|');
}
// One step's row. `select` is called when it is chosen
export function traceRow(e, {showDetails, records, expanded, compressed, select}) {
  const internal = isInternalUpdate(e);
  const row = document.createElement(internal ? 'details' : 'div');
  row.dataset.seq = e.seq;
  const b = document.createElement(internal ? 'summary' : 'button');
  if (!internal) { row.className='trace-event'; row.append(b); }
  if (internal) { row.className = 'trace-internal'; row.open = expanded.has(String(e.seq)); }
  const [sequence, time, type, ...detail] = traceText(e).split(' · ');
  const pill = document.createElement('span');
  pill.className = 'trace-type';
  pill.dataset.type = internal ? 'internal' : type;
  pill.textContent = internal ? 'internal' : type;
  b.append(`${sequence} · ${time} · `, pill);
  const reason = e.label || e.telemetry?.start?.label;
  // A move is headed by its reason or its G-code, with what it did on the lines below
  if ((e.kind === 'movement' || e.kind === 'toolhead') && reason) {
    const heading = document.createElement('strong');
    heading.textContent = reason;
    const details = document.createElement('span');
    details.className = 'trace-details';
    details.textContent = detail.join(' · ');
    b.append(' · ', heading, details);
    // Where a move that also extruded took the toolhead, on a line of its own
    if (e.kind === 'movement' && e.toolhead) {
      const path = document.createElement('span');
      path.className = 'trace-toolhead';
      path.textContent = toolheadText(e.toolhead);
      b.append(path);
    }
  } else if (internal) {
    const name = e.telemetry?.event;
    b.append(' · ' + (name && name !== 'state_delta' ? name.replaceAll('_',' ') : 'State update'));
    // A state update is listed as the status subscription lists one; anything else is shown as recorded
    const details = document.createElement(e.telemetry?.changes ? 'div' : 'pre');
    if (e.telemetry?.changes) {
      details.className='capture-body trace-changes';
      details.append(...changeRows(e.telemetry.changes).map(([heading,fields])=>statusRow(heading,fields)));
    } else details.textContent = JSON.stringify(e.telemetry || e.state, null, 2);
    row.append(b, details);
  } else b.append(` · ${detail.join(' · ')}`);
  // Detailed provenance stays in the tooltip.
  b.dataset.tooltip = [e.origin,
    e.fast_bowden && compressed ? 'Compressed Bowden playback' : '',
    ...(e.changes || []).map(c => `${configurationLabel(c.name)}: ${JSON.stringify(c.before)} → ${JSON.stringify(c.after)}`)]
    .filter(Boolean).join(' · ');
  if (!internal) {
    b.onclick = () => select(e);
    if (showDetails) {
      const details=document.createElement('details'), summary=document.createElement('summary'), payload=document.createElement('pre');
      details.className='trace-telemetry'; details.dataset.seq=e.seq;
      details.open=expanded.has(String(e.seq));
      summary.textContent='Telemetry details';
      const telemetry=e.kind === 'movement' ? {
        start:records.get(e.telemetry?.start?.sequence) || e.telemetry?.start,
        outcome:records.get(e.telemetry?.outcome?.sequence) || e.telemetry?.outcome
      } : records.get(e.seq) || e.telemetry || e.changes || {event:e.kind,label:e.label};
      // A state update is listed as the status subscription lists one
      if (Array.isArray(telemetry.changes) && telemetry.changes.every(change=>Array.isArray(change.path))) {
        const changes=document.createElement('div');
        changes.className='capture-body trace-changes';
        changes.append(...changeRows(telemetry.changes).map(([heading,fields])=>statusRow(heading,fields)));
        details.append(summary,changes);
      } else {
        payload.textContent=JSON.stringify(telemetry,null,2);
        details.append(summary,payload);
      }
      row.append(details);
    }
  }
  return row;
}

// `list` holds the rows, `ticks` the timeline's marks and `details` is the box that asks for every record;
// `seek(index)` shows a step
export function createTraceView({list, ticks, details}, {store, settings, seek}) {
  let traceRows=new Map();
  const select=e=>seek(store.events.findIndex(item => item.seq === e.seq));
  // The step shown is marked, and scrolled to if it is out of sight
  function follow() {
    const view = list, index = store.currentIndex;
    const sequence = store.events[index]?.seq;
    for (const row of view.children) {
      const selected = Number(row.dataset.seq) === sequence;
      row.classList.toggle('selected', selected);
      if (selected) row.setAttribute('aria-current', 'step');
      else row.removeAttribute('aria-current');
    }
    const row = [...view.children].find(row => Number(row.dataset.seq) === sequence);
    if (row) {
      const box = row.getBoundingClientRect(), bounds = view.getBoundingClientRect();
      if (box.top < bounds.top) view.scrollTop -= bounds.top - box.top;
      else if (box.bottom > bounds.bottom) view.scrollTop += box.bottom - bounds.bottom;
    }
  }
  function render() {
    const markers=timelineMarkers(store.events);
    ticks.closest('.timeline-control').classList.toggle('has-labels',markers.some(marker=>marker.label));
    ticks.replaceChildren(...timelineTicks(markers,store.events.length-1));
    const view = list,
      scroll = view.scrollTop;
    const expanded = new Set([...view.querySelectorAll('details[open]')].map(row=>row.dataset.seq));
    const showDetails=details.checked, compressed=settings.get('bowdenSpeed') > 1;
    const records=new Map(showDetails ? store.sourceRecords.map(record=>[record.sequence,record]) : []);
    // Most steps are unchanged from one batch to the next: keep their rows and build only new or changed ones
    const rows=new Map();
    for (const e of showDetails ? orderedSteps(store.rawEvents) : store.events) {
      const key=traceRowKey(e, showDetails, compressed), kept=traceRows.get(e.seq);
      rows.set(e.seq, kept?.key===key ? kept : {key, row:traceRow(e, {showDetails, records, expanded, compressed, select})});
    }
    traceRows=rows;
    syncChildren(view, [...rows.values()].map(entry=>entry.row));
    view.scrollTop = scroll;
    follow();
  }
  details.onchange = render;
  return {render, follow};
}
