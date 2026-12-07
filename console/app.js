import {TelemetryStream, recordControl, connectionControls, historyEnd, historyPending, streamKept, streamLabel, WAITING, connectIdle} from './telemetry-stream.js';
import {LiveState, liveFrame, liveDuration, liveProgress, liveSteady, liveTransition, gateChanged, liveMmuFields, homedSensor} from './live-state.js';
import {lastingWarnings} from './live-tip.js';
import {BYPASS, gateName, realGates} from './bypass.js';
import {pauseStatus} from './pause-status.js';
import {createAlerts} from './alerts.js';
import {actionMotion, actionProgress, settleMotion, withMotion, motionActive, offcutHeld} from './live-action.js';
import {liveMachine} from './live-config.js';
import {simulatorApi, detectConnection, telemetryAvailable, hasMmuConfig, versionProblem} from './simulator.js';
import {overlayAllowed, overlaySnapshot} from './overlay.js';
import {unitInfo, unitObjectFields, savedUnits, recordedUnitInfo, extruderTarget} from './unit-info.js';
import {libraryEntries, spoolLibraryMarkup, spoolGhostMarkup, spoolsQuery, rackLayout, filterEntries, COLOR_NAMES} from './spool-library.js';
import {dropAction, dragRefusal, spoolmanModeLine, spoolmanModeParts, canAssign} from './spool-drop.js';
import {createSpoolDrag} from './spool-drag.js';
import {gateMenu, GATE_MENU_OBJECTS} from './gate-menu.js';
import {createGateMenu} from './gate-menu-view.js';
import {td1Menu} from './td1-menu.js';
import {nfcMenu} from './nfc-menu.js';
import {ttgMapChart, mappedWith} from './ttg-map.js';
import {keyPositions, heightMarks, toolheadMapChart, textScale, nameRoom, positionText, parkStatus, pathShown, liveToolhead, trailStep, NO_TRAIL} from './toolhead-map.js';
import {createTtgEdit} from './ttg-edit.js';
import {parameterCommand, macroCommand, editorParameters, macroCatalog, editorMacroParameters} from './editor.js';
import {TelemetryReplay, parseRecords, checkTelemetry} from './telemetry.js';
import {timelineMarkers, scanMove, sceneLinksActive} from './playback.js';
import {selectorNotice, orderedSteps, homingHold, holdsAfterStep, arrowKeySteps, nozzleArrivalTime, playbackFrame, isInternalUpdate, changeRows, visibleSteps, toolchangeIndex, annotatedStep, stepHeading, interpolate, duration, CommandHistory, traceText, toolheadText, homingPulse, configurationLabel} from './playback.js';
import {$, options, syncChildren, spoolSpacingPixels, positionLabel, recordingFile, escape} from './util.js';
import {consoleLine, consoleEndsWith, scrollConsoleToEnd} from './console-log.js';
import {captureStatus, captureRows, clearStatusCapture, highlightCapture, statusRow} from './status-capture.js';
import {StatusReplay} from './status-replay.js';
import {StatusLog, captureConfig, isStatusCapture, mergeStatus} from './status-log.js';
import {createLayout} from './layout-view.js';
import {initSpoolPicker} from './spool-picker.js';
import {createScene} from './scene.js';
import {renderControls} from './controls.js';
import {renderMacros, renderSensors, renderDevices} from './readout.js';
import {expandPanel, confirmAction} from './chrome.js';
import {settings} from './settings-store.js';
const sim = simulatorApi(rpc);
// Everything the app knows: one object, so the views can be handed it (or watch it) instead of sharing module variables
// The event window: how many status updates, or telemetry records, are kept for replay. The choice in Settings
function historyLimit() { return Number($('status-history').value); }
function newReplay() { return new StatusReplay(historyLimit()); }
$('status-history').value=settings.get('statusHistory');
const store = {
  // Connection
  socket: null, reconnectTimer: null, connectionGeneration: 0, serial: 0, pending: new Map(), busy: false,
  connectionUrl: settings.printerUrl || (location.protocol === 'file:' ? 'http://localhost:7125' : location.origin),
  setup: null,                                  // What the simulator offers, or the machine built from a printer's status
  // Which source is shown
  viewMode: 'live', modeChosen: false, viewGeneration: 0, offline: false,
  // Live status subscription
  liveState: new LiveState(), replay: newReplay(), statusLog: new StatusLog(), liveWarnings: new Map(), liveTarget: null, liveFrom: null, liveStart: 0, subscriptionGeneration: 0,
  statusSensors: null, statusRecordMode: null, unitObjects: {}, overlayCache: {key: '', state: null}, sensorsSwitched: {at: '', sensors: {}},
  // Telemetry: the records, their replay and the steps made from them
  sourceRecords: [], sourceReplay: new TelemetryReplay(), rawEvents: [], events: [], session: null, parameterGate: null,
  // Playback position and animation
  live: true, cursor: 0, displayed: null, playing: null, played: 0, paused: false, pauseAfterStep: false,
  replayingHistory: false, sensorPulse: null, nextStepAt: 0, sceneDirty: false,
};
/* Copyright (C) 2022-2026 Paul Morgan. GPLv3. */
// The Connection panel's status: a dot coloured by `state` (connected, pending, warning, offline or disconnected) and a label.
function setConnection(text, state) {
  $('connection').textContent = text;
  $('connection').dataset.state = state;
}
function showConnection() {
  const kind = store.setup?.connection_kind;
  if (store.refused) return setConnection('Connection refused', 'disconnected');
  if (store.socket?.readyState !== 1) return setConnection('Disconnected · retrying', 'disconnected');
  setConnection(kind === 'simulator' ? 'Connected to the simulator' : kind === 'live_machine' ? 'Connected to printer' : 'Connected · unknown source', 'connected');
}
function renderRecordControl() {
  const {visible,value}=recordControl({viewMode:store.viewMode,offline:store.offline,simulator:isSimulator(),connected:store.socket?.readyState===1,mode:store.statusRecordMode});
  $('record-row').hidden=!visible;
  if (visible) $('record-mode').value=value;
}
$('record-mode').onchange=()=>rpc('printer.gcode.script',{script:`MMU_TELEMETRY MODE=${$('record-mode').value}`})
  .catch(error=>{ message(error.message,true); renderRecordControl(); });
function renderConnectionControls() {
  const c=connectionControls({kind:store.setup?.connection_kind,offline:store.offline,connected:store.socket?.readyState===1,
    viewMode:store.viewMode,telemetryAvailable:store.telemetryAvailable,records:store.sourceRecords?.length || 0});
  $('source-row').hidden=!c.sourceRow;
  $('telemetry-option').disabled=!c.telemetryOption;
  $('telemetry-hint').hidden=!c.hint;
  $('save-motion').hidden=!c.save;
  $('save-motion').disabled=!c.saveEnabled;
  $('simulator-controls').hidden=!c.simulator;
  $('connect-printer').disabled=connectIdle({offline:store.offline,connected:store.socket?.readyState===1,typed:$('printer-url').value,url:store.connectionUrl});
}
function sourceMode() {
  renderRecordControl();
  $('view-mode').value=store.viewMode;
  renderConnectionControls();
  // The same controls replay telemetry, or the status updates a subscription has delivered
  $('sidebar-playback').hidden=false;
  $('playback-title').textContent=store.viewMode==='live' ? 'Status playback' : 'Telemetry playback';
  $('sidebar-playback').setAttribute('aria-label',$('playback-title').textContent);
  $('trace').closest('.card').hidden=store.viewMode==='live';
  $('status-capture-card').hidden=store.viewMode!=='live';
  $('debug-settings').hidden=store.viewMode==='live';
  // Live status is always real time
  $('telemetry-settings-divider').hidden=store.viewMode==='live';
  $('compress-bowden').closest('.playback-speeds').hidden=store.viewMode==='live';
  $('recording-name').hidden = !store.offline;
  $('connect-printer').textContent = store.offline ? 'Reconnect' : 'Connect';
  $('runtime-parameters').hidden = store.offline;
  document.querySelectorAll('#simulator-controls input, #simulator-controls select, #simulator-controls button, #runtime-parameters input, #runtime-parameters select, #runtime-parameters button, #command-form input, #command-form button, [data-simulator-config] input, [data-simulator-config] select, [data-simulator-config] button')
    .forEach(node=>node.disabled=store.offline);
  $('live').dataset.tooltip = store.offline ? 'End of recording' : 'End, follow stream';
  $('live').setAttribute('aria-label', $('live').dataset.tooltip);
  renderWarning();
}

// The red box: an MMU pause, with what it means for the heater and the idle timeout
function renderPause() {
  const live=store.viewMode==='live' && !store.offline && store.socket?.readyState===1 && store.liveTarget;
  const now=performance.now()/1000;
  const result=live ? pauseStatus(store.liveState.objects,store.liveTarget.filament?.extruder,store.pauseMemory,now,
    store.liveState.eventtime+now-store.liveReceived) : {memory:null,text:''};
  store.pauseMemory=result.memory;
  store.pauseShown=Boolean(result.text);
  showAlert('filament-error',result.text,{linger:false});   // Dealt with: it must not go on saying the MMU is paused
  if (result.text) $('pause-unlock').hidden=!result.locked;   // RESUME unlocks too, so it is always offered
}
const showAlert=createAlerts($);
// The countdowns tick, and the subscription note runs out
setInterval(()=>{ renderPause(); renderWarning(...(store.alertArguments || [])); },1000);

const NOTE_MS=10000;
// A notice (blue, "i") and a warning (amber, "!") each have their own box, stacked
function renderWarning(warnings=[], notice=null) {
  const subscribed=store.viewMode==='live' && !store.offline && store.socket?.readyState===1;
  const playback=store.viewMode==='playback';
  const warning=!warnings.length ? '' : store.viewMode==='live' ? 'Status is ambiguous: '+warnings.join('; ')
    : playback ? 'Displayed tip adjusted to sensor readings: '+warnings.join('; ') : '';
  // The subscription note is a reminder on connecting: it goes after a while, or sooner if two other boxes need the space
  store.alertArguments=[warnings,notice];
  if (!subscribed) store.noteSince=null;
  else if (store.noteSince==null) store.noteSince=performance.now();
  else if (warning && store.pauseShown) store.noteSince=-Infinity;
  const note=subscribed && performance.now()-store.noteSince<NOTE_MS;
  const info=note ? 'Status subscriptions may skip movement updates. Select Telemetry stream for complete movement animation.'
    : playback && notice ? notice : '';
  // A recording is stepped through: its boxes belong to the step shown, so they do not stay behind
  for (const [id,text] of [['filament-notice',info],['filament-warning',warning]]) showAlert(id,text,{linger:subscribed});
}

