/* Copyright (C) 2022-2026 Paul Morgan. GPLv3. */
// A unit's shared NFC reader: what it holds and how it is drawn beside the unit. A tag shown to it is kept for the
// gate loaded next, until Happy Hare's pending timer runs out.
import {escape} from './util.js';
import {PULSE_RINGS, pulseRing} from './spool.js';
import {clock} from './pause-status.js';
import {libraryTooltip} from './spool-library.js';

const WARNING=5;   // Seconds, as Happy Hare's LED warning: never more than half the wait
const RING=9, CIRCUMFERENCE=2*Math.PI*RING;

// `nfc` is the scene state's: {pending, spool_id, deadline, timeout, readers}. `unit` is the unit's index and name.
// Null unless this unit's reader holds a tag. An older Happy Hare publishes no pending tag, only what is on the
// reader now, so that shows with no countdown.
export function readerStatus(nfc, unit, name, now) {
  if (!nfc) return null;
  const shared=(nfc.readers || []).find(reader=>reader.unit===unit || reader.unit===name)?.shared;
  if (nfc.pending===undefined)
    return shared?.present && shared.uid ? {uid:String(shared.uid),deepRead:null,spoolId:null,remaining:null,fraction:null,expiring:false,onReader:true,td:null} : null;
  if (!nfc.pending || nfc.pending.unit!==unit) return null;
  const timeout=nfc.timeout>0 ? nfc.timeout : 20;
  const remaining=Number.isFinite(nfc.deadline) && Number.isFinite(now) ? Math.max(0,nfc.deadline-now) : null;
  return {uid:String(nfc.pending.uid),deepRead:Boolean(nfc.pending.deep_read),spoolId:nfc.spool_id>0 ? nfc.spool_id : null,remaining,
    fraction:remaining===null ? null : Math.min(1,remaining/timeout),
    expiring:remaining!==null && remaining<=Math.min(WARNING,timeout/2),
    // Whether the tag is still on the reader, where the reader says, and a TD-1 reading waiting with it
    onReader:shared ? Boolean(shared.present) && String(shared.uid)===String(nfc.pending.uid) : null,
    td:Number.isFinite(nfc.td) ? nfc.td : null};
}

// Where the reader goes on its row. `busy` lists the spans of x it must keep out of: the selected gate's filament and
// sensors, and the purge under the nozzle. It takes the unit's left end when that is free, else the free stretch
// furthest right: its text runs back from that stretch's end, or on past the unit's right edge, as far as `limit`,
// when the room is out there. `side` is where the text runs to, `room` the width the marker and its text need.
export const READER_ROOM=120;
export const READER_PULSE_MS=1600;
export function readerPlace(left, right, busy=[], limit=right, room=READER_ROOM) {
  let free=[[left,Math.max(right,limit)]];
  for (const [from,to] of busy) free=free.flatMap(([a,b])=>to<=a || from>=b ? [[a,b]] : [[a,from],[to,b]]).filter(([a,b])=>b>a);
  const width=([a,b])=>b-a, roomy=free.filter(span=>width(span)>=room);
  if (roomy.some(([a])=>a===left)) return {x:left+16,side:1};
  for (const [a,b] of roomy.reverse()) {
    if (Math.min(b,right)-a>=room) return {x:Math.min(b,right)-16,side:-1};
    if (a<=right-18) return {x:Math.min(Math.max(a,right-28),b-room)+12,side:1};
  }
  // Nowhere has room: the widest stretch inside the unit
  const [a,b]=free.map(([a,b])=>[a,Math.min(b,right)]).filter(([a,b])=>b>a).sort((a,b)=>width(b)-width(a))[0] || [left,right];
  return a===left ? {x:left+16,side:1} : {x:b-16,side:-1};
}

