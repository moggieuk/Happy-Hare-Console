/* Copyright (C) 2022-2026 Paul Morgan. GPLv3. */
// The TD-1 scanner: one in a gate's filament path, drawn on the Bowden with the color last measured for that gate,
// and a unit's off-path scanner, drawn beside the unit with the reading it holds for the gate loaded next. A lens
// shows the color read, and is dark and struck through where there is no reading.
import {escape} from './util.js';

const SPECTRUM=['#e5484d','#f5a524','#46a758','#3bb8d8','#3e63dd','#b658c4'];
const hex=value=>/^[0-9a-f]{6}$/i.test(String(value || '')) ? String(value).toLowerCase() : null;

// `state.td1` is the scene state's: {devices, colors, modes}, each by gate. Null for a gate with no scanner.
// `shared` is a scanner another gate of the unit also passes through: one in the shared Bowden.
export function td1Scanner(state, gate) {
  const devices=state.td1?.devices || [], serial=devices[gate];
  if (!serial) return null;
  const gates=state.unit_layouts?.find(layout=>layout.gates.includes(gate))?.gates || [];
  const td=state.gate_map?.td?.[gate];
  return {gate,serial,shared:gates.some(other=>other!==gate && devices[other]===serial),color:hex(state.td1.colors?.[gate]),
    td:Number.isFinite(td) ? td : null,mode:state.td1.modes?.[gate] || null};
}

const MODES={enabled:'Scans when asked',auto:'Scans on every load',disabled:'Disabled'};
export function td1Tooltip(scanner) {
  const lines=[`TD-1 scanner ${scanner.serial}`,scanner.shared ? `Shared Bowden · Gate ${scanner.gate}` : `Gate ${scanner.gate}`,
    scanner.color ? `Color: #${scanner.color}` : 'No reading'];
  if (scanner.td!==null) lines.push(`TD: ${scanner.td}`);
  if (MODES[scanner.mode]) lines.push(MODES[scanner.mode]);
  return lines.join('\n');
}

// A housing across the tube. Its lens shows the color read, dark and struck through when there is none. The
// spectrum rings it, clear of it by a band of the housing so the color stands apart
const LENS=6.4, SEGMENT=2*Math.PI*LENS/SPECTRUM.length;
function housing(x, y, angle=0, color) {
  const ring=SPECTRUM.map((shade,index)=>`<circle cx="${x}" cy="${y}" r="${LENS}" fill="none" stroke="${shade}" stroke-width="2" stroke-dasharray="${SEGMENT.toFixed(2)} 99" transform="rotate(${index*60} ${x} ${y})"/>`).join('');
  const lens=color ? `<circle data-part="td1-lens" cx="${x}" cy="${y}" r="4.2" fill="#${color}"/>`
    : `<circle data-part="td1-lens" data-empty="true" cx="${x}" cy="${y}" r="4.2" fill="#1f2a33"/><path d="M${x-3} ${y+3} L${x+3} ${y-3}" stroke="#8fa3b1" stroke-width="1.2"/>`;
  return `<g${angle ? ` transform="rotate(${angle.toFixed(1)} ${x} ${y})"` : ''}><rect x="${x-14}" y="${y-9}" width="28" height="18" rx="4" fill="#34424e" stroke="#698394"/>${lens}${ring}</g>`;
}

// The scanner at (x, y) on the tube. `angle` turns the housing to follow a tube that is not upright. Where there is
// room beside the tube its name goes on the `side` given; a gate's branch has none (`label` false), so it shows the
// lens alone. `lit` is 0 to 1 as its gate is selected: a
// scanner on an unselected gate's branch is dimmed as that branch's sensors are.
export function td1Markup({x, y, side=-1, angle=0, scanner, lit=1, label=true, labelX=label ? x+20*side : null}) {
  let svg=`<g data-part="td1" data-gate="${scanner.gate}" data-shared="${scanner.shared}" data-tooltip="${escape(td1Tooltip(scanner))}" opacity="${((scanner.mode==='disabled' ? .45 : 1)*(.55+.45*lit)).toFixed(2)}" font-size="10">`;
  svg += housing(x,y,angle,scanner.color);
  if (labelX!==null) svg += `<text x="${labelX}" y="${y}" dominant-baseline="central" text-anchor="${side>0 ? 'start' : 'end'}" fill="var(--scene-text, #456078)">TD-1</text>`;
  return svg+'</g>';
}

// The off-path scanner beside the Bowden. Its lens shows the color of the reading waiting (`reading`: {td, color,
// scan_time}), if any, with the TD in small type underneath; its name is at `labelX`, across the tube, and left out
// (null) where a scanner on the Bowden is named there
function td1Pending(reading) {
  return Number.isFinite(reading?.td) ? {td:reading.td,color:hex(reading.color),scan_time:reading.scan_time ?? null} : null;
}
const clock=stamp=>{
  const when=new Date(stamp);
  return Number.isNaN(when.getTime()) ? null : when.toLocaleTimeString('en-GB');
};
export function td1BenchTooltip(serial, reading) {
  const held=td1Pending(reading), lines=[`Off-path TD-1 scanner ${serial}`];
  if (!held) return [...lines,'No reading waiting'].join('\n');
  if (held.color) lines.push(`Color: #${held.color}`);
  lines.push(`TD: ${held.td}`);
  const scanned=held.scan_time ? clock(held.scan_time) : null;
  if (scanned) lines.push(`Scanned at ${scanned}`);
  return [...lines,'Waiting for the gate loaded next'].join('\n');
}
export function td1BenchMarkup({serial, unit, reading=null, x, y, side=-1, labelX=null}) {
  const held=td1Pending(reading);
  let svg=`<g data-part="td1-bench" data-unit="${unit}" data-waiting="${Boolean(held)}" data-tooltip="${escape(td1BenchTooltip(serial,reading))}" font-size="10">${housing(x,y,0,held?.color)}`;
  svg += `<g stroke="var(--scene-background, white)" stroke-width="3" stroke-linejoin="round" paint-order="stroke">`;
  if (labelX!==null) svg += `<text x="${labelX}" y="${y}" dominant-baseline="central" fill="var(--scene-text, #456078)">TD-1</text>`;
  if (held) svg += `<text data-part="td1-bench-td" x="${x}" y="${y+16}" text-anchor="middle" dominant-baseline="central" font-size="8" font-weight="600" fill="var(--scene-text, #304c65)">TD ${held.td}</text>`;
  return svg+'</g></g>';
}