const RPC_TIMEOUT_MS = 15000;
function message(text, error = false) {
  $("message").textContent = text;
  $("message").classList.toggle("error", error);
}
function isSimulator() { return store.setup?.connection_kind === 'simulator'; }
// A simulator or a printer, once it is known which
function isIdentified() { return ['simulator','live_machine'].includes(store.setup?.connection_kind); }
function rpc(method, params = {}) {
  return new Promise((resolve, reject) => {
    if (store.offline) return reject(Error("Select a live source before changing the printer"));
    if (store.socket?.readyState !== 1) return reject(Error("Console disconnected"));
    const id = ++store.serial;
    // A lost reply must not hold the console forever; only G-code is allowed to take as long as it takes.
    const timer = method === 'printer.gcode.script' ? null
      : setTimeout(() => { if (store.pending.delete(id)) reject(Error(`${method} timed out`)); }, RPC_TIMEOUT_MS);
    const done = (settle) => (value) => { clearTimeout(timer); settle(value); };
    store.pending.set(id, { resolve: done(resolve), reject: done(reject) });
    store.socket.send(JSON.stringify({ jsonrpc: "2.0", id, method, params }));
  });
}
// `report` shows a failure in the status line too; the command box leaves that to the console, which already has it.
async function action(fn, report = true) {
  if (store.busy) return;
  store.busy = true;
  const disabled = [...document.querySelectorAll("aside button, #simulator-controls button, #send")].filter((b) => !b.disabled);
  disabled.forEach((b) => (b.disabled = true));
  try {
    await fn();
  } catch (e) {
    if (report) message(e.message, true);
    if (!consoleEndsWith(e.message)) consoleLine(e.message, 'error');
  } finally {
    store.busy = false;
    disabled.forEach((b) => (b.disabled = false));
    if (store.offline) sourceMode();
  }
}
function connect() {
  store.refused=false; $('connection-error').hidden=true;
  const generation=++store.connectionGeneration;
  const endpoint=new URL(store.connectionUrl);
  endpoint.protocol=endpoint.protocol==='https:' || endpoint.protocol==='wss:' ? 'wss:' : 'ws:';
  endpoint.pathname='/websocket'; endpoint.search=''; endpoint.hash='';
  store.socket = new WebSocket(endpoint);
  store.socket.onopen = () => {
    if (generation!==store.connectionGeneration) return;
    store.setup=null;
    store.liveSubscribed=false;
    sourceMode();
    if (store.offline) return; // A loaded recording keeps what it was loaded with
    store.liveLatest=null;
    store.liveState=new LiveState(); store.statusSensors=null; store.statusRecordMode=null; store.unitObjects={};
    setConnection("Connected · identifying source…", "pending");
    initializeConnection().catch((e) => message(e.message, true));
    probeLibrary();
  };
  store.socket.onmessage = (e) => {
    if (generation!==store.connectionGeneration) return;
    if (store.offline) return;
    const data = JSON.parse(e.data);
    if (store.pending.has(data.id)) {
      const p = store.pending.get(data.id);
      store.pending.delete(data.id);
      data.error ? p.reject(Error(data.error.message)) : p.resolve(data.result);
    } else if (data.method === 'notify_mmu_telemetry') {
      telemetryStream.receive(data.params[0]);
    } else if (data.method === 'notify_status_update') {
      acceptUnitObjects(data.params[0]);
      // Status is captured in either view; only the Live view shows it
      const state=advanceLive(data.params[0],data.params[1]);
      sampleToolhead();
      if (store.viewMode==='live') presentLive(state);
      if (store.liveSubscribed) recordStatus(data.params[0],data.params[1],state);
      if (store.viewMode!=='live') {
        const mmu=data.params[0].mmu;
        if (mmu?.sensors) store.statusSensors=mmu.sensors;
        draw();
        if (mmu && 'telemetry_mode' in mmu) { store.statusRecordMode=mmu.telemetry_mode; renderRecordControl(); }
      }
    } else if (['notify_klippy_ready','notify_klippy_shutdown','notify_klippy_disconnected'].includes(data.method)) {
      if (store.offline) return;
      if (data.method==='notify_klippy_ready') { reloadEditor(); clearCapture(); }
      store.liveState=new LiveState(); store.liveLatest=null; store.statusSensors=null; store.statusRecordMode=null; store.unitObjects={};
      telemetryStream.stop(false);
      if (store.viewMode==='live') { store.liveTarget=null; store.displayed=null; store.playing=null; store.sensorPulse=null; }
      if (data.method==='notify_klippy_ready') startView().catch(e=>message(e.message,true));
      else if (store.viewMode==='live') { $('mode').textContent='Live view · Printer unavailable'; $('scene').replaceChildren(); }
    } else if (['notify_active_spool_set','notify_spoolman_status_changed'].includes(data.method)) {
      refreshLibrary();
    } else if (data.method === "notify_gcode_command") {
      consoleLine(data.params[0], "command");
    } else if (data.method === "notify_gcode_response") {
      consoleLine(data.params[0]);
    }
  };
  store.socket.onclose = () => {
    if (generation!==store.connectionGeneration) return;
    store.subscriptionGeneration++; store.liveSubscribed=false;
    telemetryStream.stop(false);
    if (!store.offline) {
      store.statusSensors=null; store.statusRecordMode=null; store.unitObjects={};
      if (store.liveTarget) { store.liveTarget.homing=null; store.liveTarget.espoolers={}; }
      if (store.viewMode==='live' && store.displayed) store.displayed.espoolers={};
    }
    draw();
    sourceMode();
    if (!store.offline && !store.refused) setConnection("Disconnected · retrying", "disconnected");
    store.pending.forEach((p) => p.reject(Error("Console disconnected")));
    store.pending.clear();
    if (!store.refused) store.reconnectTimer=setTimeout(connect, 1500);
  };
}
// An unusable source is dropped and not retried: Connect tries again
function refuseConnection(problem) {
  store.refused=true;
  store.socket.close();
  $('connection-error').textContent=problem; $('connection-error').hidden=false;
  setConnection('Connection refused', 'disconnected');
}
async function initializeConnection() {
  const generation=store.connectionGeneration;
  editorStatic=null;
  const probe=await detectConnection(rpc,Number($('unit').value || 0));
  if (generation!==store.connectionGeneration || store.socket?.readyState!==1) return;
  const problem=await versionProblem(rpc);
  if (generation!==store.connectionGeneration || store.socket?.readyState!==1) return;
  if (problem) return refuseConnection(problem);
  settings.printerUrl=store.connectionUrl;
  await settings.connect(rpc,()=>!store.offline && store.socket?.readyState===1 && generation===store.connectionGeneration);
  if (generation!==store.connectionGeneration || store.socket?.readyState!==1) return;
  store.telemetryAvailable=await telemetryAvailable(rpc,probe.connection_kind);
  if (generation!==store.connectionGeneration || store.socket?.readyState!==1) return;
  if (probe.connection_kind==='live_machine') {
    store.setup=probe;
    if ($('command').value==='MMU_LOAD') $('command').value=''; // The simulator's default must not be one Enter away on a printer
    setConnection('Connected to printer', 'connected'); sourceMode();
    await refreshLiveEditor().catch(error=>message(error.message,true));
  } else await refresh(probe);
  if (generation!==store.connectionGeneration || store.offline) return;
  if (!store.modeChosen && store.telemetryAvailable) await changeView('playback');
  else await startView();
}
// The unit footers read the machine's units and their heaters and climate sensors, in either connected mode
async function unitObjectsWanted(available) {
  const menu=Object.fromEntries(Object.entries(GATE_MENU_OBJECTS).filter(([name])=>available.includes(name)));
  if (!available.includes('mmu_machine')) return menu;
  const machine=(await rpc('printer.objects.query',{objects:{mmu_machine:null}})).status.mmu_machine;
  return {...menu,...unitObjectFields(machine,available)};
}
function acceptUnitObjects(status) {
  for (const [name,fields] of Object.entries(status || {})) store.unitObjects[name]={...store.unitObjects[name],...fields};
  store.unitObjectsChanged?.();
}
// One status subscription serves both views: a connection has only one, and each request replaces the last
async function subscribeStatus() {
  const generation=++store.subscriptionGeneration;
  const stale=()=>generation!==store.subscriptionGeneration; // Replaced while a reply was awaited
  store.liveSubscribed=false; // Status capture starts from the subscription's first status
  const {objects}=await rpc('printer.objects.list');
  if (stale()) return;
  // Startup configuration and calibration come from Klipper itself; later edits arrive in mmu.config_changes.
  const startup=(await rpc('printer.objects.query',{objects:{configfile:['settings'],save_variables:['variables']}})).status;
  if (stale()) return;
  const config=liveMachine(startup);
  const references=new Set(Object.values(config?.units || {}).flatMap(u=>[u.extruder.name,...(u.heaters || [])]));
  const wanted=Object.fromEntries(objects.filter(n=>references.has(n) || n==='mmu' || n==='save_variables' || n==='idle_timeout' ||
    /^mmu_(encoder|buffer|extruder|toolhead|espooler) /.test(n) || /:filament_proportional$/.test(n) ||
    /^(extruder\d*|heater_generic .+|gcode_macro .+)$/.test(n)).map(n=>[n,n.startsWith('gcode_macro ') ? ['blade_pos','cutter_before_extruder','cooling_tube_position','cooling_tube_length','retracted_length','pushback_length','retract_length',...TOOLHEAD_MACRO_FIELDS]
      : /^extruder\d*$/.test(n) ? ['target','temperature'] : /^heater_generic .+$/.test(n) ? ['target'] : null]));
  wanted.save_variables=['variables'];
  // Klipper's own account of the toolhead, for the Toolhead movement panel
  for (const [name,fields] of Object.entries(TOOLHEAD_OBJECTS)) if (objects.includes(name)) wanted[name]=fields;
  Object.assign(wanted,await unitObjectsWanted(objects));
  if (stale()) return;
  // Everything else in mmu, so Status capture shows every change
  wanted.mmu=liveMmuFields((await rpc('printer.objects.query',{objects:{mmu:null}})).status.mmu);
  if (stale()) return;
  const initial=await rpc('printer.objects.subscribe',{objects:wanted});
  if (stale()) return;
  store.liveSubscribed=true;
  acceptUnitObjects(initial.status);
  store.liveState.seed({configfile:startup.configfile});
  if (!store.offline) {
    store.statusLog.config=captureConfig(startup);
    const state=advanceLive(initial.status,initial.eventtime);
    if (store.viewMode==='live') presentLive(state);
    recordStatus(initial.status,initial.eventtime,state,true);
  }
}
// The subscription, then the event stream where the Telemetry view is shown
async function startView() {
  const generation=store.viewGeneration;
  await subscribeStatus();
  if (generation===store.viewGeneration && store.viewMode==='playback') await startStream();
}
function advanceLive(delta,time) {
  const previous=store.liveLatest, next=store.liveState.accept(delta,time);
  if (!next) return;
  store.liveReceived=performance.now()/1000;
  if (store.viewMode!=='live') next.motors=motorsFrom(previous,next);
  return store.liveLatest=next;
}
function presentLive(next) {
  if (!next) { if (!store.liveTarget) $('mode').textContent='Live view · Waiting for MMU configuration'; return; }
  const previous=store.liveTarget;
  const homed=homedSensor(previous,next);
  if (homed) store.sensorPulse={...homed,start:animationNow()};
  // Updates that arrive while the rack is sliding to this gate must not restart the slide
  // nor one that arrives while a gate's eject or preload is playing
  const playing=liveTransition(store.liveFrom,previous), still=playing && liveTransition(store.liveFrom,next);
  const sliding=Boolean(previous) && !store.liveSettled && (liveSteady(previous,next) ||
    gateChanged(store.liveFrom,previous) && previous.gate===next.gate && previous.unit===next.unit ||
    Boolean(still) && still.gate===playing.gate && still.kind===playing.kind);
  if (!sliding) store.liveFrom=store.displayed;
  next.motors=motorsFrom(store.liveFrom,next);
  store.liveTarget=next;
  if (sliding && liveTransition(store.liveFrom,next)) store.liveDuration=liveDuration(store.liveFrom,next);   // A gate change joining it plays after
  if (!sliding) {
    const now=animationNow();
    store.liveDuration=liveDuration(store.liveFrom,next,now-(store.liveMoved ?? now));
    store.liveStart=store.liveMoved=now; store.liveSettled=false;
  }
  if (next.live_warnings.length) setTimeout(draw,1050);
  if (isSimulator() && previous?.unit!==next.unit) {
    const unit=next.units.indexOf(next.unit);
    if (unit>=0 && $('unit').value!==String(unit)) {
      $('unit').value=String(unit); refresh().catch(error=>message(error.message,true));
    }
  }
  store.live=true; store.paused=false; store.playing=null; store.session='subscription';
  draw();
}
const liveMotors=(from,next,distance)=>({gear:(from?.motors.gear || 0)+(next.mmu_gripped || next.synced ? distance : 0),
  extruder:(from?.motors.extruder || 0)+(next.synced || next.filament_pos>=6 ? distance : 0)});
