/* Copyright (C) 2022-2026 Paul Morgan. GPLv3. */
// The Spoolman library: every spool Spoolman knows, in id order, and where each one is. Pure; the caller fetches the
// spools through Moonraker and puts the markup in the page.
import {DEFAULT_COLOR, escape} from './util.js';
import {spoolPercentage} from './scene-state.js';
import {renderSpool, translucent} from './spool.js';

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
      colored:Boolean(hex(filament.color_hex) || hex(filament.multi_color_hexes)),
      alpha:/^[0-9a-f]{8}$/i.test(filament.color_hex || '') ? filament.color_hex.slice(6).toLowerCase() : 'ff',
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
  add('Color',`#${translucent(entry.color,entry.alpha)}`); add('Temperature',entry.temperature,' °C');
  lines.push(Number.isFinite(entry.percent) ? `Weight: ${entry.remaining} of ${entry.initial} g (${Math.round(entry.percent)}%)` : 'Weight: unavailable');
  if (entry.place) lines.push(`In ${locatorLines(entry.place)[0]}, gate ${entry.place.gate}`);
  return lines.join('\n');
}

// The wall is seen from one angle, whatever the scene's spools are turned to
export const LIBRARY_VIEW_ANGLE=77*Math.PI/180;
// A spool's cell in the spool's own units: as wide as the spool, and ending at its foot so that it stands on the shelf
export const LIBRARY_CELL={x:-6,y:-19,width:22,height:36};
// How far apart the spools stand, in the same units: almost touching
export const LIBRARY_PITCH=22.5;

// How large the spools are drawn, in pixels to a unit, and how many stand on a shelf. A wall as wide as the page allows
// holds sixteen to a shelf. Narrower, they stay that size and fewer fit, down to ten; narrower still, ten are kept and
// the spools are drawn smaller
export function rackLayout(width, fullWidth, most=16, fewest=10) {
  const full=fullWidth/(most*LIBRARY_PITCH), unit=Math.min(full,width/(fewest*LIBRARY_PITCH));
  return {unit,perRow:Math.max(fewest,Math.min(most,Math.floor(width/(LIBRARY_PITCH*unit)+1e-6)))};
}

// One cell for each spool, on a shelf: the spool as the MMU draws it. The cell carries the spool's id for whatever is
// later done to it
export function spoolLibraryMarkup(entries, {style, realism}) {
  const viewAngle=LIBRARY_VIEW_ANGLE;
  return entries.map(entry=>{
    const [first,second]=locatorLines(entry.place);
    // A spool that is in an MMU is still drawn in its place, dim and without its percentage, under a badge saying where
    const drawing=renderSpool({idPrefix:`library-${entry.id}`,style,color:translucent(entry.color,entry.alpha),fillPercent:entry.percent ?? 100,
      showFillPercent:!entry.place && Number.isFinite(entry.percent),viewAngle,shadowStyle:realism ? 'blur' : 'crisp',windingLines:realism});
    const locator=entry.place ? `<span class="library-locator"><span>${escape(first)}</span><span>${escape(second)}</span></span>` : '';
    return `<figure class="library-spool${entry.place ? ' library-away' : ''}${entry.place && !entry.place.here ? ' library-elsewhere' : ''}" data-spool-id="${entry.id}" data-tooltip="${escape(libraryTooltip(entry))}">`
      +`<svg viewBox="${LIBRARY_CELL.x} ${LIBRARY_CELL.y} ${LIBRARY_CELL.width} ${LIBRARY_CELL.height}" aria-hidden="true">${drawing}</svg>${locator}<figcaption><span class="library-id">#${entry.id}</span><span class="library-material">${escape(entry.material)}</span></figcaption></figure>`;
  }).join('');
}

// The picture of a spool being carried between the rack and a gate
export function spoolGhostMarkup(entry, {style, realism}) {
  return `<svg viewBox="${LIBRARY_CELL.x} ${LIBRARY_CELL.y} ${LIBRARY_CELL.width} ${LIBRARY_CELL.height}" aria-hidden="true">${renderSpool({
    idPrefix:'spool-ghost',style,color:translucent(entry.color,entry.alpha),fillPercent:entry.percent ?? 100,showFillPercent:false,
    viewAngle:LIBRARY_VIEW_ANGLE,shadowStyle:realism ? 'blur' : 'crisp',windingLines:realism})}</svg>`;
}
