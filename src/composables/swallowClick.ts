/*
 * Happy Hare Console
 * Click after a drag
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: Keeps the press that ends a drag from being a click
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// The press that ends a drag is not a click on whatever it ended over: the next click, if it comes within `ms`, is
// taken, unless `allowed(target)` lets it through
export function swallowClick(ms = 0, allowed: (target: EventTarget | null) => boolean = () => false) {
  const swallow = (event: Event) => {
    if (allowed(event.target)) return
    event.stopPropagation()
    event.preventDefault()
  }
  document.addEventListener('click', swallow, { capture: true, once: true })
  setTimeout(() => document.removeEventListener('click', swallow, { capture: true }), ms)
}