function motorsFrom(from,next) {
  const sameGate=from?.unit===next.unit && from?.gate===next.gate && next.gate>=0;
  return liveMotors(from,next,sameGate ? next.tips[next.gate]-from.tips[next.gate] : 0);
}
// The Live view opened on a capture already under way: the printer as last reported, with nothing to animate from
function showLatest() {
  store.replay.follow(); renderStatusTimeline();
  const state=store.liveLatest;
  if (!state) { $('mode').textContent='Live view · Waiting for MMU configuration'; return; }
  store.liveTarget=store.liveFrom=store.displayed=state; store.liveStart=store.liveMoved=animationNow(); store.liveDuration=1; store.liveSettled=true;
  store.live=true; store.paused=false; store.session='subscription';
  draw();
}
// Each update the capture panel lists is a step the playback controls can return to, kept after its rows have gone
function recordStatus(delta,time,state,initial=false,memory=store.liveState.memory()) {
  const listed=captureRows(delta).length>0, seq=listed && state ? store.replay.record(state,time).seq : null;
  store.statusLog.add(delta,time,seq,memory);
  if (!listed) return;
  captureStatus(delta,time,initial,seq);
  if (store.replay.count) store.statusLog.trim(store.replay.entries[0].seq);
  renderStatusTimeline();
}
function clearCapture() {
  clearStatusCapture();
  store.replay=newReplay();
  store.statusLog.clear();
  renderStatusTimeline();
  draw();
}
// A loaded capture is another session's: it must not run on into what the printer reports next
function dropLoadedCapture() {
  if (!store.offline || store.viewMode!=='live') return;
  clearStatusCapture();
  store.replay=newReplay(); store.statusLog=new StatusLog();
  renderStatusTimeline();
}
// A timeline's marks. Their labels alternate below and above the slider, so neighbours do not run together
function timelineTicks(markers,last) {
  let labelled=0;
  return markers.map(({index,label})=>{
    const tick=document.createElement('span');
    tick.style.left=`${last>0 ? 100*index/last : 0}%`;
    if (label) {
      const text=document.createElement('small');
      text.textContent=label;
      text.classList.toggle('above',labelled++%2===1);
      tick.append(text);
    }
    return tick;
  });
}
function renderStatusTimeline() {
  const replay=store.replay, last=Math.max(0,replay.count-1), markers=replay.markers();
  $('status-ticks').closest('.timeline-control').classList.toggle('has-labels',markers.some(marker=>marker.label));
  $('status-ticks').replaceChildren(...timelineTicks(markers,last));
  $('status-timeline').max=last;
  $('status-timeline').value=replay.index;
  $('save-status').disabled=!replay.count;
}
// Back to the printer. A jump shows it as it is now; a step played off the end carries on from what is on screen
function followStatus(carryOn=false) {
  store.replay.follow();
  store.liveFrom=carryOn || !store.liveTarget ? store.displayed : store.liveTarget; store.liveStart=animationNow(); store.liveSettled=false;
  if (store.liveTarget) store.liveDuration=liveDuration(store.liveFrom,store.liveTarget);
  draw();
}
// The near-live stream shows the printer's event stream; sensor readings are overlaid while it is idle, and the
// recording mode (a status variable) drives the Record control. Both come from the status subscription.
function showStreamStatus() {
  const mmu=store.liveState.objects.mmu;
  store.statusSensors=mmu?.sensors || null; store.statusRecordMode=mmu?.telemetry_mode ?? null;
  renderRecordControl();
}
// The stream stayed open behind the Live view: show where it has got to
function showStream() {
  showStreamStatus();
  store.session=store.sourceReplay.session;
  if (store.events.length) followLive();
  renderTrace();
}
async function startStream() {
  if (store.viewMode!=='playback' || store.offline) return;
  showStreamStatus();
  // The status subscription's clock is the stream's: what was recorded before now is history
  store.historyUntil=Number.isFinite(store.liveState.eventtime) ? store.liveState.eventtime : null;
  store.historyPending=false;
  await telemetryStream.start();
}
// The stream opens on the printer as it is now, however many batches its history arrives in
function skipHistory() {
  if (store.historyUntil==null) return;
  const {event,complete}=historyEnd(store.events,store.historyUntil);
  if (store.viewMode!=='playback') { if (complete) store.historyUntil=null; return; }
  const following=store.live && !store.paused && !store.replayingHistory;
  if (complete || !following) store.historyUntil=null;
  if (!event || !following || event.seq<=store.played) return;
  store.playing=null; store.sensorPulse=null; store.played=event.seq; store.displayed=event.settled_state || event.state;
  draw(); followTrace();
}
async function changeView(mode) {
  const generation=++store.viewGeneration;
  // The status subscription and what it has captured carry over from one view to the other
  const kept=Boolean(store.liveSubscribed) && !store.offline;
  // So does an open event stream and what it has delivered
  const streaming=streamKept({subscribed:kept,active:telemetryStream.active});
  if (!streaming) await telemetryStream.stop();
  if (generation!==store.viewGeneration) return; // A later change of view has taken over
  if (!kept) store.subscriptionGeneration++;
  dropLoadedCapture();
  store.viewMode=mode; store.offline=false; store.playing=null; store.displayed=null; store.sensorPulse=null;
  if (!streaming) { store.events=[]; store.rawEvents=[]; store.sourceRecords=[]; store.sourceReplay=new TelemetryReplay(); store.historyPending=false; }
  store.liveTarget=null; store.liveFrom=null;
  if (!kept) { store.liveState=new LiveState(); store.liveLatest=null; store.statusSensors=null; store.statusRecordMode=null; store.unitObjects={}; }
  store.live=true; store.paused=false; store.replayingHistory=false;
  $('scene').replaceChildren();
  if (mode==='live' || !streaming || !store.events.length) $('mode').textContent=mode==='live' ? 'Live view · Connecting…' : isSimulator() ? 'Telemetry playback · Waiting for simulator stream' : 'Telemetry playback · Waiting for printer stream';
  sourceMode(); showConnection(); renderTrace();
  if (store.socket?.readyState!==1 || generation!==store.viewGeneration) return;
  // A reconnect while a recording was loaded left the connection unidentified.
  if (!store.setup) return initializeConnection();
  if (!kept) await startView();
  else if (mode==='live') showLatest();
  else if (streaming) showStream();
  else await startStream();
}
$('view-mode').onchange=()=>{
  store.modeChosen=true;
  changeView($('view-mode').value).catch(e=>message(e.message,true));
};
// A printer has no simulator RPC: the editor lists come from configfile, mmu.config_changes and the
// macro objects, and edits are sent as G-code like the command console does.
let editorStatic=null;
function reloadEditor() {
  editorStatic=null;
  return (isSimulator() ? refresh() : refreshLiveEditor()).catch(error=>message(error.message,true));
}
async function editorState() {   // configfile once per connection, config_changes every time
  editorStatic ||= rpc('printer.objects.query',{objects:{configfile:['settings','config']}})
    .then(({status})=>({configfile:status.configfile,catalog:macroCatalog(status.configfile.config)}))
    .catch(error=>{ editorStatic=null; throw error; });
  const {configfile,catalog}=await editorStatic;
  const {status:{mmu}}=await rpc('printer.objects.query',{objects:{mmu:['config_changes']}});
  return {configfile,catalog,mmu};
}
async function refreshLiveEditor() {
  const state=await editorState(), {configfile,catalog}=state, unit=Number($('unit').value || 0);
  const names=[].concat(configfile.settings.mmu_machine?.units || []);
  const macroObjects=Object.fromEntries([...new Set(catalog.map(([macro])=>`gcode_macro ${macro}`))].map(name=>[name,null]));
  const {status:macros}=await rpc('printer.objects.query',{objects:macroObjects});
  store.setup={...store.setup,units:names,parameters:editorParameters(state,unit),macro_parameters:editorMacroParameters(catalog,macros)};
  options($('unit'),names.map((name,i)=>[i,name]));
  $('unit').value=String(unit);
  filter();
}
// Closed, the profile list shows only the chosen profile's name, laid over the browser's own text
const profileName = () => { $("profile-name").textContent = $("profiles").value || "Choose…"; };
$("profiles").addEventListener("change", profileName);
async function refresh(probed) {
  if (store.offline) return;
  if (store.setup?.connection_kind==='live_machine') return refreshLiveEditor();
  const request=store.setupRequest=(store.setupRequest || 0)+1;
  const setup = probed || await sim.setup(Number($("unit").value || 0));
  if (store.offline || request!==store.setupRequest) return; // Only the latest reply is used
  store.setup = setup;
  sourceMode();
  showConnection();
  const unit = $("unit").value;
  options(
    $("unit"),
    store.setup.units.map((name, i) => [i, name]),
  );
  $("unit").value = unit || "0";
  options(
    $("profiles"),
    store.setup.profiles.map((p) => [p.name, p.name + " · " + p.description]),
  );
  if (store.setup.profiles.some((p) => p.name === store.setup.profile))
    $("profiles").value = store.setup.profile;
  else $("profiles").selectedIndex = -1; // An uploaded configuration is none of the listed profiles
  $("profile").textContent = "Simulator: Running " + store.setup.profile.split("/").at(-1);
  profileName();
  filter();
}
function filter() {
  const previous = $("parameter").value,
    query = $("filter").value.trim().toLowerCase();
  const groups = new Map();
  for (const p of [...store.setup.parameters, ...(store.setup.macro_parameters || [])]) {
    if (!p.name.toLowerCase().includes(query)) continue;
    // Older servers already expose MMU_TEST_CONFIG section names, even when
    // owner metadata is unavailable. Never misclassify these as "Other".
    const label = p.macro ? `Macro · ${p.macro}`
      : p.scope === 'machine' || p.group === 'Machine Wide' ? 'Machine wide'
      : p.scope === 'other' || p.group?.startsWith('Other') ? 'Other calibration'
      : p.group || p.section || 'Parameters';
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(p);
  }
  $("parameter").replaceChildren(...[...groups].map(([label, matches]) => {
    const group = document.createElement('optgroup');
    group.label = label;
    if (matches[0]?.macro) group.dataset.macro=matches[0].macro;
    const sections = new Map();
    for (const p of matches) {
      const section = p.section || '';
      if (!sections.has(section)) sections.set(section, []);
      sections.get(section).push(p);
    }
    for (const [section, parameters] of sections) {
      if (section) {
        const heading = document.createElement('option');
        heading.disabled = true;
        heading.value = '';
        heading.className = 'parameter-section';
        heading.textContent = section;
        group.append(heading);
      }
      for (const p of parameters) {
        const option = document.createElement('option');
        option.value = p.id || p.name;
        option.textContent = p.name;
        group.append(option);
      }
    }
    return group;
  }));
  if ([...$("parameter").options].some((o) => !o.disabled && o.value === previous))
    $("parameter").value = previous;
  value();
}
function selectedParameter() {
  return [...(store.setup?.parameters || []), ...(store.setup?.macro_parameters || [])]
    .find(p => (p.id || p.name) === $("parameter").value);
}
function value() {
  const p = selectedParameter();
  $("apply").textContent = p?.macro ? 'Apply macro variable' : 'Apply MMU_TEST_CONFIG';
  $("value").value = p?.macro ? p.literal : p
    ? Array.isArray(p.value)
      ? p.value.join(",")
      : (p.value ?? "")
    : "";
}
async function selectDimension(event, pressed = null) {
  const target = pressed ? {dataset:pressed} : event.target.closest('[data-parameter]');
  if (!target) return;
  if (event.type === 'keydown' && !['Enter', ' '].includes(event.key)) return;
  event.preventDefault();
  expandPanel($('runtime-parameters'));
  try {
    if (target.dataset.macro) {
      $('filter').value='';
      filter();
      const menu=$('parameter');
      const name=target.dataset.macro.trim().split(/\s+/)[0].toUpperCase();
      const groups=[...menu.querySelectorAll('optgroup')];
      const group=[name+'_VARS','_'+name+'_VARS',name].map(candidate=>groups.find(item=>item.dataset.macro?.toUpperCase()===candidate)).find(Boolean);
      if (!group) { message('This macro has no editable variables in the current configuration.',true); return; }
      menu.scrollIntoView({block:'nearest'});
      menu.focus();
      menu.style.setProperty('--macro-picker-padding','400px');
      menu.showPicker();
      requestAnimationFrame(()=>group.scrollIntoView({block:'start',inline:'nearest'}));
      return;
    }
    if (Number(target.dataset.unit) >= 0) $('unit').value = target.dataset.unit;
    await refresh();
    $('filter').value = '';
    filter();
    const id = target.dataset.parameter;
    if (![...$('parameter').options].some(option => option.value === id)) {
      message('This item has no editable parameter in the current configuration.', true);
      return;
    }
    $('parameter').value = id;
    value();
    $('value').focus();
    $('value').select();
    $('parameter').scrollIntoView({block: 'nearest'});
    message('Parameter selected. Apply to update the live configuration.');
  } catch (error) { message(error.message, true); }
}
// A scene that is animating is redrawn before the button comes up, so no click follows: the link or gate is taken
// at the press and followed at the release, where a picker it opens stays open
let pressedLink=null, pressedGate=null;
// A TD-1 scanner and a unit's shared NFC reader have menus of their own: a scanner in the path is known by its gate,
// the off-path one and the reader, both in a unit's footer, by their unit
const SCANNERS='[data-part="td1"],[data-part="td1-reader"],[data-part="td1-pending"],[data-part="td1-waiting"],[data-part="nfc-reader"]';
const scannerOf=element=>{
  const scanner=element.closest(SCANNERS);
  if (!scanner) return null;
  if (scanner.dataset.part === 'nfc-reader') return {nfc:Number(scanner.dataset.unit)};
  if (scanner.dataset.part === 'td1') return {gate:Number(scanner.dataset.gate)};
  // A reading waiting shows on the selected unit, which need not be the scanner's
  const units=(unitInfo(store.unitObjects,-1) || []).filter(unit=>unit.td1Device), shown=Number(scanner.closest('[data-unit]')?.dataset.unit);
  const owner=units.find(unit=>unit.index===shown) ?? units[0];
  return owner ? {offpath:owner.index} : null;
};
$('scene').addEventListener('mousedown', event=>{
  const target=event.button === 0 ? event.target.closest('[data-parameter]') : null;
  pressedLink=target ? {...target.dataset} : null;
  if (target) event.preventDefault();
  const gate=event.button === 0 && !target ? event.target.closest('[data-part="espooler"],[data-part="gate-status-pill"]') : null;
  pressedGate=gate ? ('bypass' in gate.dataset ? BYPASS : Number(gate.dataset.gate)) : event.button === 0 && !target ? scannerOf(event.target) : null;
});
$('scene').addEventListener('mouseup', event=>{
  const link=pressedLink, gate=pressedGate;
  pressedLink=pressedGate=null;
  // after the click, if one follows: it would close the picker again
  if (link && event.button === 0) setTimeout(()=>selectDimension(event,link));
  if (gate !== null && event.button === 0 && !store.offline) gateMenuView.open(gate,event.clientX,event.clientY);
});
// The action menu on a gate's spool or number, while connected to a printer or the simulator
const gateMenuView=createGateMenu($('scene').parentNode,{
  items:gate=>{
    const connected=!store.offline && store.socket?.readyState===1;
    if (typeof gate !== 'object') return gateMenu(store.unitObjects,gate,connected);
    return gate.nfc === undefined ? td1Menu(store.unitObjects,gate,connected) : nfcMenu(store.unitObjects,gate.nfc,connected);
  },
  title:gate=>typeof gate !== 'object' ? (gate === BYPASS ? 'Bypass' : `Gate ${gate}`) : gate.nfc !== undefined ? 'NFC · shared reader'
    : gate.offpath === undefined ? `TD-1 · Gate ${gate.gate}` : 'TD-1 · off-path',
  run:script=>sendScript(script)});
