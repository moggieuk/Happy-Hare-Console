/*
 * Happy Hare Console
 * Spool drag and drop
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Dragging a spool between the Spoolman rack and the MMU's gates
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

import { swallowClick } from './swallowClick.ts'

// What a drop does is decided by the caller (see spool-drop.ts); this follows the pointer. Pointer events rather than
// the browser's drag and drop: the gates are SVG that is redrawn under the pointer, so targets are found by where the
// pointer is, not by what it entered.
const START_PX = 5,
  HOLD_MS = 350,
  EDGE_PX = 60,
  EDGE_STEP = 14,
  ARROW_MS = 400
const GATE = '[data-part="espooler"],[data-part="gate-status-pill"]'

// `wall` holds the rack's spools and `library` is the whole panel they are in, which may be shut; `aside` is a part
// of it that is not somewhere to drop.
// `sourceOf(element)` gives what a rack cell or a gate's spool carries, or null if it cannot be dragged;
// `actionFor(source, target)` what dropping it on {gate} or {rack:true} does, or null; `ghost(source)` its picture;
// `run(action)` does it; `refusal(element)` says why one that cannot be dragged cannot, shown if it is tried.
// `destroy()` lets go of the page
export type DropTarget = { gate: number } | { rack: true } | null
interface Parts<S, A> {
  wall: HTMLElement
  library: HTMLElement
  aside?: HTMLElement | null
  scene: Element
  sourceOf(element: HTMLElement): S | null
  actionFor(source: S, target: DropTarget): A | null
  ghost(source: S): string
  run(action: A): void
  refusal?(element: HTMLElement): string
}
interface Pending<S> {
  source: S | null
  refused: string
  touch: boolean
  x: number
  y: number
  startX: number
  startY: number
  timer: ReturnType<typeof setTimeout>
}
interface Drag<S, A> {
  source: S | null
  refused: string
  x: number
  y: number
  element: HTMLElement
  ring: HTMLElement
  hint: HTMLElement
  action: A | null
  arrowSince: number | null
}
export function createSpoolDrag<S, A extends { hint?: string }>({
  wall,
  library,
  aside,
  scene,
  sourceOf,
  actionFor,
  ghost,
  run,
  refusal,
}: Parts<S, A>) {
  let pending: Pending<S> | null = null,
    drag: Drag<S, A> | null = null,
    frame = 0

  const targetAt = (x: number, y: number): DropTarget => {
    const stack = document.elementsFromPoint(x, y)
    const gate = stack.map((element) => element.closest<HTMLElement>(GATE)).find(Boolean)
    if (gate && scene.contains(gate)) return 'bypass' in gate.dataset ? null : { gate: Number(gate.dataset.gate) }
    // Anywhere on the library puts a spool back, its heading too: that is all there is of it when it is shut. What
    // is said under the rack is not part of it
    return stack.some((element) => library.contains(element)) && !stack.some((element) => aside?.contains(element))
      ? { rack: true }
      : null
  }
  function place() {
    if (!drag) return
    const { x, y, source } = drag
    if (drag.refused || !source) {
      drag.element.style.transform = `translate(${x}px,${y}px)`
      frame = requestAnimationFrame(place)
      return
    }
    const target = targetAt(x, y),
      action = actionFor(source, target)
    drag.action = action
    drag.element.style.transform = `translate(${x}px,${y}px)`
    drag.element.classList.toggle('accepted', Boolean(action))
    drag.hint.textContent = action?.hint || ''
    const spool =
      action && target && 'gate' in target
        ? scene.querySelector(`[data-part="espooler"][data-gate="${target.gate}"]`)
        : null
    drag.ring.hidden = !spool
    if (spool) {
      const box = spool.getBoundingClientRect()
      Object.assign(drag.ring.style, {
        left: `${box.left - 4}px`,
        top: `${box.top - 4}px`,
        width: `${box.width + 8}px`,
        height: `${box.height + 8}px`,
      })
    }
    const onRack = Boolean(action && target && 'rack' in target)
    // The outline stops short of what is under the rack
    if (onRack)
      library.style.setProperty(
        '--drop-skip',
        `${aside?.offsetParent ? library.getBoundingClientRect().bottom - aside.getBoundingClientRect().top : 0}px`,
      )
    library.classList.toggle('drop-target', onRack)
    // The MMU is above the rack: the page follows the pointer to its edges, and the gates scroll under their arrows
    if (y < EDGE_PX) window.scrollBy(0, -EDGE_STEP)
    else if (y > innerHeight - EDGE_PX) window.scrollBy(0, EDGE_STEP)
    const arrow = document
      .elementsFromPoint(x, y)
      .map((element) => element.closest('[data-part="rack-scroll"]'))
      .find(Boolean)
    const now = performance.now()
    if (!arrow) drag.arrowSince = null
    else if (drag.arrowSince === null) drag.arrowSince = now
    else if (now - drag.arrowSince >= ARROW_MS) {
      drag.arrowSince = now
      arrow.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    }
    frame = requestAnimationFrame(place)
  }
  function begin() {
    if (!pending) return
    const { source, refused, x, y } = pending
    clearTimeout(pending.timer)
    pending = null
    const element = document.createElement('div'),
      ring = document.createElement('div'),
      hint = document.createElement('span')
    element.className = refused ? 'spool-ghost refused' : 'spool-ghost'
    if (!refused && source) element.innerHTML = ghost(source)
    hint.className = 'spool-ghost-hint'
    hint.textContent = refused || ''
    element.append(hint)
    ring.className = 'spool-drop-ring'
    ring.hidden = true
    document.body.append(element, ring)
    document.body.classList.add(refused ? 'refusing-spool' : 'dragging-spool')
    drag = { source, refused, x, y, element, ring, hint, action: null, arrowSince: null }
    place()
  }
  function end(act: boolean) {
    clearTimeout(pending?.timer)
    pending = null
    document.removeEventListener('pointermove', move)
    document.removeEventListener('pointerup', up)
    document.removeEventListener('pointercancel', cancel)
    if (!drag) return
    cancelAnimationFrame(frame)
    const { action } = drag
    drag.element.remove()
    drag.ring.remove()
    drag = null
    library.classList.remove('drop-target')
    document.body.classList.remove('dragging-spool', 'refusing-spool')
    swallowClick()
    if (act && action) run(action)
  }
  function move(event: PointerEvent) {
    if (drag) {
      drag.x = event.clientX
      drag.y = event.clientY
      event.preventDefault()
      return
    }
    if (!pending) return
    const far = Math.hypot(event.clientX - pending.x, event.clientY - pending.y)
    pending.x = event.clientX
    pending.y = event.clientY
    // A touch that moves before it has been held is scrolling the rack
    if (pending.touch) {
      if (far > START_PX * 2) end(false)
    } else if (Math.hypot(event.clientX - pending.startX, event.clientY - pending.startY) >= START_PX) begin()
  }
  const up = () => end(true),
    cancel = () => end(false)
  function down(event: Event) {
    if (!(event instanceof PointerEvent) || event.button !== 0 || drag || pending) return
    const element = (event.target as Element).closest<HTMLElement>('.library-spool,[data-part="espooler"]'),
      source = element && sourceOf(element)
    const refused = (element && !source && refusal?.(element)) || ''
    if (!source && !refused) return
    // A held press picks the spool up, as moving a mouse does; a short one is still a click
    const touch = event.pointerType === 'touch'
    pending = {
      source,
      refused,
      touch,
      x: event.clientX,
      y: event.clientY,
      startX: event.clientX,
      startY: event.clientY,
      timer: setTimeout(begin, HOLD_MS),
    }
    document.addEventListener('pointermove', move, { passive: false })
    document.addEventListener('pointerup', up)
    document.addEventListener('pointercancel', cancel)
  }
  wall.addEventListener('pointerdown', down)
  scene.addEventListener('pointerdown', down)
  const key = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && (drag || pending)) end(false)
  }
  document.addEventListener('keydown', key)
  return {
    active: () => Boolean(drag),
    destroy() {
      end(false)
      wall.removeEventListener('pointerdown', down)
      scene.removeEventListener('pointerdown', down)
      document.removeEventListener('keydown', key)
    },
  }
}
