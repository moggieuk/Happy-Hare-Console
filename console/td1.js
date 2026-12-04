/* Copyright (C) 2022-2026 Paul Morgan. GPLv3. */
// The TD-1 scanner: one in a gate's filament path, drawn on the Bowden with the color last measured for that gate,
// and a unit's off-path scanner, drawn beside the unit with the reading it holds for the gate loaded next.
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

// A housing across the tube. Its lens, ringed by the spectrum, shows the color read: struck through when there is
// none, plain glass when `color` is not given
const LENS=5.6, SEGMENT=2*Math.PI*LENS/SPECTRUM.length;
function housing(x, y, angle=0, color) {
  const ring=SPECTRUM.map((shade,index)=>`<circle cx="${x}" cy="${y}" r="${LENS}" fill="none" stroke="${shade}" stroke-width="2" stroke-dasharray="${SEGMENT.toFixed(2)} 99" transform="rotate(${index*60} ${x} ${y})"/>`).join('');
  const lens=color===undefined ? `<circle cx="${x}" cy="${y}" r="4.4" fill="#e8eef2"/>`
    : color ? `<circle data-part="td1-lens" cx="${x}" cy="${y}" r="4.4" fill="#${color}"/>`
    : `<circle data-part="td1-lens" data-empty="true" cx="${x}" cy="${y}" r="4.4" fill="#1f2a33"/><path d="M${x-3} ${y+3} L${x+3} ${y-3}" stroke="#8fa3b1" stroke-width="1.2"/>`;
  return `<g${angle ? ` transform="rotate(${angle.toFixed(1)} ${x} ${y})"` : ''}><rect x="${x-14}" y="${y-9}" width="28" height="18" rx="4" fill="#34424e" stroke="#698394"/>${lens}${ring}</g>`;
}

// The scanner at (x, y) on the tube. `angle` turns the housing to follow a tube that is not upright. Where there is
// room beside the tube a swatch of the color and the label go on the `side` given; a gate's branch has none, so it
// shows the lens alone and `labelX` puts one label beside the row. `lit` is 0 to 1 as its gate is selected: a
// scanner on an unselected gate's branch is dimmed as that branch's sensors are.
export function td1Markup({x, y, side=-1, angle=0, scanner, lit=1, swatch=true, labelX=swatch ? x+34*side : null}) {
  let svg=`<g data-part="td1" data-gate="${scanner.gate}" data-shared="${scanner.shared}" data-tooltip="${escape(td1Tooltip(scanner))}" opacity="${((scanner.mode==='disabled' ? .45 : 1)*(.55+.45*lit)).toFixed(2)}" font-size="10">`;
  svg += housing(x,y,angle,scanner.color);
  if (swatch) svg += scanner.color
    ? `<rect data-part="td1-swatch" x="${x+23*side-5}" y="${y-5}" width="10" height="10" rx="2.5" fill="#${scanner.color}" stroke="#698394"/>`
    : `<rect data-part="td1-swatch" data-empty="true" x="${x+23*side-5}" y="${y-5}" width="10" height="10" rx="2.5" fill="none" stroke="#698394" stroke-dasharray="2 2"/>`;
  if (labelX!==null) svg += `<text x="${labelX}" y="${y}" dominant-baseline="central" text-anchor="${side>0 ? 'start' : 'end'}" fill="var(--scene-text, #456078)">TD-1</text>`;
  return svg+'</g>';
}

// The off-path scanner on its unit's row, its text on the `side` given. `td` is the reading waiting, if any
export const BENCH_ROOM=84;
// Where the row has no room its text would run back over what is busy there: it runs on to the right instead
const BENCH_TEXT=[14,60];
export function td1BenchPlace(place, busy=[]) {
  const [near,far]=BENCH_TEXT, covered=busy.some(([from,to])=>from<place.x-near && to>place.x-far);
  return place.side<0 && covered ? {...place,side:1} : place;
}
export function td1BenchTooltip(serial, td) {
  return `Off-path TD-1 scanner ${serial}\n${Number.isFinite(td) ? `TD ${td} waiting for the gate loaded next` : 'No reading waiting'}`;
}
export function td1BenchMarkup({serial, unit, td=null, x, y, side=1}) {
  const waiting=Number.isFinite(td), text=x+20*side;
  let svg=`<g data-part="td1-bench" data-unit="${unit}" data-waiting="${waiting}" data-tooltip="${escape(td1BenchTooltip(serial,td))}" font-size="10">${housing(x,y)}`;
  svg += `<g text-anchor="${side>0 ? 'start' : 'end'}" stroke="var(--scene-background, white)" stroke-width="3" stroke-linejoin="round" paint-order="stroke">`;
  svg += waiting
    ? `<text x="${text}" y="${y-6}" dominant-baseline="central" fill="var(--scene-muted, #6e8190)">TD-1</text><text data-part="td1-bench-td" x="${text}" y="${y+6}" dominant-baseline="central" font-weight="600" fill="var(--scene-text, #304c65)">TD ${td}</text>`
    : `<text x="${text}" y="${y}" dominant-baseline="central" fill="var(--scene-muted, #6e8190)">TD-1</text>`;
  return svg+'</g></g>';
}
