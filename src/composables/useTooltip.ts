/*
 * Happy Hare Console
 * Tooltip overlay
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: One overlay shows the tooltip of whatever carries `data-tooltip`, HTML or SVG alike, and is never
 *       clipped
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

type Listen = <K extends keyof DocumentEventMap>(
  target: EventTarget,
  type: K,
  handler: (event: DocumentEventMap[K]) => void,
  options?: AddEventListenerOptions,
) => void

let overlay: HTMLElement | null = null
export const tooltipShown = () => Boolean(overlay && !overlay.hidden)

// Gives back what takes the overlay and its listeners away again
export function installTooltip() {
  const controller = new AbortController()
  const on: Listen = (target, type, handler, options = {}) =>
    target.addEventListener(type, handler as EventListener, { ...options, signal: controller.signal })
  const tooltip = (overlay = document.createElement('div'))
  tooltip.id = 'console-tooltip'
  tooltip.setAttribute('role', 'tooltip')
  tooltip.hidden = true
  // A popover is drawn over everything, an open list and a dialog included; the last one shown is on top
  tooltip.popover = 'manual'
  document.body.append(tooltip)
  const raise = (up: boolean) => {
    try {
      if (up) tooltip.showPopover()
      else tooltip.hidePopover()
    } catch {
      // Already so, or a browser without popovers: `hidden` alone shows and hides it
    }
  }
  let timer: ReturnType<typeof setTimeout> | undefined,
    shown: HTMLElement | null = null
  function hide() {
    clearTimeout(timer)
    raise(false)
    tooltip.hidden = true
    if (shown) {
      const ids = (shown.getAttribute('aria-describedby') || '').split(' ').filter((id) => id && id !== tooltip.id)
      if (ids.length) shown.setAttribute('aria-describedby', ids.join(' '))
      else shown.removeAttribute('aria-describedby')
    }
    shown = null
  }
  // A scene that is animating replaces what is under the pointer on every frame: the element that took the place of
  // the one hovered carries its tooltip on, with the wait already served and its text as it now reads
  const samePlace = (a: HTMLElement, b: HTMLElement) =>
    a.tagName === b.tagName &&
    a.id === b.id &&
    ['part', 'gate', 'unit'].every((key) => a.dataset[key] === b.dataset[key]) &&
    (a.dataset.part !== undefined || a.dataset.tooltip === b.dataset.tooltip)
  let pointer: { x: number; y: number } | null = null
  function replaced(): HTMLElement | null {
    if (!shown || shown.isConnected || !pointer) return null
    const next = document.elementFromPoint(pointer.x, pointer.y)?.closest<HTMLElement>('[data-tooltip]')
    return next && samePlace(shown, next) ? next : null
  }
  function place() {
    const target = shown!
    tooltip.textContent = target.dataset.tooltip ?? ''
    tooltip.hidden = false
    raise(false)
    raise(true)
    const rect = target.getBoundingClientRect()
    const box = tooltip.getBoundingClientRect()
    tooltip.style.left = `${Math.max(8, Math.min(rect.left + (rect.width - box.width) / 2, innerWidth - box.width - 8))}px`
    tooltip.style.top = `${Math.max(8, rect.bottom + box.height + 6 <= innerHeight ? rect.bottom + 6 : rect.top - box.height - 6)}px`
    target.setAttribute(
      'aria-describedby',
      [target.getAttribute('aria-describedby'), tooltip.id].filter(Boolean).join(' '),
    )
  }
  function showLater(target: HTMLElement | null) {
    if (target === shown) return
    // The event may be for a frame already redrawn in its turn: any element in the same place carries on
    if (target && shown && !shown.isConnected && samePlace(shown, target)) {
      shown = replaced() ?? target
      if (!tooltip.hidden && shown.isConnected) place()
      return
    }
    hide()
    if (!target?.dataset.tooltip) return
    shown = target
    timer = setTimeout(
      () => {
        shown = replaced() ?? shown
        if (!shown?.isConnected) return hide()
        place()
      },
      target.closest('#sidebar-playback') ? 1000 : 500,
    )
  }
  const carrier = (event: Event) => (event.target as Element).closest?.<HTMLElement>('[data-tooltip]') ?? null
  on(
    document,
    'pointermove',
    (event) => {
      pointer = { x: event.clientX, y: event.clientY }
    },
    { passive: true },
  )
  on(document, 'pointerover', (event) => showLater(carrier(event)))
  on(document, 'pointerout', (event) => {
    // What was hovered has been redrawn: what replaced it under the pointer keeps the tooltip
    const next = replaced()
    if (next) shown = next
    else if (!shown?.contains(event.relatedTarget as Node | null)) hide()
  })
  // A press may open a list over the tooltip: the tooltip still showing is put back on top of it
  on(document, 'click', () => setTimeout(() => shown?.isConnected && !tooltip.hidden && place()))
  on(document, 'focusin', (event) => showLater(carrier(event)))
  on(document, 'focusout', hide)
  on(document, 'keydown', (event) => {
    if (event.key === 'Escape') hide()
  })
  // Only what scrolls the target away: a list that follows an animation elsewhere on the page leaves the tooltip be
  on(
    document,
    'scroll',
    (event) => {
      const target = replaced() ?? shown
      if (target && (event.target === document || (event.target as Node | null)?.contains?.(target))) hide()
    },
    { capture: true },
  )
  on(window, 'blur', hide)
  return () => {
    controller.abort()
    hide()
    tooltip.remove()
    overlay = null
  }
}
