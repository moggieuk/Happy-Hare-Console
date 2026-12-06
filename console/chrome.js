/* Copyright (C) 2022-2026 Paul Morgan. GPLv3. */
// Page chrome that needs no console state: the shared tooltip overlay and the light/dark theme toggle.
import {$} from './util.js';
import {settings} from './settings-store.js';
// A shared overlay styles HTML and SVG tooltips consistently and avoids clipping.
const tooltip = document.createElement('div');
tooltip.id = 'console-tooltip';
tooltip.setAttribute('role', 'tooltip');
tooltip.hidden = true;
document.body.append(tooltip);
let tooltipTimer, tooltipTarget;
function hideTooltip() {
  clearTimeout(tooltipTimer);
  tooltip.hidden = true;
  if (tooltipTarget) {
    const ids = (tooltipTarget.getAttribute('aria-describedby') || '').split(' ').filter(id => id && id !== tooltip.id);
    if (ids.length) tooltipTarget.setAttribute('aria-describedby', ids.join(' '));
    else tooltipTarget.removeAttribute('aria-describedby');
  }
  tooltipTarget = null;
}
// A scene that is animating replaces what is under the pointer on every frame: the element that took the place of
// the one hovered carries its tooltip on, with the wait already served and its text as it now reads
const samePlace = (a, b) => a.tagName === b.tagName && a.id === b.id
  && ['part', 'gate', 'unit'].every(key => a.dataset[key] === b.dataset[key])
  && (a.dataset.part !== undefined || a.dataset.tooltip === b.dataset.tooltip);
let pointer = null;
function replaced() {
  if (!tooltipTarget || tooltipTarget.isConnected || !pointer) return null;
  const next = document.elementFromPoint(pointer.x, pointer.y)?.closest('[data-tooltip]');
  return next && samePlace(tooltipTarget, next) ? next : null;
}
function placeTooltip() {
  const target = tooltipTarget;
  tooltip.textContent = target.dataset.tooltip;
  tooltip.hidden = false;
  const rect = target.getBoundingClientRect();
  const box = tooltip.getBoundingClientRect();
  tooltip.style.left = `${Math.max(8, Math.min(rect.left + (rect.width - box.width) / 2, innerWidth - box.width - 8))}px`;
  tooltip.style.top = `${Math.max(8, rect.bottom + box.height + 6 <= innerHeight ? rect.bottom + 6 : rect.top - box.height - 6)}px`;
  target.setAttribute('aria-describedby', [target.getAttribute('aria-describedby'), tooltip.id].filter(Boolean).join(' '));
}
function showTooltipLater(target) {
  if (target === tooltipTarget) return;
  if (target && target === replaced()) {
    tooltipTarget = target;
    if (!tooltip.hidden) placeTooltip();
    return;
  }
  hideTooltip();
  if (!target?.dataset.tooltip) return;
  tooltipTarget = target;
  tooltipTimer = setTimeout(() => {
    tooltipTarget = replaced() ?? tooltipTarget;
    if (!tooltipTarget.isConnected) return hideTooltip();
    placeTooltip();
  }, target.closest('#sidebar-playback') ? 1000 : 500);
}
document.addEventListener('pointermove', e => { pointer = {x: e.clientX, y: e.clientY}; }, {passive: true});
document.addEventListener('pointerover', e => showTooltipLater(e.target.closest('[data-tooltip]')));
document.addEventListener('pointerout', e => {
  // What was hovered has been redrawn: what replaced it under the pointer keeps the tooltip
  const next = replaced();
  if (next) tooltipTarget = next;
  else if (!tooltipTarget?.contains(e.relatedTarget)) hideTooltip();
});
document.addEventListener('focusin', e => showTooltipLater(e.target.closest('[data-tooltip]')));
document.addEventListener('focusout', hideTooltip);
document.addEventListener('keydown', e => { if (e.key === 'Escape') hideTooltip(); });
document.addEventListener('scroll', hideTooltip, true);
window.addEventListener('blur', hideTooltip);
function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $('theme-dark').checked = theme === 'dark';
}
setTheme(settings.get('theme'));
settings.watch(() => setTheme(settings.get('theme')));
$('theme-dark').onchange = () => {
  const theme = $('theme-dark').checked ? 'dark' : 'light';
  setTheme(theme);
  settings.set('theme', theme);
};
// The Settings panel drops down from its button, and closes on Escape or a click anywhere else
const settingsToggle = $('settings-toggle'), settingsMenu = $('console-settings');
function showSettings(open) {
  settingsMenu.hidden = !open;
  settingsToggle.setAttribute('aria-expanded', String(open));
}
settingsToggle.onclick = () => showSettings(settingsMenu.hidden);
document.addEventListener('pointerdown', e => {
  if (!settingsMenu.hidden && !settingsMenu.contains(e.target) && !settingsToggle.contains(e.target)) showSettings(false);
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !settingsMenu.hidden) { showSettings(false); settingsToggle.focus(); } });