store.unitObjectsChanged=()=>gateMenuView.refresh();  // What can be sent follows the printer's state
$('scene').addEventListener('keydown', selectDimension);
$('parameter').addEventListener('pointerdown',()=> $('parameter').style.removeProperty('--macro-picker-padding'));
$('parameter').addEventListener('change',()=> $('parameter').style.removeProperty('--macro-picker-padding'));
$('thm-map').addEventListener('click', selectDimension);
$('thm-map').addEventListener('keydown', selectDimension);
$('scene-macros').addEventListener('click', selectDimension);
$('scene-macros').addEventListener('keydown', selectDimension);
$('library-mode').addEventListener('click', selectDimension);
$('library-mode').addEventListener('keydown', selectDimension);
$("filter").oninput = filter;
$("parameter").onchange = value;
$("unit").onchange = () => refresh().catch((e) => message(e.message, true));
$("apply").onclick = () =>
  action(async () => {
    const p = selectedParameter();
    if (!p) return;
    const script = p.macro ? macroCommand(p.macro, p.name, $("value").value, p.value)
      : parameterCommand(Number($("unit").value), p.name, $("value").value);
    await rpc("printer.gcode.script", { script });
    await refresh();
    message("Runtime parameter applied.");
  });
const commandHistory = new CommandHistory();
$("command").addEventListener('keydown', event => {
  if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
  event.preventDefault();
  const input = event.currentTarget;
  input.value = commandHistory.navigate(event.key === 'ArrowUp' ? -1 : 1, input.value);
  input.setSelectionRange(input.value.length, input.value.length);
});
// The tool-to-gate chart, redrawn only when what it shows changes
let toolMappingShown='', toolMapLive=[], toolGroupsLive=[], toolMapState=null;
// Happy Hare sets the groups itself from the gate map where it is told to, and ignores any it is given
const groupsEditable=()=>!Number(store.setup?.parameters?.find(parameter=>parameter.name==='endless_spool_auto_groups')?.value);
// The map can be changed while the chart shows the printer as it is now
const toolMapEditable=()=>!store.offline && store.socket?.readyState===1 && isIdentified() && store.unitObjects.mmu?.enabled !== false
  && (store.viewMode==='live' ? store.replay.following : store.live && !store.paused && !store.playing);
const ttgEdit=createTtgEdit({svg:$('ttg-map'),panel:$('tool-mapping'),mapOf:()=>toolMapLive,groupsOf:()=>toolGroupsLive,editable:toolMapEditable,
  redraw:()=>renderToolMapping(toolMapState),run:commands=>commands.forEach(sendScript),
  ask:(apply,keep)=>confirmAction('Apply the changes to the tool map and endless spool groups?','Apply',apply,{cancel:'Keep editing',cancelled:keep})});
$('ttg-reset').onclick=()=>confirmAction('Reset the tool to gate map and the endless spool groups to their configured defaults?','Reset',()=>ttgEdit.reset());
$('ttg-undo').onclick=()=>ttgEdit.undo();
// The Spoolman library: read through Moonraker, which passes on none of Spoolman's changes, so it is read again
// when the panel opens, when the gate map's spools change, when Moonraker says something of Spoolman, and now and then
const library={available:false,hostname:'',spools:null,error:'',version:0,gates:'',shown:'',reading:false};
const libraryOpen=()=>library.available && !store.offline && !$('spool-library').classList.contains('collapsed');
async function probeLibrary() {
  Object.assign(library,{available:false,spools:null,error:'',gates:''});
  const [info,printer]=await Promise.all([rpc('server.info').catch(()=>null),rpc('printer.info').catch(()=>null)]);
  library.available=Boolean(info?.components?.includes('spoolman'));
  library.hostname=printer?.hostname || '';
  refreshLibrary();
}
async function refreshLibrary() {
  if (!libraryOpen() || library.reading || store.socket?.readyState!==1) return;
  library.reading=true;
  try {
    const status=await rpc('server.spoolman.status');
    const reply=status?.spoolman_connected ? await rpc('server.spoolman.proxy',spoolsQuery) : null;
    library.error=!reply ? 'Spoolman is not connected.' : reply.error ? `Spoolman: ${reply.error.message || reply.error.status_code}` : '';
    library.spools=reply && !reply.error && Array.isArray(reply.response) ? reply.response : [];
  } catch (error) { library.error=error.message; library.spools=[]; }
  library.reading=false;
  library.version++;
  draw();
}
// The spools are sized to the wall: see rackLayout. What the wall would be on a page at its full width is the wall as
// it is and the width the page has lost, while the page still has its two columns
function sizeLibrary() {
  const wall=$('spool-wall'), page=document.querySelector('main'), style=getComputedStyle(page);
  const rack=$('spool-rack'), width=rack.clientWidth-parseFloat(getComputedStyle(rack).paddingLeft)-parseFloat(getComputedStyle(rack).paddingRight);
  if (!(width > 0)) return;
  // A panel set to half the main area's width holds eight to a shelf
  const card=$('spool-library'), half=card.classList.contains('half') && !card.classList.contains('library-drawer') && card.offsetWidth < card.parentElement.clientWidth*.75;
  if (!half && style.gridTemplateColumns.trim().split(/\s+/).length > 1) library.fullWidth=width+Math.max(0,parseFloat(style.maxWidth)-parseFloat(style.width));
  const layout=half ? rackLayout(width,width,8,8) : rackLayout(width,library.fullWidth || width);
  wall.style.setProperty('--unit',`${(layout.unit*.999).toFixed(3)}px`);
}
new ResizeObserver(sizeLibrary).observe($('spool-library'));
function renderLibrary(view) {
  const card=$('spool-library');
  library.state=view.state;
  card.hidden=!library.available || store.offline;
  $('library-layout').closest('label').hidden=!library.available;
  // Where nothing can be dragged, nothing offers to be
  document.body.classList.toggle('spools-fixed',!canAssign(store.unitObjects.mmu?.spoolman_support));
  if (card.hidden || card.classList.contains('collapsed')) return;
  const gateSpoolIds=view.state?.gate_map?.spool_id || [], units=view.unitInfo || [], settings=sceneSettings();
  const mode=store.offline ? '' : spoolmanModeLine(store.unitObjects.mmu?.spoolman_support);
  const modeLinked=sceneLinksActive({offline:store.offline,connected:isIdentified(),running:false});
  sizeLibrary();
  const gates=gateSpoolIds.join(',');
  // Read again shortly after: Happy Hare tells Spoolman of a gate's spool after the gate map has changed
  if (gates!==library.gates) { library.gates=gates; refreshLibrary(); setTimeout(refreshLibrary,3000); }
  const style=document.querySelector('input[name=spool-style]:checked')?.value || 'cardboard-windowed';
  const key=[library.version,gates,units.map(unit=>unit.display_name).join(','),library.hostname,style,settings.spoolRealism,library.error,mode,modeLinked,$('library-filter').value,$('library-color').value].join('|');
  if (key===library.shown) return;
  library.shown=key;
  const entries=libraryEntries(library.spools,{gateSpoolIds,units,hostname:library.hostname});
  library.entries=entries;
  const shown=filterEntries(entries,{text:$('library-filter').value,color:$('library-color').value});
  $('library-mode').hidden=!mode;
  const parts=spoolmanModeParts(store.unitObjects.mmu?.spoolman_support);
  $('library-mode').innerHTML=!mode ? '' : !modeLinked ? escape(mode)
    : `<span class="library-mode-link" role="button" tabindex="0" data-parameter="spoolman_support" aria-label="Edit spoolman_support">${escape(parts.label)}</span> · ${escape(parts.note)}`;
  $('library-status').hidden=!library.error;
  $('library-status').textContent=library.error;
  $('library-count').textContent=!library.spools ? '' : shown.length===entries.length ? `${entries.length} spool${entries.length===1 ? '' : 's'}` : `${shown.length} of ${entries.length} spools`;
  $('spool-rack').innerHTML=spoolLibraryMarkup(shown,{style,realism:settings.spoolRealism});
}
$('library-refresh').onclick=refreshLibrary;
$('library-color').append(...COLOR_NAMES.map(name=>new Option(name,name)));
$('library-filter').oninput=draw;
$('library-color').onchange=draw;
// The library is a drawer at the foot of the view, two shelves deep, unless a panel of its own is chosen
function placeLibrary() {
  const card=$('spool-library'), view=$('scene').closest('.card'), drawer=$('library-layout').checked;
  card.classList.toggle('card',!drawer);
  card.classList.toggle('library-drawer',drawer);
  if (drawer) view.append(card); else view.after(card);
  sizeLibrary();
  draw();
}
$('library-layout').checked=settings.get('libraryLayout')==='drawer';
// As a drawer its title opens and shuts it, as its arrow does
$('spool-library').querySelector('h2').onclick=()=>{
  const card=$('spool-library');
  if (card.classList.contains('library-drawer')) card.querySelector('.collapse-toggle')?.click();
};
$('library-layout').onchange=placeLibrary;
placeLibrary();
// A spool is dragged from the rack to a gate, between gates, or from a gate back to the rack: see spool-drop.js
const spoolStyle=()=>({style:document.querySelector('input[name=spool-style]:checked')?.value || 'cardboard-windowed',realism:sceneSettings().spoolRealism});
function draggedSpool(element) {
  if (store.offline || store.socket?.readyState!==1 || !canAssign(store.unitObjects.mmu?.spoolman_support)) return null;
  const state=library.state, map=state?.gate_map || {};
  if (element.classList.contains('library-spool')) {
    const spool=library.entries?.find(entry=>entry.id===Number(element.dataset.spoolId));
    return spool && !(spool.place && !spool.place.here) ? {spool,fromGate:null} : null;
  }
  const gate=Number(element.dataset.gate), id=map.spool_id?.[gate];
  if (!(id > 0) || 'bypass' in element.dataset) return null;
  // A spool Spoolman has not told of is carried as the gate describes it
  const spool=library.entries?.find(entry=>entry.id===id) || {id,color:state.gate_colors?.[gate],alpha:state.gate_color_alpha?.[gate] || 'ff',colored:true,
    material:map.material?.[gate] || '',name:map.filament_name?.[gate] || '',vendor:map.vendor?.[gate] || '',temperature:map.temperature?.[gate],
    initial:map.initial_weight?.[gate],remaining:map.remaining_weight?.[gate],percent:state.spool_percentages?.[gate] ?? null};
  return {spool:{...spool,place:{here:true,gate}},fromGate:gate};
}
function refusedSpool(element) {
  const context={mode:store.unitObjects.mmu?.spoolman_support,connected:!store.offline && store.socket?.readyState===1};
  if (element.classList.contains('library-spool')) return dragRefusal({...context,place:library.entries?.find(entry=>entry.id===Number(element.dataset.spoolId))?.place});
  const gate=Number(element.dataset.gate);
  if ('bypass' in element.dataset) return '';
  return dragRefusal({...context,gate,spoolId:library.state?.gate_map?.spool_id?.[gate]});
}
const spoolDrag=createSpoolDrag({wall:$('spool-wall'),library:$('spool-library'),aside:$('library-mode'),scene:$('scene'),sourceOf:draggedSpool,refusal:refusedSpool,
  actionFor:(source,target)=>{
    const mmu=store.unitObjects.mmu || {};
    return dropAction(source,target,{mode:mmu.spoolman_support,connected:!store.offline && store.socket?.readyState===1,enabled:mmu.enabled,
      loadedGate:mmu.filament_pos > 0 ? mmu.gate : -1,gateSpoolIds:mmu.gate_spool_id || library.state?.gate_map?.spool_id || [],gateStatus:mmu.gate_status || []});
  },
  ghost:source=>spoolGhostMarkup(source.spool,spoolStyle()),
  run:action=>action.commands.forEach(sendScript)});
