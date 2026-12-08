/*
 * Happy Hare Console
 * Spoolman library store
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The Spoolman library as the panel shows it: its spools, where each one is, and the filter applied
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// It is read through Moonraker, which passes on none of Spoolman's changes, so it is read again when the panel opens,
// when the gate map's spools change, when Moonraker says something of Spoolman, and now and then
import { defineStore } from 'pinia'
import { computed, ref, shallowRef, watch } from 'vue'
import { engine } from '../composables/useEngine'
import { useFrame } from '../composables/useFrame'
import { t } from '../core/i18n.ts'
import { libraryEntries, filterEntries, spoolsQuery } from '../core/spool-library.ts'
import { usePage } from './page'
import type { Frame } from '../composables/useFrame'
import type { Spool } from '../core/spool-library.ts'

// Moonraker's answer for Spoolman
interface Reply {
  error?: { message?: string; status_code?: number }
  response?: unknown
}
type Unit = NonNullable<Frame['unitInfo']>[number]

export const useLibrary = defineStore('library', () => {
  const page = usePage(),
    frame = useFrame()
  const available = ref(false),
    hostname = ref(''),
    error = ref(''),
    opened = ref(false)
  const spools = shallowRef<Spool[] | null>(null)
  const filter = ref(''),
    color = ref('')
  let reading = false

  async function probe() {
    available.value = false
    spools.value = null
    error.value = ''
    const { rpc } = engine()
    const [info, printer] = await Promise.all([
      rpc<{ components?: string[] }>('server.info').catch(() => null),
      rpc<{ hostname?: string }>('printer.info').catch(() => null),
    ])
    available.value = Boolean(info?.components?.includes('spoolman'))
    hostname.value = printer?.hostname || ''
    read()
  }
  async function read() {
    if (!available.value || page.offline || !opened.value || reading || !engine().store.socketOpen) return
    reading = true
    try {
      const { rpc } = engine()
      const status = await rpc<{ spoolman_connected?: boolean } | null>('server.spoolman.status')
      const reply = status?.spoolman_connected ? await rpc<Reply>('server.spoolman.proxy', spoolsQuery) : null
      error.value = !reply
        ? t('Library.NotConnected')
        : reply.error
          ? t('Library.Failed', { message: String(reply.error.message || reply.error.status_code) })
          : ''
      spools.value = reply && !reply.error && Array.isArray(reply.response) ? (reply.response as Spool[]) : []
    } catch (problem) {
      error.value = (problem as Error).message
      spools.value = []
    }
    reading = false
    engine().redraw()
  }
  setInterval(read, 30000)

  // Where the spools are, as the frame has it: the same object until a gate's spool or a unit's name changes
  let placed = { key: '', gateSpoolIds: [] as (number | undefined)[], units: [] as Unit[] }
  const where = computed(() => {
    const gateSpoolIds = frame.value?.state?.gate_map?.spool_id || [],
      units = frame.value?.unitInfo || []
    const key = `${gateSpoolIds.join(',')}|${units.map((unit) => unit.display_name).join(',')}`
    if (key !== placed.key) placed = { key, gateSpoolIds, units }
    return placed
  })
  const gates = computed(() => where.value.gateSpoolIds.join(','))
  // Read again shortly after: Happy Hare tells Spoolman of a gate's spool after the gate map has changed
  watch([gates, opened], () => {
    read()
    setTimeout(read, 3000)
  })

  const entries = computed(() => libraryEntries(spools.value, { ...where.value, hostname: hostname.value }))
  const shown = computed(() => filterEntries(entries.value, { text: filter.value, color: color.value }))
  // spoolman_support, as the printer has it
  const mode = computed<string | undefined>(() => frame.value?.spoolmanSupport)

  let active = () => false
  return {
    available,
    hostname,
    error,
    opened,
    spools,
    filter,
    color,
    probe,
    read,
    entries,
    shown,
    mode,
    dragging: () => active(),
    dragWith: (isActive: () => boolean) => {
      active = isActive
    },
  }
})