// Collapsible panels remember their state; one marked data-collapsed starts closed until then
// A filled button dims for a moment when pressed, as one that is busy does: some have no other sign they took the click
document.addEventListener('click', e => {
  const button = e.target.closest?.('button');
  if (!button || button.closest('#trace, #gate-menu') || button.matches('.sensor-chip, .collapse-toggle')) return;
  button.classList.add('pressed');
  setTimeout(() => button.classList.remove('pressed'), 300);
});

export function makeCollapsible(card) {
  const title = card.querySelector(':scope > h2, :scope > .heading > h2');
  if (!title || card.querySelector('.collapse-toggle')) return;
  const name = title.textContent.trim();
  if (title.parentNode === card) {
    const heading = document.createElement('div');
    heading.className = 'heading panel-heading';
    card.insertBefore(heading, title);
    heading.append(title);
  }
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'collapse-toggle';
  toggle.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 9l6 6 6-6"/></svg>';
  title.before(toggle);
  const set = collapsed => {
    card.classList.toggle('collapsed', collapsed);
    toggle.setAttribute('aria-expanded', String(!collapsed));
    toggle.setAttribute('aria-label', (collapsed ? 'Expand ' : 'Collapse ') + name);
  };
  const saved = () => settings.get('collapsed')[name];
  set(saved() ?? 'collapsed' in card.dataset);
  settings.watch(() => { if (saved() !== undefined && saved() !== card.classList.contains('collapsed')) set(saved()); });
  toggle.onclick = () => {
    const collapsed = !card.classList.contains('collapsed');
    set(collapsed);
    settings.set('collapsed', {...settings.get('collapsed'), [name]: collapsed});
  };
}
export function expandPanel(card) {
  if (card?.classList.contains('collapsed')) card.querySelector('.collapse-toggle')?.click();
}
document.querySelectorAll('.left-column > .card, .left-column > aside, .collapsible').forEach(makeCollapsible);

// Asks before something is done: `action` runs only if it is confirmed, `cancelled` if it is not, however the dialog
// is closed
export function confirmAction(message, label, action, {cancel = 'Cancel', cancelled} = {}) {
  const dialog = document.createElement('dialog');
  dialog.className = 'confirm';
  dialog.innerHTML = '<p></p><div class="confirm-actions"><button type="button" value="cancel">Cancel</button><button type="button" value="ok"></button></div>';
  dialog.querySelector('p').textContent = message;
  dialog.querySelector('[value="ok"]').textContent = label;
  dialog.querySelector('[value="cancel"]').textContent = cancel;
  // Answered once, at the press itself: the dialog's own close event comes later, and also when Escape closes it
  let answered = false;
  const answer = choice => {
    if (answered) return;
    answered = true;
    dialog.close();
    dialog.remove();
    if (choice === 'ok') action();
    else cancelled?.();
  };
  dialog.addEventListener('click', event => {
    const choice = event.target.closest('button')?.value;
    if (choice) answer(choice);
  });
  dialog.addEventListener('close', () => answer('cancel'));
  document.body.append(dialog);
  dialog.showModal();
}
