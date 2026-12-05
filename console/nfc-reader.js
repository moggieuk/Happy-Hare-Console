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

// A spool ID waiting for the next gate loaded with no tag behind it (MMU_GATE_MAP NEXT_SPOOLID): it belongs to no
// unit, so the selected one shows it. Null where there is none, or a tag holds the pending
export function pendingSpool(nfc, now) {
  if (!nfc || nfc.pending || !(nfc.spool_id>0)) return null;
  const timeout=nfc.timeout>0 ? nfc.timeout : 20;
  const remaining=Number.isFinite(nfc.deadline) && Number.isFinite(now) ? Math.max(0,nfc.deadline-now) : null;
  return {uid:null,deepRead:null,spoolId:nfc.spool_id,remaining,fraction:remaining===null ? null : Math.min(1,remaining/timeout),
    expiring:remaining!==null && remaining<=Math.min(WARNING,timeout/2),onReader:null,td:Number.isFinite(nfc.td) ? nfc.td : null};
}

// Where a unit's row of markers goes, each with its text to its right. The row starts at `start` (just right of the
// selected unit's Bowden, else the unit's left end) and holds one marker per width given. It is kept within `min` to
// `max`, what is in view, and clear of `purge`, where the purge falls under the nozzle, by starting past it. Returns
// each marker's left edge.
export const ROW_GAP=10;
export const READER_PULSE_MS=1600;
export function rowPlace(start, widths, {min=-Infinity, max=Infinity, purge=null}={}) {
  const total=widths.reduce((sum,width)=>sum+width,0)+ROW_GAP*Math.max(0,widths.length-1);
  let x=Math.max(min,Math.min(start,max-total));
  if (purge && x<purge[1] && x+total>purge[0]) x=purge[1];
  return widths.map(width=>{ const at=x; x+=width+ROW_GAP; return at; });
}

// Everything known of the held tag. `spool` is the Spoolman library's entry for the spool it resolved to
export function readerTooltip(name, status, spool=null) {
  if (!status) return `Shared NFC reader ${name}\nNo tag held`;
  const lines=status.uid===null ? ['Spool waiting for the next gate loaded'] : [`Shared NFC reader ${name}`,`Tag: ${status.uid}`];
  if (status.deepRead!==null) lines.push(status.deepRead ? 'Read: tag memory (deep read)' : 'Read: uid only');
  if (status.onReader!==null && status.remaining!==null) lines.push(status.onReader ? 'Tag is on the reader' : 'Tag has been taken away');
  if (spool) lines.push(libraryTooltip(spool));
  else if (status.spoolId) lines.push(`Spool ID: ${status.spoolId}`);
  else if (status.remaining!==null) lines.push('Spool: not resolved');
  if (status.td!==null) lines.push(`TD: ${status.td}`);
  if (status.remaining!==null) lines.push(`Discarded in ${clock(status.remaining)} unless a gate is loaded`);
  else if (status.uid!==null) lines.push('On the reader');
  return lines.join('\n');
}

const detailOf=status=>status.uid===null ? `next spool ${status.spoolId}` : status.spoolId ? `Spool ${status.spoolId}` : status.deepRead ? 'deep read' : status.deepRead===false ? 'uid only' : '';
// The target keeps its place at the right, held or not; its text is to its left, clear of the countdown ring
const TARGET_INSET=6;
const textGap=status=>status ? RING+6 : 10;
// The time left over what was read, or the uid where Happy Hare reports neither
const timed=status=>status.remaining!==null || Boolean(detailOf(status));
const textWidth=status=>!status || status.remaining===null && timed(status) ? 19 : !timed(status) ? status.uid.length*6.4 : clock(status.remaining).length*6.2;
// What was read goes under the target and its text, ending level with the countdown ring
const DETAIL_DROP=17, detailEnd=RING-TARGET_INSET;
// The room the reader takes in the unit's footer: its text and then its target, or the line under them where longer
export const readerWidth=status=>Math.max(textWidth(status)+textGap(status)+TARGET_INSET,status ? detailOf(status).length*5.2-detailEnd : 0);

// The reader's text followed by its target, which ends at `right`, centered on `y`, and what was read under both.
// `phase` is the pulse rings' place in their period, null for none. A spool waiting with no tag is its countdown
// ring, around the target where the unit has a reader (`name`), with the time to its left and its name under them.
export function readerMarkup({name, unit, status, spool=null, right, y, phase=null}) {
  const text='var(--scene-text, #304c65)', muted='var(--scene-muted, #6e8190)', x=right-TARGET_INSET, end=x-textGap(status);
  const tagless=status?.uid===null;
  let svg=`<g data-part="${tagless ? 'next-spool' : 'nfc-reader'}" data-unit="${unit}" data-captured="${Boolean(status)}" data-tooltip="${escape(readerTooltip(name,status,spool))}" font-size="10">`;
  if (status && !tagless && phase!==null) svg += `<g data-part="nfc-reader-pulse" pointer-events="none">${PULSE_RINGS.map((color,index)=>{
    const {radius,opacity}=pulseRing(phase,index);
    return `<circle cx="${x}" cy="${y}" r="${(radius*1.3).toFixed(2)}" fill="none" stroke="${color}" stroke-width="1.4" opacity="${opacity.toFixed(2)}"/>`;
  }).join('')}</g>`;
  if (status?.fraction!==null && status?.fraction!==undefined) {
    // A dark edge under the arc keeps it distinct from the rings pulsing through it
    const color=status.expiring ? '#e8590c' : '#399b64';
    const arc=`cx="${x}" cy="${y}" r="${RING}" fill="none" stroke-dasharray="${(CIRCUMFERENCE*status.fraction).toFixed(2)} ${CIRCUMFERENCE.toFixed(2)}" transform="rotate(-90 ${x} ${y})"`;
    svg += `<circle data-part="nfc-reader-countdown-edge" ${arc} stroke="color-mix(in srgb, ${color}, black 60%)" stroke-width="5"/><circle data-part="nfc-reader-countdown" ${arc} stroke="${color}" stroke-width="3.2"/>`;
  }
  if (!tagless || name) svg += `<circle cx="${x}" cy="${y}" r="5" fill="#fff" stroke="#698394"/><circle cx="${x}" cy="${y}" r="2.2" fill="#c62828"/>`;
  svg += `<g text-anchor="end">`;
  if (!status) svg += `<text x="${end}" y="${y}" dominant-baseline="central" fill="${muted}">NFC</text>`;
  else if (!timed(status)) svg += `<text data-part="nfc-reader-uid" x="${end}" y="${y}" dominant-baseline="central" font-weight="600" fill="${text}">${escape(status.uid)}</text>`;
  else {
    const detail=detailOf(status), counting=status.remaining!==null;
    if (counting) svg += `<text data-part="nfc-reader-time" x="${end}" y="${y}" dominant-baseline="central" font-weight="600" fill="${status.expiring ? '#e8590c' : text}">${clock(status.remaining)}</text>`;
    else svg += `<text x="${end}" y="${y}" dominant-baseline="central" fill="${muted}">NFC</text>`;
    if (detail) svg += `<text data-part="nfc-reader-detail" x="${right+detailEnd}" y="${y+DETAIL_DROP}" dominant-baseline="central" font-size="9" fill="${muted}">${escape(detail)}</text>`;
  }
  return svg+'</g></g>';
}