$('spool-library').addEventListener('click',event=>{ if (event.target.closest('.collapse-toggle')) setTimeout(()=>{ refreshLibrary(); draw(); }); });
setInterval(refreshLibrary,30000);
function renderToolMapping(state) {
  const map=state?.gate_map, numGates=realGates(state);
  toolMapState=state; toolMapLive=map?.ttg_map || []; toolGroupsLive=map?.endless_spool_groups || [];
  const edit=ttgEdit.state();
  const inputs={numGates,ttgMap:mappedWith(toolMapLive,edit.edits),groups:mappedWith(toolGroupsLive,edit.groupEdits),gateStatus:state?.gate_status || [],tool:state?.tool ?? -1,gate:state?.gate ?? -1,
    editing:edit.editing,selection:edit.selection,interactive:toolMapEditable(),groupsEditable:groupsEditable(),edited:edit.edited};
  const key=JSON.stringify(inputs);
  if (key===toolMappingShown) return;
  toolMappingShown=key;
  $('tool-mapping').hidden=!numGates;
  $('ttg-editing').hidden=!edit.editing;
  $('ttg-undo').hidden=!edit.edited;
  $('ttg-reset').hidden=edit.editing;
  $('ttg-reset').disabled=!inputs.interactive;
  $('ttg-map').classList.toggle('editable',inputs.interactive);
  if (!numGates) return;
  const {viewBox,markup}=ttgMapChart(inputs);
  $('ttg-map').setAttribute('viewBox',viewBox);
  $('ttg-map').innerHTML=markup;
}
const TOOLHEAD_OBJECTS={toolhead:['position','axis_minimum','axis_maximum','homed_axes'],gcode_move:['position','gcode_position'],motion_report:['live_position']};
const TOOLHEAD_MACRO_FIELDS=['park_toolchange','park_runout','park_pause','park_cancel','park_complete','pre_unload_position','post_form_tip_position','pre_load_position',
  'min_toolchange_z','pin_loc_xy','pin_loc_compressed_xy','pin_park_dist','cutting_axis','safe_margin_xy','purge_x','y_offset','brush_start','brush_width','brush_y_offset',
  'brush_clearance_x','enable_shaker','shaker_pos_x','tray_top','purge_start','brush_top','shaker_arm_z','saved_xyz','saved_pos','next_xy','next_pos','toolchange_z'];
let toolheadTrail=NO_TRAIL, toolheadShown='';
function sampleToolhead() {
  const status=liveToolhead(store.liveState.objects);
  if (status) toolheadTrail=trailStep(toolheadTrail,status.head,status.active);
}
// The macros' variables as a recording's state holds them, by macro
function recordedMacros(state) {
  const macros={};
  for (const [key,value] of Object.entries(state?.configuration?.macros || {})) {
    const [,name,variable]=key.split(':');
    (macros[name] ||= {})[variable]=value;
  }
  return macros;
}
// What the panel draws: the printer as its status has it in the Live view, the recording's moves in the Telemetry view
function toolheadSource(view) {
  const status=store.offline ? null : liveToolhead(store.liveState.objects);
  if (store.viewMode==='live') return status && {...status,path:toolheadTrail.path};
  const travel=store.sourceReplay?.facts?.printer?.toolhead;
  // A Happy Hare that records no toolhead moves still has its plate, positions and toolhead from status
  if (!travel) return status && {...status,path:[],note:'This Happy Hare does not record toolhead moves'};
  const playing=store.playing?.event===view.event;
  const shown=pathShown(view.event,store.sourceReplay.moves,playing ? store.playing.fraction ?? 0 : 1);
  // Caught up with an idle printer, the toolhead is where status has it rather than at the end of the last recorded move
  const head=view.atLatest && status?.head && !status.active && !store.sourceReplay.pending.size ? status.head : shown.head;
  return {limits:{min:travel.axis_minimum,max:travel.axis_maximum},origin:shown.path.at(-1)?.origin || status?.origin || [0,0,0],
    macros:recordedMacros(view.state),path:shown.path,head,
    note:store.sourceReplay.moves.length ? '' : store.offline ? 'This recording has no toolhead moves' : ''};
}
$('thm-corner').onchange=draw;
// The names keep their size as the chart narrows, so it is drawn again at its new width
new ResizeObserver(()=>draw()).observe($('thm-map'));
function renderToolheadMovement(view) {
  const source=toolheadSource(view), corner=$('thm-corner').value;
  const zMarks=source ? heightMarks(source.macros) : [];
  // What it parked for is Happy Hare's to say, and a recording does not hold it
  const status=source ? parkStatus(source.macros,store.viewMode==='live' ? source.operation : '',Number(view.state?.filament?.retracted_length) || 0) : '';
  const inputs=source && {limits:source.limits,origin:source.origin,markers:keyPositions(source.macros,source.limits),path:source.path,head:source.head,
    zMarks,flipX:corner.endsWith('right'),flipY:corner.startsWith('rear'),text:source ? Number(textScale($('thm-map').clientWidth,$('thm-map').clientHeight,source.limits,nameRoom(zMarks)).toFixed(2)) : 1};
  const key=JSON.stringify([inputs,source?.note,status]);
  if (key===toolheadShown) return;
  toolheadShown=key;
  $('toolhead-movement').hidden=!source;
  if (!source) return;
  $('thm-readout').textContent=positionText(source.head);
  $('thm-status').textContent=status;
  $('thm-note').textContent=source.note || '';
  $('thm-note').hidden=!source.note;
  const {viewBox,markup}=toolheadMapChart(inputs);
  $('thm-map').setAttribute('viewBox',viewBox);
  $('thm-map').style.setProperty('--thm-text',inputs.text);
  $('thm-map').innerHTML=markup;
}
// A command sent from this page is watched; commands from elsewhere never move a paused view
function sendScript(script) {
  if (store.viewMode==='playback') followLive();
  scrollConsoleToEnd();
  // Not under the busy lock: a second command (a pause, an emergency stop) must go through while the first runs.
  rpc("printer.gcode.script", { script }).catch((e) => { if (!consoleEndsWith(e.message)) consoleLine(e.message, 'error'); });
  if (store.socket.readyState === WebSocket.OPEN) commandHistory.add(script);
  draw();
}
$('pause-unlock').onclick=()=>sendScript('MMU_UNLOCK');
$('pause-resume').onclick=()=>sendScript('RESUME');
$("command-form").onsubmit = (event) => {
  event.preventDefault();
  const script = $("command").value.trim();
  if (!script) return;
  sendScript(script);
  if (store.socket.readyState === WebSocket.OPEN) $("command").value = "";
};
// Progress and errors from the simulator's own controls show beside them
function simulatorMessage(text, error = false) {
  $("simulator-message").textContent = text;
  $("simulator-message").hidden = !text;
  $("simulator-message").classList.toggle("error", error);
}
const simulatorAction = (fn) =>
  action(async () => {
    try {
      await fn();
    } catch (e) {
      simulatorMessage(e.message, true);
      throw e;
    }
  }, false);
$("restart").onclick = () =>
  simulatorAction(async () => {
    if (!$("profiles").value) throw Error("Choose a profile first.");
    simulatorMessage("Restarting simulator…");
    await sim.restart({ profile: $("profiles").value });
    $("unit").value = "0";
    await refresh();
    simulatorMessage("Fresh profile session started.");
  });
$("load-config").onclick = () => $("files").click();
$("files").onchange = () =>
  simulatorAction(async () => {
    const chosen = [...$("files").files].filter((f) => f.name.endsWith(".cfg"));
    $("files").value = "";
    if (!hasMmuConfig(chosen.map((f) => f.webkitRelativePath || f.name)))
      throw Error("No Happy Hare configuration in that folder. Choose the folder holding printer.cfg, or its mmu folder.");
    const files = await Promise.all(
      chosen.map(async (f) => ({
        name: f.webkitRelativePath || f.name,
        text: await f.text(),
      })),
    );
    simulatorMessage("Loading configuration…");
    await sim.restart({ files });
    $("unit").value = "0";
    await refresh();
    simulatorMessage("Configuration loaded.");
  });
// Temporary visual-debug clock: telemetry and simulator execution keep their original timing.
let animationRate=1, animationTime=0, animationRealTime=performance.now();
function animationNow() {
  const now=performance.now();
  animationTime+=(now-animationRealTime)*animationRate;
  animationRealTime=now;
  return animationTime;
}
const scene=createScene($('scene'), {now:animationNow, requestFrame:draw,
  rackHeld:()=>!$('console-tooltip').hidden || gateMenuView.isOpen() || spoolDrag.active(), rackMoved:()=>gateMenuView.close()});
