// The Status capture panel and its timeline: each update the subscription delivers is listed and kept as a step the
// playback controls can return to.
import {captureStatus, captureRows, clearStatusCapture, highlightCapture} from './status-capture.js';
import {StatusLog} from '../core/status-log.js';
import {liveDuration} from '../core/live-state.js';
import {timelineTicks} from './dom.js';

// `timeline` is the slider, `ticks` its marks, `list` the panel's rows and `save` the button that saves them;
// `newReplay()` makes an empty set of steps, `now()` is the animation clock and `redraw()` asks for another frame
export function createStatusView({timeline, ticks, list, save}, {store, newReplay, now, redraw}) {
  // The Live view opened on a capture already under way: the printer as last reported, with nothing to animate from
  // Gives back whether there is anything to show yet
  function showLatest() {
    store.replay.follow(); renderTimeline();
    const state=store.liveLatest;
    if (!state) return false;
    store.liveTarget=store.liveFrom=store.displayed=state; store.liveStart=store.liveMoved=now(); store.liveDuration=1; store.liveSettled=true;
    store.live=true; store.paused=false; store.session='subscription';
    redraw();
    return true;
  }
  // Each update the capture panel lists is a step the playback controls can return to, kept after its rows have gone
  function record(delta,time,state,initial=false,memory=store.liveState.memory()) {
    const listed=captureRows(delta).length>0, seq=listed && state ? store.replay.record(state,time).seq : null;
    store.statusLog.add(delta,time,seq,memory);
    if (!listed) return;
    captureStatus(delta,time,initial,seq);
    if (store.replay.count) store.statusLog.trim(store.replay.entries[0].seq);
    renderTimeline();
  }
  function clear() {
    clearStatusCapture();
    store.replay=newReplay();
    store.statusLog.clear();
    renderTimeline();
    redraw();
  }
  // A loaded capture is another session's: it must not run on into what the printer reports next
  function dropLoaded() {
    if (!store.offline || store.viewMode!=='live') return;
    clearStatusCapture();
    store.replay=newReplay(); store.statusLog=new StatusLog();
    renderTimeline();
  }
  function renderTimeline() {
    const replay=store.replay, last=Math.max(0,replay.count-1), markers=replay.markers();
    ticks.closest('.timeline-control').classList.toggle('has-labels',markers.some(marker=>marker.label));
    ticks.replaceChildren(...timelineTicks(markers,last));
    timeline.max=last;
    timeline.value=replay.index;
    save.disabled=!replay.count;
  }
  // Back to the printer. A jump shows it as it is now; a step played off the end carries on from what is on screen
  function follow(carryOn=false) {
    store.replay.follow();
    store.liveFrom=carryOn || !store.liveTarget ? store.displayed : store.liveTarget; store.liveStart=now(); store.liveSettled=false;
    if (store.liveTarget) store.liveDuration=liveDuration(store.liveFrom,store.liveTarget);
    redraw();
  }
  // A step of the capture shown, from the timeline or from its row in the list
  const seek=index=>{ store.replay.seek(index); if (store.replay.following) follow(); redraw(); };
  timeline.oninput=()=>seek(Number(timeline.value));
  list.onclick=event=>{
    const seq=Number(event.target.closest('.capture-group')?.dataset.seq);
    const index=store.replay.entries.findIndex(entry=>entry.seq===seq);
    if (index>=0 && !event.target.closest('summary')) seek(index);
  };
  // The step shown, on the slider and in the list
  function show() {
    const replay=store.replay;
    timeline.value=replay.index;
    highlightCapture(replay.entries[replay.index]?.seq,!replay.following);
  }
  return {showLatest, record, clear, dropLoaded, renderTimeline, follow, show};
}
