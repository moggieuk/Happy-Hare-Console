// The Live lamp: lit while what is shown is the printer as it is now.

// `stream` is the telemetry stream, which the Telemetry view must be at the end of
export function showingLive(store, stream) {
  return Boolean(store.connected && (store.viewMode==='live' ? store.liveTarget && store.replay.following
    : stream.active && stream.ready && store.live && !store.paused
      && (store.playing?.event.seq ?? store.played) >= (store.events.at(-1)?.seq ?? 0)));
}

// Gives back what brings the lamp up to date, to be called every frame
export function createLiveIndicator(lamp, {store, stream}) {
  let shown=null;
  return () => {
    const active=showingLive(store,stream);
    if (active===shown) return;
    shown=active;
    lamp.classList.toggle('active',active);
    lamp.setAttribute('aria-label',active ? 'Live' : 'Not live');
  };
}