// Gate lanes and spool columns share the same spacing.
function currentIndex() {
  return store.live ? Math.max(0, store.events.findIndex(e => e.seq === (store.playing?.event.seq || store.played))) : store.cursor;
}
function followTrace() {
  const view = $("trace"), index = currentIndex();
  const sequence = store.events[index]?.seq;
  for (const row of view.children) {
    const selected = Number(row.dataset.seq) === sequence;
    row.classList.toggle('selected', selected);
    if (selected) row.setAttribute('aria-current', 'step');
    else row.removeAttribute('aria-current');
  }
  const row = [...view.children].find(row => Number(row.dataset.seq) === sequence);
  if (row) {
    const box = row.getBoundingClientRect(), bounds = view.getBoundingClientRect();
    if (box.top < bounds.top) view.scrollTop -= bounds.top - box.top;
    else if (box.bottom > bounds.bottom) view.scrollTop += box.bottom - bounds.bottom;
  }
}
function seek(index) {
  store.pauseAfterStep = false; store.nextStepAt = 0;
  scene.resetSpoolArrows();
  store.cursor = Math.max(0, Math.min(index, store.events.length - 1));
  if (!store.offline && store.cursor === store.events.length - 1) return followLive();   // The end is the stream
  store.live = false; store.paused = true; store.replayingHistory = true; store.playing = null; store.sensorPulse = null;
  draw(); followTrace();
}
// UI, telemetry, and animation changes share the existing frame loop.
function draw() { store.sceneDirty=true; }
// What was switched from here holds until the stream's next record, which says how every sensor is
function sensorsSwitched() {
  const at=`${store.sourceReplay.session}:${store.sourceReplay.sequence}`;
  if (store.sensorsSwitched.at!==at) store.sensorsSwitched={at,sensors:{}};
  return store.sensorsSwitched;
}
function idleOverlay() {
  const last=store.events.at(-1);
  if (!store.statusSensors || !last || !overlayAllowed({viewMode:store.viewMode,offline:store.offline,live:store.live,paused:store.paused,playing:store.playing,caughtUp:store.played>=last.seq,
      pendingMoves:store.sourceReplay.pending.size})) return null;
  const switched=sensorsSwitched();
  const key=`${switched.at}:${JSON.stringify(store.statusSensors)}:${JSON.stringify(switched.sensors)}`;
  if (store.overlayCache.key!==key) store.overlayCache={key,state:overlaySnapshot(store.sourceReplay,store.statusSensors,switched.sensors)};
  return store.overlayCache.state;
}
function sceneSettings() {
  return {spoolSpacing:spoolSpacingPixels(Number($('spool-spacing').value)), spoolAngle:Number($('spool-angle').value),
    spoolRealism:$('spool-realism').checked, heatingPreview:$('heating-preview').checked, unitLogos:$('unit-logos').checked, unitNames:$('unit-names').checked, toolNumbers:$('tool-numbers').checked,
    previewGateCount:Number($('preview-gate-count').value), nozzleDiameter:Number($("nozzle-diameter").value)};
}
// Klipper's time for the state drawn, for a countdown to a deadline it carries: now where the printer's present state
// is shown, else the moment of the recorded step, or of the last update folded into it
function sceneClock(event) {
  const connected=!store.offline && store.socket?.readyState===1 && Number.isFinite(store.liveState.eventtime);
  const latest=store.viewMode==='live' || (store.live && !store.paused && !store.playing && store.played >= store.events.at(-1)?.seq);
  return connected && latest ? {now:store.liveState.eventtime+performance.now()/1000-store.liveReceived,running:true}
    : {now:(event?.settled_state ? event.settled_time : null) ?? event?.time ?? null,running:false};
}
// Everything one frame draws from, derived once: the scene, the controls and the readout all take it.
function currentView() {
  store.cursor = Math.max(0, Math.min(store.cursor, store.events.length - 1));
  const running = store.viewMode==='playback' && store.live && !store.paused && (store.playing || store.played < store.events.at(-1).seq);
  const index = currentIndex();
  const e = store.viewMode==='live' ? {state:store.displayed,seq:0,kind:'state'} : store.live ? (store.playing?.event || store.events.find(e=>e.seq===store.played) || store.events.at(-1)) : store.events[store.cursor];
  const s = idleOverlay() || (store.live && store.displayed ? store.displayed : (e.settled_state || e.state)),
    gate = s.gate >= 0 ? s.gate : 0;
  const eventIndex = store.events.indexOf(e), eventsBehind = store.events.length - 1 - eventIndex;
  if (store.live && !store.paused && !store.playing && eventsBehind === 0) store.replayingHistory = false;
  // A move that has started is not drawn until its outcome arrives: say so, and which move it is
  const awaited = store.viewMode==='live' ? null : [...(store.sourceReplay?.pending.values() || [])].at(-1)?.start;
  const modeLabel = streamLabel({paused:store.paused, live:store.live, playing:Boolean(store.playing), behind:eventsBehind, offline:store.offline, awaiting:Boolean(awaited)});
  // Bookkeeping events must not clear the last animated movement's annotation.
  const annotatedEvent = store.viewMode==='live' ? e : annotatedStep(store.events, e, !store.live || store.paused);
  const moveReason = stepHeading(modeLabel === WAITING ? awaited : annotatedEvent);
  const connected = store.socket?.readyState===1;
  return {viewMode:store.viewMode, offline:store.offline, live:store.live, paused:store.paused, playing:store.playing, played:store.played, events:store.viewMode==='live' ? [] : store.events, sensorPulse:store.sensorPulse, event:e, state:s,
    extruderTarget:store.offline ? null : extruderTarget(store.unitObjects,s.filament?.extruder),
    clock:sceneClock(e), spools:store.offline ? null : library.entries,
    unitInfo:store.offline && store.viewMode==='playback' ? recordedUnitInfo(store.sourceRecords[0],s.gate) : unitInfo(store.unitObjects,s.gate),
    homing:store.viewMode==='live' && !store.replay.following ? s.homing : store.liveTarget?.homing, simulator:isSimulator(), connected:isIdentified(), running, index, count:store.events.length, pauseAfterStep:store.pauseAfterStep,
    previousToolchange:toolchangeIndex(store.events, index, -1) >= 0, nextToolchange:toolchangeIndex(store.events, index, 1) >= 0,
    modeText: store.viewMode==='live' ? `Live view · ${connected ? s.action || s.filament_pos_name : 'Disconnected'}`
      : `Telemetry playback · ${modeLabel} · event ${annotatedEvent.seq}` + (moveReason ? ` · ${moveReason}` : ''),
    positionText: [gateName(s,gate), s.filament_pos_name || "Unknown state", positionLabel(s)].filter(Boolean).join(' · '),
    timelineValue: store.live ? eventIndex : store.cursor,
    atLatest: store.viewMode==='live' || (store.live && !store.paused && !store.playing && store.played >= store.events.at(-1)?.seq),
    ...(store.viewMode==='live' ? statusControls(s,connected) : {})};
}
// The same controls replay the status updates the capture panel lists
function statusControls(s,connected) {
  const replay=store.replay, what=connected || store.offline ? s.action || s.filament_pos_name : 'Disconnected';
  const mode=replay.playing ? 'Playing' : replay.following ? 'End of recording ·' : 'Paused at';
  return {running:Boolean(replay.playing) && !replay.playing.once, stepping:replay.stepping, index:replay.index, count:replay.count, pauseAfterStep:false,
    previousToolchange:replay.toolchange(-1)>=0, nextToolchange:replay.toolchange(1)>=0, timelineValue:replay.index,
    modeText:replay.following && !store.offline ? `Live view · ${what}`
      : `Status playback · ${mode} update ${replay.entries[replay.applying]?.seq ?? 0} of ${replay.entries.at(-1)?.seq ?? 0} · ${what}`};
}
function renderScene() {
  if (store.viewMode==='live' ? !store.displayed : !store.events.length || store.historyPending) return;
  const view=currentView();
  renderControls(view);
  if (store.viewMode==='live') {
    const replay=store.replay;
    // Following, the play button pauses on the latest update; there is nothing after it to play
    $('replay').disabled=!replay.count;
    $('live').disabled=replay.following;
    $('status-timeline').value=replay.index;
    highlightCapture(replay.entries[replay.index]?.seq,!replay.following);
  } else $('live').disabled=false;
  renderToolMapping(view.state);
  renderToolheadMovement(view);
  renderLibrary(view);
  const {warnings, unitSensors}=scene.render(view, sceneSettings());
  renderMacros(view.state, !store.offline && isIdentified());
  const live=store.viewMode==='live';
  renderPause();
  // A replayed step carries its own warnings; the printer's current ones are held until they have lasted
  renderWarning(live && !store.replay.following ? view.state.live_warnings || []
    : live ? lastingWarnings(store.liveWarnings,store.liveTarget?.live_warnings || [],performance.now(),view.state.action==='Idle') : warnings, store.viewMode==='playback' ? selectorNotice(store.events, view.event, Boolean(store.playing), store.live && !store.paused) : null);
  renderSensors(unitSensors, {offline:store.offline, atLatest:view.atLatest, editable:!store.busy && isSimulator(),
    onToggle:(name, enable)=>action(async () => {
      const {enabled}=await sim.sensor(name, enable);
      sensorsSwitched().sensors[name]=enabled ?? enable;
      draw();
      message(`Sensor ${name} ${enable ? 'enabled' : 'disabled'}.`);
    })});
  renderDevices(view.state);
}
// What a trace row shows, as one string: a row is rebuilt only when this changes
const bowdenSpeed=()=>$('compress-bowden').checked ? 4 : $('compress-bowden-2').checked ? 2 : 1;
function traceRowKey(e, showDetails, compressed) {
  return [showDetails, compressed && e.fast_bowden, traceText(e), e.label || e.telemetry?.start?.label, e.origin,
    Boolean(e.telemetry?.outcome), (e.changes || []).map(c=>`${c.name}=${JSON.stringify(c.after)}`).join()].join('|');
}
let traceRows=new Map();
function traceRow(e, {showDetails, records, expanded}) {
  const internal = isInternalUpdate(e);
  const row = document.createElement(internal ? 'details' : 'div');
  row.dataset.seq = e.seq;
  const b = document.createElement(internal ? 'summary' : 'button');
  if (!internal) { row.className='trace-event'; row.append(b); }
  if (internal) { row.className = 'trace-internal'; row.open = expanded.has(String(e.seq)); }
  const [sequence, time, type, ...detail] = traceText(e).split(' · ');
  const pill = document.createElement('span');
  pill.className = 'trace-type';
  pill.dataset.type = internal ? 'internal' : type;
  pill.textContent = internal ? 'internal' : type;
  b.append(`${sequence} · ${time} · `, pill);
  const reason = e.label || e.telemetry?.start?.label;
  // A move is headed by its reason or its G-code, with what it did on the lines below
  if ((e.kind === 'movement' || e.kind === 'toolhead') && reason) {
    const heading = document.createElement('strong');
    heading.textContent = reason;
    const details = document.createElement('span');
    details.className = 'trace-details';
    details.textContent = detail.join(' · ');
    b.append(' · ', heading, details);
    // Where a move that also extruded took the toolhead, on a line of its own
    if (e.kind === 'movement' && e.toolhead) {
      const path = document.createElement('span');
      path.className = 'trace-toolhead';
      path.textContent = toolheadText(e.toolhead);
      b.append(path);
    }
  } else if (internal) {
    const name = e.telemetry?.event;
    b.append(' · ' + (name && name !== 'state_delta' ? name.replaceAll('_',' ') : 'State update'));
    // A state update is listed as the status subscription lists one; anything else is shown as recorded
    const details = document.createElement(e.telemetry?.changes ? 'div' : 'pre');
    if (e.telemetry?.changes) {
      details.className='capture-body trace-changes';
      details.append(...changeRows(e.telemetry.changes).map(([heading,fields])=>statusRow(heading,fields)));
    } else details.textContent = JSON.stringify(e.telemetry || e.state, null, 2);
    row.append(b, details);
  } else b.append(` · ${detail.join(' · ')}`);
  // Detailed provenance stays in the tooltip.
  b.dataset.tooltip = [e.origin,
    e.fast_bowden && bowdenSpeed() > 1 ? 'Compressed Bowden playback' : '',
    ...(e.changes || []).map(c => `${configurationLabel(c.name)}: ${JSON.stringify(c.before)} → ${JSON.stringify(c.after)}`)]
    .filter(Boolean).join(' · ');
  if (!internal) {
    b.onclick = () => seek(store.events.findIndex(item => item.seq === e.seq));
    if (showDetails) {
      const details=document.createElement('details'), summary=document.createElement('summary'), payload=document.createElement('pre');
      details.className='trace-telemetry'; details.dataset.seq=e.seq;
      details.open=expanded.has(String(e.seq));
      summary.textContent='Telemetry details';
      const telemetry=e.kind === 'movement' ? {
        start:records.get(e.telemetry?.start?.sequence) || e.telemetry?.start,
        outcome:records.get(e.telemetry?.outcome?.sequence) || e.telemetry?.outcome
      } : records.get(e.seq) || e.telemetry || e.changes || {event:e.kind,label:e.label};
      // A state update is listed as the status subscription lists one
      if (Array.isArray(telemetry.changes) && telemetry.changes.every(change=>Array.isArray(change.path))) {
        const changes=document.createElement('div');
        changes.className='capture-body trace-changes';
        changes.append(...changeRows(telemetry.changes).map(([heading,fields])=>statusRow(heading,fields)));
        details.append(summary,changes);
      } else {
        payload.textContent=JSON.stringify(telemetry,null,2);
        details.append(summary,payload);
      }
      row.append(details);
    }
  }
  return row;
}
function renderTrace() {
  const markers=timelineMarkers(store.events);
  $('toolchange-ticks').closest('.timeline-control').classList.toggle('has-labels',markers.some(marker=>marker.label));
  $('toolchange-ticks').replaceChildren(...timelineTicks(markers,store.events.length-1));
  const view = $("trace"),
    scroll = view.scrollTop;
  const expanded = new Set([...view.querySelectorAll('details[open]')].map(row=>row.dataset.seq));
  const showDetails=$('show-internal').checked, compressed=bowdenSpeed() > 1;
  const records=new Map(showDetails ? store.sourceRecords.map(record=>[record.sequence,record]) : []);
  // Most steps are unchanged from one batch to the next: keep their rows and build only new or changed ones
  const rows=new Map();
  for (const e of showDetails ? orderedSteps(store.rawEvents) : store.events) {
    const key=traceRowKey(e, showDetails, compressed), kept=traceRows.get(e.seq);
    rows.set(e.seq, kept?.key===key ? kept : {key, row:traceRow(e, {showDetails, records, expanded})});
  }
  traceRows=rows;
  syncChildren(view, [...rows.values()].map(entry=>entry.row));
  view.scrollTop = scroll;
  followTrace();
}
$("show-internal").onchange = renderTrace;
$("beginning").onclick = () => seek(0);
$("previous").onclick = () => seek(currentIndex() - 1);
for (const [id, direction] of [['previous-toolchange', -1], ['next-toolchange', 1]]) {
  $(id).onclick = () => {
    const index = toolchangeIndex(store.events, currentIndex(), direction);
    if (index >= 0) seek(index);
  };
}
$("next").onclick = () => seek(currentIndex() + 1);
document.addEventListener('keydown', event => {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || !['ArrowLeft', 'ArrowRight'].includes(event.key)
      || !arrowKeySteps(store.viewMode==='live' ? store.replay.following : !store.paused && store.live,event.key)) return;
  if (event.target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="slider"]')) return;
  const button = $(event.shiftKey
    ? (event.key === 'ArrowLeft' ? 'play-previous' : 'play-step')
    : (event.key === 'ArrowLeft' ? 'previous' : 'next'));
  if (!button.disabled) {
    event.preventDefault();
    button.click();
  }
});
function startPlayback() {
  store.pauseAfterStep = store.holdAtEnd = false; store.nextStepAt = 0;
  if (!store.events.length) return;
  if (!store.live) {
    const event = store.events[store.cursor];
    store.played = event.seq; store.displayed = event.settled_state || event.state;
    store.playing = null;
  }
  store.paused = false; store.live = true;
  draw(); followTrace();
}
$("play-previous").onclick = () => {
  if ($("play-previous").disabled) return;
  const index = currentIndex();
  store.playing = {event:store.events[index], start:animationNow(), reverse:true,
    targetSeq:store.events[index-1].seq, fraction:1,
    selectionGrip:(store.live && store.displayed ? store.displayed : store.events[index].settled_state || store.events[index].state).mmu_gripped};
  store.displayed = interpolate(store.playing.event,1);
  store.live = true; store.paused = false; store.pauseAfterStep = true; store.replayingHistory = true;
  store.sensorPulse = null;
  draw(); followTrace();
};
$("play-step").onclick = () => {
  if ($("play-step").disabled) return;
  startPlayback();
  store.pauseAfterStep = true;
  draw();
};
$("replay").onclick = () => {
  if (store.live && !store.paused) {
    if (store.playing) store.pauseAfterStep = store.holdAtEnd = true;
    else store.paused = true;
    draw();
  } else startPlayback();
};
function followLive() {
  store.pauseAfterStep = false; store.nextStepAt = 0;
  store.replayingHistory = false;
  store.live = true; store.paused = store.offline; store.playing = null; store.sensorPulse = null;
  store.played = store.events.at(-1)?.seq || 0;
  store.displayed = store.events.at(-1)?.settled_state || store.events.at(-1)?.state;
  draw(); followTrace();
}
$("live").onclick = followLive;
// In the live view the same buttons work on the recorded status updates
for (const [id,act] of Object.entries({
  beginning:replay=>replay.seek(0),
  previous:replay=>replay.seek(replay.index-1),
  next:replay=>replay.seek(replay.index+1),
  'previous-toolchange':replay=>{ const index=replay.toolchange(-1); if (index>=0) replay.seek(index); },
  'next-toolchange':replay=>{ const index=replay.toolchange(1); if (index>=0) replay.seek(index); },
  'play-previous':replay=>replay.play(animationNow(),{reverse:true}),
  'play-step':replay=>replay.play(animationNow(),{once:true}),
  replay:replay=>replay.following || (replay.playing && !replay.playing.once) ? replay.pause() : replay.play(animationNow()),
  live:()=>followStatus()})) {
  const telemetry=$(id).onclick;
  $(id).onclick=event=>{
    if (store.viewMode!=='live') return telemetry(event);
    act(store.replay);   // Each is safe at either end of what has been recorded
    if (store.replay.following && id!=='live') followStatus();   // Played off the end
    draw();
  };
}
const seekStatus=index=>{ store.replay.seek(index); if (store.replay.following) followStatus(); draw(); };
$('status-timeline').oninput=()=>seekStatus(Number($('status-timeline').value));
$('status-capture').onclick=event=>{
  const seq=Number(event.target.closest('.capture-group')?.dataset.seq);
  const index=store.replay.entries.findIndex(entry=>entry.seq===seq);
  if (index>=0 && !event.target.closest('summary')) seekStatus(index);
};
$("timeline").oninput = () => seek(Number($("timeline").value));
// One Bowden speed and one purge speed at a time
for (const [one, other] of [['compress-bowden-2','compress-bowden'],['compress-bowden','compress-bowden-2'],['compress-purge','compress-purge-8'],['compress-purge-8','compress-purge']])
  $(one).onchange = () => { if ($(one).checked) $(other).checked=false; if (one.includes('bowden')) renderTrace(); };
