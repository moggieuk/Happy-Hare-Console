/* Copyright (C) 2022-2026 Paul Morgan. GPLv3. */
// The settings that have a control on the page. `choices` gives each one's controls, the event they fire, how the
// choice is read from them and how a value is shown in them. A control sets its setting, and the page is told
// through `on`, as it is when the printer's copy of the settings replaces the browser's.

export function createRemembered(settings, choices) {
  const reactions = {};
  const tell = key => reactions[key]?.(settings.get(key));
  const stops = [];
  for (const [key, {event, controls, read, show, capture, from}] of Object.entries(choices)) {
    const changed = e => {
      if (from && !from(e.target)) return;
      const before = settings.get(key);
      settings.set(key, read(e.target));
      show(settings.get(key));
      if (settings.get(key) !== before) tell(key);
    };
    for (const control of controls) {
      control.addEventListener(event, changed, capture);
      stops.push(() => control.removeEventListener(event, changed, capture));
    }
  }
  // Each control that differs from its setting is set to it, and the page told
  function show() {
    for (const [key, choice] of Object.entries(choices)) {
      if (choice.read() === settings.get(key)) continue;
      choice.show(settings.get(key));
      tell(key);
    }
  }
  stops.push(settings.watch(show));
  return {
    on(key, reaction) { reactions[key] = reaction; },
    show,
    stop() { stops.forEach(stop => stop()); },
  };
}
