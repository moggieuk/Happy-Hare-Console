/*
 * Happy Hare Console
 * Button press feedback
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: A filled button dims for a moment when pressed, as one that is busy does: some have no other sign they
 *       took the click
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

export function installPressFeedback() {
  const pressed = (event: Event) => {
    const button = (event.target as Element).closest?.('button')
    if (!button || button.closest('#trace, #gate-menu') || button.matches('.sensor-chip, .collapse-toggle')) return
    button.classList.add('pressed')
    setTimeout(() => button.classList.remove('pressed'), 300)
  }
  document.addEventListener('click', pressed)
  return () => document.removeEventListener('click', pressed)
}