initSpoolPicker(draw);
$('preview-gate-count').oninput=draw;
$('heating-preview').onchange=draw;
$('unit-logos').onchange=draw;
$('unit-names').onchange=draw;
$('tool-numbers').onchange=draw;
$("slow-animation").onchange = () => {
  animationNow();
  animationRate=$("slow-animation").checked ? .1 : 1;
};
$("show-dimensions").onchange = () => {
  $("scene").classList.toggle('hide-dimensions', !$("show-dimensions").checked);
};
$("nozzle-diameter").onchange = () => draw();
function download(text,name) {
  const url = URL.createObjectURL(new Blob([text],{type:'application/x-ndjson'}));
  const link = document.createElement('a');
  link.href=url; link.download=name; link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function downloadTelemetry() {
  const records = store.sourceRecords;
  if (!records.length) return message('No telemetry captured yet', true);
  const units = records[0].console_units || savedUnits(store.unitObjects.mmu_machine);
  download(records.map((r,i)=>JSON.stringify(i === 0 && units ? {...r,console_units:units} : r)).join('\n')+'\n','happy-hare-motion.jsonl');
}
$('save-motion').onclick = downloadTelemetry;
$('save-status').onclick = () => download(store.statusLog.serialize(),'happy-hare-status.jsonl');
// A saved status capture: the same steps, rebuilt from the updates as a subscription would have
function loadStatusCapture(log) {
  const liveState=new LiveState(), objects={};
  liveState.seed(log.config); liveState.restore(log.start);
  let previous=null;
  const steps=log.records.map(({status,eventtime})=>{
    mergeStatus(objects,status);
    const state=liveState.accept(status,eventtime);
    if (state) {
      const same=previous?.unit===state.unit && previous.gate===state.gate && state.gate>=0;
      state.motors=liveMotors(previous,state,same ? state.tips[state.gate]-previous.tips[state.gate] : 0);
      previous=state;
    }
    return {status,eventtime,state,memory:liveState.memory()};
  });
  if (!previous) throw Error('This status capture holds no MMU status to show');
  return {liveState,objects,steps,last:previous,config:log.config,start:log.start};
}
// Both panels say how much they keep, which is the window size chosen
function renderWindowTooltips() {
  const size=historyLimit().toLocaleString('en-US');
  for (const [id,text] of [
    ['trace-title',`Replay inspects history without rewinding the running simulator. Up to ${size} events are kept, the Event window size in Settings: past that the capture starts again from the current state. A restart begins a new capture.`],
    ['capture-title',`Every change the status subscription reports for the mmu objects, as it arrives · the latest 500 rows are listed, and the latest ${size} updates are kept for replay, the Event window size in Settings.`]]) {
    $(id).dataset.tooltip=text; $(id).setAttribute('aria-description',text);
  }
}
renderWindowTooltips();
$('status-history').onchange=()=>{
  renderWindowTooltips();
  store.replay.resize(historyLimit());
  if (store.replay.count) store.statusLog.trim(store.replay.entries[0].seq);
  renderStatusTimeline();
  draw();
};
$('load-telemetry').onclick = () => $('telemetry-file').click();
$('telemetry-file').onchange = () => loadRecording($('telemetry-file').files[0]);
// A recording dropped on the Connection panel loads as one chosen with the button does
const fileDragged = event => [...(event.dataTransfer?.types || [])].includes('Files');
const dropPanel = $('connection-panel');
dropPanel.ondragover = event => { if (fileDragged(event)) { event.preventDefault(); event.dataTransfer.dropEffect='copy'; dropPanel.classList.add('drop-target'); } };
dropPanel.ondragleave = event => { if (!dropPanel.contains(event.relatedTarget)) dropPanel.classList.remove('drop-target'); };
dropPanel.ondrop = event => {
  if (!fileDragged(event)) return;
  event.preventDefault(); dropPanel.classList.remove('drop-target');
  loadRecording(recordingFile(event.dataTransfer.files));
};
// One dropped beside the panel must not make the browser leave the page to open it
for (const type of ['dragover','drop']) window.addEventListener(type,event=>{ if (fileDragged(event)) event.preventDefault(); });
async function loadRecording(file) {
  if (!file) return;
  try {
    if (file.size > 32*1024*1024) throw Error('Telemetry file exceeds 32 MB');
    const records = parseRecords(await file.text());
    const capture = isStatusCapture(records) ? loadStatusCapture(StatusLog.parse(records)) : null;
    const replay = new TelemetryReplay();
    if (!capture) replay.accept(checkTelemetry(records)); // Validate completely before replacing the current view.
    if (!store.offline && store.socket?.readyState===1) rpc('printer.objects.subscribe',{objects:{}}).catch(()=>{}); // Not awaited: a long G-code would hold the load up
    await telemetryStream.stop();
    store.modeChosen=true; store.viewMode=capture ? 'live' : 'playback'; store.offline=true; store.historyPending=false; store.subscriptionGeneration++; store.liveSubscribed=false; store.liveTarget=null; store.liveFrom=null;
    store.pending.forEach(p=>p.reject(Error('Switched to offline recording'))); store.pending.clear();
    store.sourceReplay=replay; store.sourceRecords=capture ? [] : records;
    store.rawEvents=replay.events; store.events=visibleSteps(store.rawEvents); store.session=capture ? 'subscription' : replay.session;
    store.live=Boolean(capture); store.paused=!capture; store.cursor=0; store.playing=null; store.sensorPulse=null; store.pauseAfterStep=false; store.displayed=null;
    if (capture) {
      clearStatusCapture(); scene.clear();
      store.replay=newReplay(); store.statusLog=new StatusLog(capture.config); store.statusLog.start=capture.start;
      store.liveState=capture.liveState; store.unitObjects=capture.objects; store.unitObjectsChanged?.();
      capture.steps.forEach(({status,eventtime,state,memory},i)=>recordStatus(status,eventtime,state,i===0,memory));
      store.liveTarget=store.liveFrom=capture.last; store.liveStart=animationNow(); store.liveDuration=1; store.liveSettled=true;
      store.replay.seek(0); store.displayed=store.replay.frame(0);
    }
    $('recording-name').textContent='Loaded: '+file.name;
    setConnection('Offline recording · not connected', 'offline');
    sourceMode(); draw(); renderTrace();
    if (replay.checkpoint) message('Loaded checkpoint: earlier motion and inferred geometry are unavailable.');
  } catch(error) { message(error.message,true); }
  finally { $('telemetry-file').value=''; }
}

function updateSource(records, reset=false) {
  const selectedSeq=store.events[currentIndex()]?.seq;
  const newSession=reset || records.some(r=>r.event === 'session');
  if (newSession) { store.sourceReplay=new TelemetryReplay(); store.sourceRecords=[]; }
  // A session from the printer is given the units the Console knows of it, as a saved recording is
  const units=store.offline ? null : savedUnits(store.unitObjects.mmu_machine);
  if (units) records=records.map(r=>r.event === 'session' && !r.console_units ? {...r,console_units:units} : r);
  store.sourceReplay.accept(records);
  store.sourceRecords.push(...records);
  renderConnectionControls();
  if (!records.length) return;
  const replay=store.sourceReplay;
  store.rawEvents=replay.events; store.events=visibleSteps(store.rawEvents);
  if (store.viewMode!=='playback') return;   // Collected behind the Live view, which draws from the status alone
  if (newSession) {
    if (store.session !== replay.session) $('mini-console').replaceChildren();
    store.session=replay.session; store.live=true; store.paused=false; store.replayingHistory=false; store.pauseAfterStep=false;
    store.cursor=0; store.playing=null; store.sensorPulse=null;
    store.played=store.events.at(-1)?.seq || 0; store.displayed=store.events.at(-1)?.settled_state || store.events.at(-1)?.state;
  } else {
    store.cursor=Math.max(0,store.events.findIndex(e=>e.seq === selectedSeq));
    if (store.playing) store.playing.event=store.events.find(e=>e.seq === store.playing.event.seq) || store.playing.event;
    else if (store.live) {
      const current=store.events.find(e=>e.seq === store.played);
      if (current) store.displayed=current.settled_state || current.state;
      else if (store.played > (store.events.at(-1)?.seq ?? 0)) followLive();
    }
  }
  draw(); renderTrace();
}
const telemetryStream=new TelemetryStream(rpc, async data=>{
  if (store.offline) return false;
  store.historyPending=historyPending(data,store.historyUntil);
  updateSource(data.records,data.reset);
  skipHistory();
  const latest=store.viewMode==='playback' ? store.rawEvents.at(-1)?.state : null;
  const selectedGate=latest ? `${store.session}:${latest.unit}:${latest.gate}` : null;
  if (latest && selectedGate!==store.parameterGate && isSimulator()) {
    store.parameterGate=selectedGate;
    const unit=latest.units?.indexOf(latest.unit) ?? -1;
    if (unit>=0 && $('unit').value!==String(unit)) {
      $('unit').value=String(unit); refresh().catch(error=>message(error.message,true));  // Not awaited: the batch must be acknowledged promptly
    }
  }
  return store.sourceRecords.length>historyLimit();   // Past the window the stream starts again from a checkpoint
}, error=>{
  setConnection('Telemetry stream unavailable', 'warning');
  message(`${error.message}. On a printer, enable [mmu_telemetry] in moonraker.conf. You can also load a recording.`,true);
});
let liveIndicator=null;
function updateLiveIndicator() {
  const connected=!store.offline && store.socket?.readyState===1;
  const active=Boolean(connected && (store.viewMode==='live' ? store.liveTarget && store.replay.following
    : telemetryStream.active && telemetryStream.ready && store.live && !store.paused
      && (store.playing?.event.seq ?? store.played) >= (store.events.at(-1)?.seq ?? 0)));
  if (active===liveIndicator) return;
  liveIndicator=active;
  $('console-live').classList.toggle('active',active);
  $('console-live').setAttribute('aria-label',active ? 'Live' : 'Not live');
}
// The reported action plays for as long as it lasts, live or replayed
// Where the filament is reported to be in a frame: an unloaded tip is drawn parked whatever a macro then moves
const reportedAt=frame=>Number.isFinite(frame?.filament_position_live) ? frame.filament_position_live : frame?.tips?.[frame.gate];
// `still`, for a replayed step, is read from the updates; live, it is followed as the frames go by
function actionPlayed(action,now,position,target,still=null) {
  const progress=store.liveAction=actionProgress(store.liveAction,action,position,now,target,!still);
  store.liveMotion=settleMotion(store.liveMotion || {},actionMotion(action,now-progress.start,still || {moved:progress.moved,ms:now-progress.stillSince}),now-(store.liveMotionAt ?? now));
  store.liveMotionAt=now;
  return store.liveMotion;
}
function drawFrame() {
  updateLiveIndicator();
  const now=animationNow();
  const spoolRunning=Boolean(store.playing) || (store.live && !store.paused);
  // An event jumped to is shown from its own state: what was last played is not what is on screen
  const jumped=store.viewMode==='playback' && !store.live ? store.events[store.cursor] : null;
  const spoolMoving=scene.advanceSpools(now, {espoolers:(jumped ? jumped.settled_state || jumped.state : store.displayed)?.espoolers, running:spoolRunning, session:store.session,
    scan:playingScan(), backward:Boolean(store.playing?.reverse)});
  const followed=store.viewMode!=='live' || store.replay.following;
  const replayed=store.viewMode==='live' ? store.replay.frame(now) : null;
  if (replayed) {
    // A step of the recorded status, not the printer as it is now
    const motion=actionPlayed(store.replay.action,now,reportedAt(replayed),undefined,store.replay.still?.(now) || {moved:false,ms:0});
    const shown=withMotion(replayed,motion,store.liveOffcut=offcutHeld(store.liveOffcut,motion,replayed));
    if (shown!==store.displayed || replayed.homing) draw();
    store.displayed=shown;
    if (store.replay.homed) store.sensorPulse={...store.replay.homed,start:now};
    store.replay.homed=null;
    if (!followed && store.replay.following) followStatus(true);   // Played to the end
  } else if (store.viewMode==='live' && store.liveTarget) {
    const progress=liveProgress(now-store.liveStart,store.liveDuration,store.liveSettled);
    const frame=liveFrame(store.liveFrom,store.liveTarget,progress.fraction);
    const motion=actionPlayed(store.liveTarget.action,now,reportedAt(frame),reportedAt(store.liveTarget));
    store.displayed=withMotion(frame,motion,store.liveOffcut=offcutHeld(store.liveOffcut,motion,frame));
    if (progress.draw || store.sceneDirty || store.liveTarget.homing || motionActive(store.liveMotion)) draw();
    store.liveSettled=progress.settled;
  }
  if (store.viewMode==='playback' && store.live && !store.paused && store.events.length) {
    if (!store.playing && now>=store.nextStepAt) {
      const event = store.events.find(e=>e.seq>store.played);
      if (event) { store.playing={event,start:now,selectionGrip:store.displayed?.mmu_gripped ?? event.before?.mmu_gripped}; followTrace(); }
    }
    if (store.playing) {
      const ms=duration(store.playing.event, $("compress-bowden").checked ? 4 : $("compress-bowden-2").checked ? 2 : 1, $("compress-purge-8").checked ? 8 : $("compress-purge").checked ? 4 : 1);
      const arrival=nozzleArrivalTime(store.playing.event,ms);
      const total=Math.max(ms,arrival === null ? 0 : arrival+500), elapsed=Math.min(total,now-store.playing.start);
      const f=total ? elapsed/total : 1;
      const frame=playbackFrame(store.playing.event,store.playing.reverse ? total-elapsed : elapsed,ms,store.playing.selectionGrip);
      store.playing.fraction=frame.fraction;
      store.displayed=frame.state;
      if (f===1 && store.playing.reverse) {
        seek(store.events.findIndex(e=>e.seq === store.playing.targetSeq));
      } else if (f===1) {
        const pulse = homingPulse(store.playing.event);
        if (pulse) store.sensorPulse = {...pulse, start:now};
        store.played=store.playing.event.seq;
        store.nextStepAt=now+homingHold(store.playing.event);
        store.playing=null;
        if (holdsAfterStep({stepping:store.pauseAfterStep, held:store.holdAtEnd, offline:store.offline, atEnd:store.played >= store.events.at(-1).seq})) store.paused = true;
        else store.replayingHistory = false;
        store.pauseAfterStep = false;
        followTrace();
      }
      draw();
    }
  }
  if (store.sensorPulse) {
    if (now - store.sensorPulse.start >= 650) store.sensorPulse = null;
    draw();
  }
  scene.returnRackWhenIdle();
  if (store.sceneDirty) {
    store.sceneDirty=false;
    renderScene();
  } else if (spoolMoving) {
    scene.updateSpoolMotion();
  }
}
// The scan the playing event belongs to, worked out once for each event
function playingScan() {
  const playing=store.playing;
  if (!playing) return null;
  if (playing.scan === undefined) playing.scan=scanMove(store.events,playing.event);
  return playing.scan;
}
// One bad frame must not end the animation loop: report it once and carry on.
let lastFrameError = '';
function animate() {
  try {
    drawFrame();
  } catch (error) {
    if (error.message !== lastFrameError) { lastFrameError = error.message; message(`Drawing failed: ${error.message}`, true); }
    console.error(error);
  } finally {
    requestAnimationFrame(animate);
  }
}

// The panels in the order and widths chosen in the settings menu, whose map is drawn afresh each time it opens
const pageLayout=createLayout($('layout-editor'),settings.get('layout'),layout=>settings.set('layout',layout));
settings.watch(()=>pageLayout.set(settings.get('layout')));
$('settings-toggle').addEventListener('click',()=>pageLayout.draw());

// Each remembered choice and the control that makes it: `event` is what the control fires when it changes
const speed=(slow,fast,rates)=>({event:'change',controls:[slow,fast],read:()=>$(fast).checked ? rates[1] : $(slow).checked ? rates[0] : 1,
  show:value=>{ $(slow).checked=value===rates[0]; $(fast).checked=value===rates[1]; }});
const ticked=id=>({event:'change',controls:[id],read:()=>$(id).checked,show:value=>{ $(id).checked=value; }});
const chosen=(id,number)=>({event:'change',controls:[id],read:()=>number ? Number($(id).value) : $(id).value,show:value=>{ $(id).value=value; }});
const slid=id=>({event:'input',controls:[id],read:()=>Number($(id).value),show:value=>{ $(id).value=value; }});
const spoolStyles=[...document.querySelectorAll('input[name=spool-style]')];
const REMEMBERED={
  spoolStyle:{event:'change',controls:spoolStyles,read:()=>spoolStyles.find(input=>input.checked).value,
    show:value=>{ const input=spoolStyles.find(input=>input.value===value); input.checked=true; return input; }},
  spoolRealism:ticked('spool-realism'), spoolAngle:slid('spool-angle'), spoolSpacing:slid('spool-spacing'),
  unitLogos:ticked('unit-logos'), unitNames:ticked('unit-names'), toolNumbers:ticked('tool-numbers'), showDimensions:ticked('show-dimensions'),
  libraryLayout:{event:'change',controls:['library-layout'],read:()=>$('library-layout').checked ? 'drawer' : 'panel',
    show:value=>{ $('library-layout').checked=value==='drawer'; }},
  statusHistory:chosen('status-history',true), originCorner:chosen('thm-corner'),
  bowdenSpeed:speed('compress-bowden-2','compress-bowden',[2,4]), purgeSpeed:speed('compress-purge','compress-purge-8',[4,8]),
};
const control=item=>typeof item==='string' ? $(item) : item;
// The controls set to the settings, each telling the page as if it had been changed by hand
function showSettings() {
  for (const [key,{event,controls,read,show}] of Object.entries(REMEMBERED)) {
    if (read()===settings.get(key)) continue;
    const changed=show(settings.get(key)) || control(controls[0]);
    changed.dispatchEvent(new Event(event,{bubbles:true}));
  }
}
for (const [key,{event,controls,read}] of Object.entries(REMEMBERED))
  for (const item of controls) control(item).addEventListener(event,()=>settings.set(key,read()));
settings.watch(showSettings);
settings.errors(text=>message(text,true));
showSettings();

$('printer-url').value=store.connectionUrl;
$('printer-url').oninput=renderConnectionControls;
$('connect-printer').onclick=()=>{
  try {
    const value=$('printer-url').value.trim();
    const endpoint=new URL(value.includes('://') ? value : 'http://'+value);
    if (!['http:','https:','ws:','wss:'].includes(endpoint.protocol)) throw Error('Use an HTTP or WebSocket printer URL');
    store.connectionUrl=endpoint.href;
    clearTimeout(store.reconnectTimer); store.connectionGeneration++; store.subscriptionGeneration++;
    telemetryStream.stop(false);
    store.socket?.close();
    store.pending.forEach(p=>p.reject(Error('Connection changed'))); store.pending.clear();
    dropLoadedCapture();
    store.modeChosen=false; store.offline=false; store.viewMode='live'; store.liveTarget=null; store.displayed=null; store.playing=null; store.sensorPulse=null;
    store.events=[]; store.rawEvents=[]; store.sourceRecords=[]; store.sourceReplay=new TelemetryReplay();
    scene.clear(); $('mode').textContent='Live view · Connecting…';
    connect();
  } catch(error) { message(error.message,true); }
};
try { connect(); } catch (error) { message(error.message, true); }
requestAnimationFrame(animate);
