/*
 * Happy Hare Console
 * Shared NFC reader
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: A unit's shared NFC reader: what it holds and how it is drawn beside the unit
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// A tag shown to it is kept for the gate loaded next, until Happy Hare's pending timer runs out. A reading from the
// unit's off-path TD-1 scanner waits on the same timer and is drawn with it.
import { finite } from '../core/util.ts'
import { t } from '../core/i18n.ts'
import { PULSE_RINGS, pulseRing } from './spool.ts'
import { clock } from '../core/pause-status.ts'
import { libraryTooltip } from '../core/spool-library.ts'
import { td1Reading } from './td1.ts'
import type { Reading } from './td1.ts'
import type { LibraryEntry } from '../core/spool-library.ts'

const WARNING = 5 // Seconds, as Happy Hare's LED warning: never more than half the wait
const RING = 9,
  CIRCUMFERENCE = 2 * Math.PI * RING

// `nfc` is the scene state's: {pending, spool_id, deadline, timeout, readers, td1, driver}. `unit` is the unit's index and name.
// Null unless this unit's reader holds a tag. An older Happy Hare publishes no pending tag, only what is on the
// reader now, so that shows with no countdown.
export interface Nfc {
  pending?: { unit?: number | string; uid?: unknown; deep_read?: unknown } | null
  spool_id?: number | null
  deadline?: number | null
  timeout?: number | null
  readers?: { unit?: number | string; shared?: { present?: unknown; uid?: unknown } }[] | null
  td1?: { td?: unknown; color?: unknown } | null
  driver?: string | null
}
export interface ReaderStatus {
  uid: string | null
  deepRead: boolean | null
  spoolId: number | null
  remaining: number | null
  fraction: number | null
  expiring: boolean
  onReader: boolean | null
  td1: Reading | null
  driver: 'td1' | 'nfc'
}
type Held = ReaderStatus | null | undefined
type Name = string | null | undefined
const spoolId = (nfc: Nfc) => ((nfc.spool_id ?? 0) > 0 ? (nfc.spool_id as number) : null)
const timeoutOf = (nfc: Nfc) => ((nfc.timeout ?? 0) > 0 ? (nfc.timeout as number) : 20)
const remainingAt = (nfc: Nfc, now: number | null | undefined) =>
  finite(nfc.deadline) && finite(now) ? Math.max(0, nfc.deadline - now) : null
export function readerStatus(
  nfc: Nfc | null | undefined,
  unit: number,
  name: Name,
  now: number | null | undefined,
): ReaderStatus | null {
  if (!nfc) return null
  const shared = (nfc.readers || []).find((reader) => reader.unit === unit || reader.unit === name)?.shared
  if (nfc.pending === undefined)
    return shared?.present && shared.uid
      ? {
          uid: String(shared.uid),
          deepRead: null,
          spoolId: null,
          remaining: null,
          fraction: null,
          expiring: false,
          onReader: true,
          td1: null,
          driver: 'nfc',
        }
      : null
  if (!nfc.pending || nfc.pending.unit !== unit) return null
  const timeout = timeoutOf(nfc)
  const remaining = remainingAt(nfc, now)
  return {
    uid: String(nfc.pending.uid),
    deepRead: Boolean(nfc.pending.deep_read),
    spoolId: spoolId(nfc),
    remaining,
    fraction: remaining === null ? null : Math.min(1, remaining / timeout),
    expiring: remaining !== null && remaining <= Math.min(WARNING, timeout / 2),
    // Whether the tag is still on the reader, where the reader says, and a TD-1 reading waiting with it
    onReader: shared ? Boolean(shared.present) && String(shared.uid) === String(nfc.pending.uid) : null,
    ...waiting(nfc),
  }
}
// The TD-1 reading waiting, and which of it and the tag or spool set the timer going: that one is drawn in the
// countdown ring
const waiting = (nfc: Nfc): Pick<ReaderStatus, 'td1' | 'driver'> => {
  const td1 = td1Reading(nfc.td1)
  return { td1, driver: td1 && (nfc.driver === 'td1' || (!nfc.pending && !spoolId(nfc))) ? 'td1' : 'nfc' }
}

// A spool ID (MMU_GATE_MAP NEXT_SPOOLID) or a TD-1 reading waiting for the next gate loaded with no tag behind it:
// it belongs to no unit, so the selected one shows it. Null where there is neither, or a tag holds the pending
export function pendingSpool(nfc: Nfc | null | undefined, now: number | null | undefined): ReaderStatus | null {
  if (!nfc || nfc.pending || (!spoolId(nfc) && !td1Reading(nfc.td1))) return null
  const timeout = timeoutOf(nfc)
  const remaining = remainingAt(nfc, now)
  return {
    uid: null,
    deepRead: null,
    spoolId: spoolId(nfc),
    remaining,
    fraction: remaining === null ? null : Math.min(1, remaining / timeout),
    expiring: remaining !== null && remaining <= Math.min(WARNING, timeout / 2),
    onReader: null,
    ...waiting(nfc),
  }
}

export const READER_PULSE_MS = 1600

// Everything known of what is held. `spool` is the Spoolman library's entry for the spool the tag resolved to;
// `scanner` is the unit's off-path TD-1 scanner, shown idle where the unit has no reader
export function readerTooltip(name: Name, status: Held, spool: LibraryEntry | null = null, scanner: Name = null) {
  if (!status)
    return name
      ? `${t('Scene.Nfc.Reader', { name })}\n${t('Scene.Nfc.NoTag')}`
      : `${t('Scene.Td1.OffPath', { name: String(scanner) })}\n${t('Scene.Td1.NoReadingWaiting')}`
  const lines =
    status.uid !== null
      ? [t('Scene.Nfc.Reader', { name: String(name) }), t('Scene.Nfc.Tag', { uid: status.uid })]
      : [status.spoolId ? t('Scene.Nfc.SpoolWaiting') : t('Scene.Nfc.Td1Waiting')]
  if (status.deepRead !== null) lines.push(status.deepRead ? t('Scene.Nfc.DeepRead') : t('Scene.Nfc.UidOnly'))
  if (status.onReader !== null && status.remaining !== null)
    lines.push(status.onReader ? t('Scene.Nfc.TagPresent') : t('Scene.Nfc.TagTaken'))
  if (spool) lines.push(libraryTooltip(spool))
  else if (status.spoolId) lines.push(t('Scene.Nfc.SpoolId', { id: status.spoolId }))
  else if (status.remaining !== null && status.uid !== null) lines.push(t('Scene.Nfc.NotResolved'))
  if (status.td1)
    lines.push(
      status.td1.color
        ? t('Scene.Nfc.Td1Color', { td: status.td1.td, color: status.td1.color })
        : t('Scene.Nfc.Td1', { td: status.td1.td }),
    )
  if (status.remaining !== null) lines.push(t('Scene.Nfc.Discarded', { time: clock(status.remaining) }))
  else if (status.uid !== null) lines.push(t('Scene.Nfc.OnReader'))
  return lines.join('\n')
}

const detailOf = (status: ReaderStatus) =>
  [
    status.uid === null
      ? status.spoolId
        ? t('Scene.Nfc.NextSpool', { id: status.spoolId })
        : ''
      : status.spoolId
        ? t('Scene.Nfc.Spool', { id: status.spoolId })
        : status.deepRead
          ? t('Scene.Nfc.DeepReadShort')
          : status.deepRead === false
            ? t('Scene.Nfc.UidOnlyShort')
            : '',
    status.td1 ? t('Scene.Td1.Value', { td: status.td1.td }) : '',
  ]
    .filter(Boolean)
    .join(' · ')
// The target keeps its place at the right, held or not; its text is to its left, clear of the countdown ring and
// of the one of the tag and the TD-1 reading that is not in it
const TARGET_INSET = 6,
  BESIDE = 15
// Whether the reader's target is drawn: for a tag, and for a spool waiting where the unit has a reader
const targeted = (status: ReaderStatus, name: Name) => status.uid !== null || Boolean(status.spoolId && name)
const beside = (status: ReaderStatus, name: Name) =>
  Boolean(status.td1) && (status.driver === 'td1' ? targeted(status, name) : true)
const textGap = (status: Held, name: Name) => (status ? RING + 6 + (beside(status, name) ? BESIDE : 0) : 10)
// The time left over what was read, or the uid where Happy Hare reports neither
const timed = (status: ReaderStatus) => status.remaining !== null || Boolean(detailOf(status))
const textWidth = (status: Held, name: Name) =>
  !status
    ? name
      ? 19
      : 25
    : status.remaining === null && timed(status)
      ? 19
      : !timed(status)
        ? (status.uid ?? '').length * 6.4
        : clock(status.remaining ?? 0).length * 6.2
// What was read goes under the target and its text, ending level with the countdown ring
const DETAIL_DROP = 17,
  detailEnd = RING - TARGET_INSET
// The room the reader takes in the unit's footer: its text and then its target, or the line under them where longer
// `name` is the unit's reader, if it has one
export const readerWidth = (status: Held, name: Name) =>
  Math.max(
    textWidth(status, name) + textGap(status, name) + TARGET_INSET,
    status ? detailOf(status).length * 5.2 - detailEnd : 0,
  )

const LENS_SCALE = 0.78
// What the reader is drawn from: its text followed by its target, which ends at `right`, centered on `y`, and what was read under both.
// `phase` is the pulse rings' place in their period, null for none. Whatever waits is in its countdown ring: the
// target for a tag, or for a spool where the unit has a reader (`name`), and the TD-1 lens for a reading, with the
// time to its left and what it is under them. Where both wait, the one that set the timer going is in the ring and
// the other is beside it. A unit with an off-path scanner (`scanner`) and no reader shows its empty lens when idle.
export function readerDrawing({
  name,
  scanner = null,
  unit,
  status,
  spool = null,
  right,
  y,
  phase = null,
}: {
  name?: Name
  scanner?: Name
  unit: number | string
  status: Held
  spool?: LibraryEntry | null
  right: number
  y: number
  phase?: number | null
}) {
  const text = 'var(--scene-text, #304c65)',
    muted = 'var(--scene-muted, #6e8190)',
    x = right - TARGET_INSET,
    end = x - textGap(status, name)
  const tagless = status?.uid === null,
    byLens = status?.driver === 'td1',
    next = x - RING - BESIDE + 6
  let arc = null
  if (status?.fraction !== null && status?.fraction !== undefined) {
    // A dark edge under the arc keeps it distinct from the rings pulsing through it
    arc = {
      color: status.expiring ? '#e8590c' : '#399b64',
      dash: `${(CIRCUMFERENCE * status.fraction).toFixed(2)} ${CIRCUMFERENCE.toFixed(2)}`,
      turn: `rotate(-90 ${x} ${y})`,
    }
  }
  let target: number | null = null,
    lens: number | null = null
  if (!status) {
    if (name) target = x
    else lens = x
  } else {
    if (targeted(status, name)) target = byLens ? next : x
    if (status.td1) lens = byLens ? x : next
  }
  const labels: { part?: string; x: number; y: number; weight?: string; size?: string; fill: string; text: string }[] =
    []
  if (!status) labels.push({ x: end, y, fill: muted, text: name ? 'NFC' : 'TD-1' })
  else if (!timed(status))
    labels.push({ part: 'nfc-reader-uid', x: end, y, weight: '600', fill: text, text: status.uid ?? '' })
  else {
    const detail = detailOf(status)
    if (status.remaining !== null)
      labels.push({
        part: 'nfc-reader-time',
        x: end,
        y,
        weight: '600',
        fill: status.expiring ? '#e8590c' : text,
        text: clock(status.remaining ?? 0),
      })
    else labels.push({ x: end, y, fill: muted, text: 'NFC' })
    if (detail)
      labels.push({
        part: 'nfc-reader-detail',
        x: right + detailEnd,
        y: y + DETAIL_DROP,
        size: '9',
        fill: muted,
        text: detail,
      })
  }
  return {
    part: !status && !name ? 'td1-reader' : tagless ? (status?.spoolId ? 'next-spool' : 'td1-pending') : 'nfc-reader',
    unit,
    captured: Boolean(status),
    tooltip: readerTooltip(name, status, spool, scanner),
    x,
    y,
    pulse:
      status && !tagless && !byLens && phase !== null
        ? PULSE_RINGS.map((color, index) => {
            const { radius, opacity } = pulseRing(phase, index)
            return { color, radius: (radius * 1.3).toFixed(2), opacity: opacity.toFixed(2) }
          })
        : null,
    arc,
    ring: RING,
    target,
    lens: lens === null ? null : { x: lens, color: status?.td1?.color ?? null, scale: LENS_SCALE },
    labels,
  }
}
