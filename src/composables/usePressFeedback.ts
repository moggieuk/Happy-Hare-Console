/* Copyright (C) 2022-2026 Paul Morgan. GPLv3. */
// A filled button dims for a moment when pressed, as one that is busy does: some have no other sign they took the click
export function installPressFeedback() {
  const pressed = (event: Event) => {
    const button = (event.target as Element).closest?.('button');
    if (!button || button.closest('#trace, #gate-menu') || button.matches('.sensor-chip, .collapse-toggle')) return;
    button.classList.add('pressed');
    setTimeout(() => button.classList.remove('pressed'), 300);
  };
  document.addEventListener('click', pressed);
  return () => document.removeEventListener('click', pressed);
}
