/* Copyright (C) 2022-2026 Paul Morgan. GPLv3. */
// The Spoolman library: every spool Spoolman knows, in id order, and where each one is. Pure; the caller fetches the
// spools through Moonraker and puts the markup in the page.
import {DEFAULT_COLOR, escape} from './util.js';
import {spoolPercentage} from './scene-state.js';
import {renderSpool} from './spool.js';

// Moonraker's pass-through to Spoolman: every spool that is not archived, in one reply
export const spoolsQuery={request_method:'GET',path:'/v1/spool',query:'sort=id:asc',use_v2_response:true};

// Spoolman keeps each extra field as a JSON-encoded string
export function extraValue(extra, key) {
  try { return JSON.parse(extra?.[key]); } catch { return undefined; }
}

const hex=value=>/^[0-9a-f]{6}/i.test(value || '') ? value.slice(0,6).toLowerCase() : null;

// Where a spool is. One in a gate of this printer is known from its gate map, which is current whatever Happy Hare has
// written to Spoolman; one in another printer's MMU only from the fields Happy Hare keeps on the spool
function placeOf(spool, {gateSpoolIds=[], units=[], hostname=''}) {
  const gate=gateSpoolIds.indexOf(spool.id);
  if (gate >= 0) return {here:true,unit:units.find(unit=>unit.gates?.includes(gate))?.display_name || 'MMU',gate};
  const printer=extraValue(spool.extra,'printer_name'), elsewhere=Number(extraValue(spool.extra,'mmu_gate_map'));
  return typeof printer === 'string' && printer && printer !== hostname && Number.isInteger(elsewhere) && elsewhere >= 0
    ? {here:false,printer,gate:elsewhere} : null;
}

export function libraryEntries(spools, where={}) {
  return [...spools || []].sort((a,b)=>a.id-b.id).map(spool=>{
    const filament=spool.filament || {}, material=filament.material || '';
    const initial=spool.initial_weight ?? filament.weight ?? null, remaining=spool.remaining_weight ?? null;
    return {id:spool.id,color:hex(filament.color_hex) || hex(filament.multi_color_hexes) || DEFAULT_COLOR,
      percent:spoolPercentage(initial,remaining),material,name:filament.name || '',vendor:filament.vendor?.name || '',
      temperature:filament.settings_extruder_temp ?? null,initial,remaining,
      place:placeOf(spool,where)};
  });
}

export const locatorLines=place=>place ? [place.here ? place.unit : place.printer,`Gate ${place.gate}`] : [];

export function libraryTooltip(entry) {
  const lines=[`Spool ID: ${entry.id}`];
  const add=(label,value,unit='')=>{ if (value !== '' && value !== null && value !== undefined) lines.push(`${label}: ${value}${unit}`); };
  add('Material',entry.material); add('Filament',entry.name); add('Vendor',entry.vendor);
  add('Color',`#${entry.color}`); add('Temperature',entry.temperature,' °C');
  lines.push(Number.isFinite(entry.percent) ? `Weight: ${entry.remaining} of ${entry.initial} g (${Math.round(entry.percent)}%)` : 'Weight: unavailable');
  if (entry.place) lines.push(`In ${locatorLines(entry.place)[0]}, gate ${entry.place.gate}`);
  return lines.join('\n');
}

// The wall is seen from one angle, whatever the scene's spools are turned to
export const LIBRARY_VIEW_ANGLE=65*Math.PI/180;

// One cell for each spool, on a shelf: the spool as the MMU draws it, or where it is missing an outline of it and
// where it has gone. The shelf's board hides the foot of each, as the MMU's does. The cell carries the spool's id for
// whatever is later done to it
export function spoolLibraryMarkup(entries, {style, realism}) {
  const viewAngle=LIBRARY_VIEW_ANGLE, width=16*Math.sin(viewAngle);
  return entries.map(entry=>{
    const [first,second]=locatorLines(entry.place);
    const drawing=entry.place
      ? `<g data-part="library-empty-place"><ellipse rx="${width.toFixed(1)}" ry="16" fill="none" stroke="#${entry.color}" stroke-width="1.2" stroke-dasharray="3 2.5"/>`
        +`<text text-anchor="middle" font-size="4.6"><tspan x="0" y="-1.5">${escape(first)}</tspan><tspan x="0" y="5.5">${escape(second)}</tspan></text></g>`
      : renderSpool({idPrefix:`library-${entry.id}`,style,color:entry.color,fillPercent:entry.percent ?? 100,showFillPercent:Number.isFinite(entry.percent),
        viewAngle,shadowStyle:realism ? 'blur' : 'crisp',windingLines:realism});
    return `<figure class="library-spool${entry.place ? ' library-away' : ''}" data-spool-id="${entry.id}" data-tooltip="${escape(libraryTooltip(entry))}">`
      +`<svg viewBox="-22 -19 44 32" aria-hidden="true">${drawing}</svg><figcaption><span class="library-id">#${entry.id}</span><span class="library-material">${escape(entry.material)}</span></figcaption></figure>`;
  }).join('');
}