// Everything known of the held tag. `spool` is the Spoolman library's entry for the spool it resolved to
export function readerTooltip(name, status, spool=null) {
  if (!status) return `Shared NFC reader ${name}\nNo tag held`;
  const lines=[`Shared NFC reader ${name}`,`Tag: ${status.uid}`];
  if (status.deepRead!==null) lines.push(status.deepRead ? 'Read: tag memory (deep read)' : 'Read: uid only');
  if (status.onReader!==null && status.remaining!==null) lines.push(status.onReader ? 'Tag is on the reader' : 'Tag has been taken away');
  if (spool) lines.push(libraryTooltip(spool));
  else if (status.spoolId) lines.push(`Spool ID: ${status.spoolId}`);
  else if (status.remaining!==null) lines.push('Spool: not resolved');
  if (status.td!==null) lines.push(`TD: ${status.td}`);
  lines.push(status.remaining===null ? 'On the reader' : `Discarded in ${clock(status.remaining)} unless a gate is loaded`);
  return lines.join('\n');
}

// The target at (x, y) with its text to the right. `phase` is the pulse rings' place in their period, null for none.
export function readerMarkup({name, unit, status, spool=null, x, y, side=1, phase=null}) {
  const text='var(--scene-text, #304c65)', muted='var(--scene-muted, #6e8190)';
  let svg=`<g data-part="nfc-reader" data-unit="${unit}" data-captured="${Boolean(status)}" data-tooltip="${escape(readerTooltip(name,status,spool))}" font-size="10">`;
  if (status && phase!==null) svg += `<g data-part="nfc-reader-pulse" pointer-events="none">${PULSE_RINGS.map((color,index)=>{
    const {radius,opacity}=pulseRing(phase,index);
    return `<circle cx="${x}" cy="${y}" r="${(radius*1.7).toFixed(2)}" fill="none" stroke="${color}" stroke-width="1.4" opacity="${opacity.toFixed(2)}"/>`;
  }).join('')}</g>`;
  if (status?.fraction!==null && status?.fraction!==undefined) {
    // A dark edge under the arc keeps it distinct from the rings pulsing through it
    const color=status.expiring ? '#e8590c' : '#399b64';
    const arc=`cx="${x}" cy="${y}" r="${RING}" fill="none" stroke-dasharray="${(CIRCUMFERENCE*status.fraction).toFixed(2)} ${CIRCUMFERENCE.toFixed(2)}" transform="rotate(-90 ${x} ${y})"`;
    svg += `<circle data-part="nfc-reader-countdown-edge" ${arc} stroke="color-mix(in srgb, ${color}, black 60%)" stroke-width="5"/><circle data-part="nfc-reader-countdown" ${arc} stroke="${color}" stroke-width="3.2"/>`;
  }
  svg += `<circle cx="${x}" cy="${y}" r="5" fill="#fff" stroke="#698394"/><circle cx="${x}" cy="${y}" r="2.2" fill="${status ? '#c62828' : '#9ba5ae'}"/>`;
  const left=x+15*side;
  // A halo keeps the text legible where a narrow unit leaves it over the other gates' lanes
  svg += `<g text-anchor="${side>0 ? 'start' : 'end'}" stroke="var(--scene-background, white)" stroke-width="3" stroke-linejoin="round" paint-order="stroke">`;
  if (!status) svg += `<text x="${left}" y="${y}" dominant-baseline="central" fill="${muted}">NFC</text>`;
  else {
    const detail=status.spoolId ? `Spool ${status.spoolId}` : status.deepRead ? 'deep read' : status.deepRead===false ? 'uid only' : '';
    svg += `<text data-part="nfc-reader-uid" x="${left}" y="${y-6}" dominant-baseline="central" font-weight="600" fill="${text}">${escape(status.uid)}</text>`;
    svg += `<text x="${left}" y="${y+6}" dominant-baseline="central" fill="${muted}">`;
    if (status.remaining!==null) svg += `<tspan data-part="nfc-reader-time" font-weight="600" fill="${status.expiring ? '#e8590c' : text}">${clock(status.remaining)}</tspan>`;
    if (detail) svg += `<tspan data-part="nfc-reader-detail"${status.remaining!==null ? ' dx="6"' : ''}>${escape(detail)}</tspan>`;
    svg += '</text>';
  }
  return svg+'</g></g>';
}
