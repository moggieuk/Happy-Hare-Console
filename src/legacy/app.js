/* Copyright (C) 2022-2026 Paul Morgan. GPLv3. */
// The panels that are not components yet, wired by the ids of their elements as the old page was. `shell` is what
// App.vue owns: the settings, connection and ui stores, the confirm dialog, the tooltip and the published frame.
import {watch} from 'vue';
import {TelemetryStream, recordControl, connectionControls, historyPending, connectIdle} from '../core/telemetry-stream.js';
import {lastingWarnings} from '../core/live-tip.js';
import {BYPASS} from '../core/bypass.js';
import {pauseStatus} from '../core/pause-status.js';
import {createAlerts} from './alerts.js';
import {simulatorApi, hasMmuConfig} from '../core/simulator.js';
import {idleOverlay, sensorsSwitched} from '../core/overlay.js';
import {unitInfo} from '../core/unit-info.js';
import {gateMenu} from '../core/gate-menu.js';
import {createGateMenu} from './gate-menu-view.js';
import {td1Menu} from '../core/td1-menu.js';
import {nfcMenu} from '../core/nfc-menu.js';
import {selectorNotice} from '../core/trace-text.js';
import {arrowKeySteps} from '../core/playback-timing.js';
import {CommandHistory} from '../core/command-history.js';
import {spoolSpacingPixels, recordingFile} from '../core/util.js';
import {$} from './dom.js';
import {createConsoleLog} from './console-log.js';
import {createLiveIndicator} from './live-indicator.js';
import {clearStatusCapture} from './status-capture.js';
import {StatusReplay} from '../core/status-replay.js';
import {StatusLog} from '../core/status-log.js';
import {createScene} from '../scene/scene.js';
import {renderControls} from './controls.js';
import {renderMacros, renderSensors, renderDevices} from './readout.js';
import {settings} from '../core/settings-store.js';
import {createStore} from '../core/store.js';
import {viewModel} from '../core/view-model.js';
import {createClock, createFrameLoop} from '../core/frame.js';
import {createTransport, printerUrl} from '../core/transport.js';
import {createStatusView} from './status-view.js';
import {createEditorView} from './editor-view.js';
import {createToolMappingView} from './tool-mapping-view.js';
import {createLibraryView} from './library-view.js';
import {createTraceView} from './trace-view.js';
import {createToolheadView} from './toolhead-view.js';
import {createConnection} from '../core/connection.js';
import {createSession} from '../core/session.js';
import {createPlayback} from '../core/playback-control.js';
import {createCommands} from '../core/commands.js';
import {createSource} from '../core/source.js';
import {readRecording, showRecording, RECORDING_LIMIT} from '../core/recording.js';
import {warningBoxes} from '../core/alert-text.js';
function expandPanel(card) {
  if (card?.classList.contains('collapsed')) card.querySelector('.collapse-toggle')?.click();
}

export function startLegacy(shell) {
  const consoleLog=createConsoleLog($('mini-console'),$('clear-console'));
  const sim = simulatorApi(rpc);
  // The event window: how many status updates, or telemetry records, are kept for replay. The choice in Settings
  function historyLimit() { return settings.get('statusHistory'); }
  function newReplay() { return new StatusReplay(historyLimit()); }
  const store = createStore({replay: newReplay(),
    connectionUrl: settings.printerUrl || (location.protocol === 'file:' ? 'http://localhost:7125' : location.origin)});
  const transport = createTransport(store);
  function rpc(method, params) { return transport.rpc(method, params); }
  const playback=createPlayback(store,{now:()=>animationNow(),
    page:{draw, follow:()=>traceView.follow(), followStatus:()=>statusView.follow(), resetSpoolArrows:()=>scene.resetSpoolArrows()}});
  const {seek, followLive}=playback;
  const setConnection=(text, state)=>shell.connection.setStatus(text, state);
  function showConnection() {
    const kind = store.setup?.connection_kind;
    if (store.refused) return setConnection('Connection refused', 'disconnected');
    if (!store.socketOpen) return setConnection('Disconnected · retrying', 'disconnected');
    setConnection(kind === 'simulator' ? 'Connected to the simulator' : kind === 'live_machine' ? 'Connected to printer' : 'Connected · unknown source', 'connected');
  }
  function renderRecordControl() {
    const {visible,value}=recordControl({viewMode:store.viewMode,offline:store.offline,simulator:isSimulator(),connected:store.socketOpen,mode:store.statusRecordMode});
    $('record-row').hidden=!visible;
    if (visible) $('record-mode').value=value;
  }
  $('record-mode').onchange=()=>rpc('printer.gcode.script',{script:`MMU_TELEMETRY MODE=${$('record-mode').value}`})
    .catch(error=>{ message(error.message,true); renderRecordControl(); });
  function renderConnectionControls() {
    const c=connectionControls({kind:store.setup?.connection_kind,offline:store.offline,connected:store.socketOpen,
      viewMode:store.viewMode,telemetryAvailable:store.telemetryAvailable,records:store.sourceRecords?.length || 0});
    $('source-row').hidden=!c.sourceRow;
    $('telemetry-option').disabled=!c.telemetryOption;
    $('telemetry-hint').hidden=!c.hint;
    $('save-motion').hidden=!c.save;
    $('save-motion').disabled=!c.saveEnabled;
    $('simulator-controls').hidden=!c.simulator;
    $('connect-printer').disabled=connectIdle({offline:store.offline,connected:store.socketOpen,typed:$('printer-url').value,url:store.connectionUrl});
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
    shell.ui.viewMode=store.viewMode;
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
    const live=store.viewMode==='live' && store.connected && store.liveTarget;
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

  // A notice (blue, "i") and a warning (amber, "!") each have their own box, stacked
  function renderWarning(warnings=[], notice=null) {
    const {info, warning, linger}=warningBoxes(store,warnings,notice,performance.now());
    for (const [id,text] of [['filament-notice',info],['filament-warning',warning]]) showAlert(id,text,{linger});
  }

  function message(text, error = false) {
    $("message").textContent = text;
    $("message").classList.toggle("error", error);
  }
  function isSimulator() { return store.simulator; }
  // A simulator or a printer, once it is known which
  function isIdentified() { return store.identified; }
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
      if (!consoleLog.endsWith(e.message)) consoleLog.line(e.message, 'error');
    } finally {
      store.busy = false;
      disabled.forEach((b) => (b.disabled = false));
      if (store.offline) sourceMode();
    }
  }
  // What the page does at each stage of a connection: see connection.js
  function socketOpened() {
    sourceMode();
    if (store.offline) return;
    setConnection("Connected · identifying source…", "pending");
    identifyConnection().catch((e) => message(e.message, true));
    libraryView.probe();
  }
  function notified(method, params) {
    if (method === 'notify_mmu_telemetry') {
      telemetryStream.receive(params[0]);
    } else if (method === 'notify_status_update') {
      session.acceptUnitObjects(params[0]);
      // Status is captured in either view; only the Live view shows it
      const state=session.advance(params[0],params[1]);
      toolheadView.sample();
      if (store.viewMode==='live') presentLive(state);
      if (store.liveSubscribed) statusView.record(params[0],params[1],state);
      if (store.viewMode!=='live') {
        const mmu=params[0].mmu;
        if (mmu?.sensors) store.statusSensors=mmu.sensors;
        draw();
        if (mmu && 'telemetry_mode' in mmu) { store.statusRecordMode=mmu.telemetry_mode; renderRecordControl(); }
      }
    } else if (['notify_klippy_ready','notify_klippy_shutdown','notify_klippy_disconnected'].includes(method)) {
      if (method==='notify_klippy_ready') { editor.reload(); statusView.clear(); }
      store.resetStatus();
      telemetryStream.stop(false);
      if (store.viewMode==='live') { store.liveTarget=null; store.displayed=null; store.stopMotion(); }
      if (method==='notify_klippy_ready') session.startView().catch(e=>message(e.message,true));
      else if (store.viewMode==='live') { $('mode').textContent='Live view · Printer unavailable'; $('scene').replaceChildren(); }
    } else if (['notify_active_spool_set','notify_spoolman_status_changed'].includes(method)) {
      libraryView.read();
    } else if (method === "notify_gcode_command") {
      consoleLog.line(params[0], "command");
    } else if (method === "notify_gcode_response") {
      consoleLog.line(params[0]);
    }

  }
  function socketClosed() {
    telemetryStream.stop(false);
    draw();
    sourceMode();
    if (!store.offline && !store.refused) setConnection("Disconnected · retrying", "disconnected");
  }
  function connectionRefused(problem) {
    $('connection-error').textContent=problem; $('connection-error').hidden=false;
    setConnection('Connection refused', 'disconnected');
  }
  function identifyConnection() {
    editor.forget();
    return connection.identify();
  }
  // The source shown, and its editor filled, before anything is asked of it
  async function sourceIdentified(probe) {
    if (probe.connection_kind==='live_machine') {
      store.setup=probe;
      if ($('command').value==='MMU_LOAD') $('command').value=''; // The simulator's default must not be one Enter away on a printer
      setConnection('Connected to printer', 'connected'); sourceMode();
      await editor.refreshLive().catch(error=>message(error.message,true));
    } else await refresh(probe);
  }
  function presentLive(next) {
    if (!next) { if (!store.liveTarget) $('mode').textContent='Live view · Waiting for MMU configuration'; return; }
    const previous=session.present(next);
    if (next.live_warnings.length) setTimeout(draw,1050);
    if (isSimulator() && previous?.unit!==next.unit) {
      const unit=next.units.indexOf(next.unit);
      if (unit>=0 && store.unit!==unit) {
        selectUnit(unit); refresh().catch(error=>message(error.message,true));
      }
    }
    draw();
  }
  // A status update as the page shows it: drawn in the Live view, and listed in the capture in either
  function statusArrived(delta,time,state,initial) {
    if (store.viewMode==='live') presentLive(state);
    statusView.record(delta,time,state,initial);
  }
  const statusView=createStatusView({timeline:$('status-timeline'),ticks:$('status-ticks'),list:$('status-capture'),save:$('save-status')},
    {store,newReplay,now:()=>animationNow(),redraw:draw});
  function showLatest() {
    if (!statusView.showLatest()) $('mode').textContent='Live view · Waiting for MMU configuration';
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
    traceView.render();
  }
  // The page cleared for the view chosen, before its source is asked for anything
  function viewChanged(mode,streaming) {
    $('scene').replaceChildren();
    if (mode==='live' || !streaming || !store.events.length) $('mode').textContent=mode==='live' ? 'Live view · Connecting…' : isSimulator() ? 'Telemetry playback · Waiting for simulator stream' : 'Telemetry playback · Waiting for printer stream';
    sourceMode(); showConnection(); traceView.render();
  }
  $('view-mode').onchange=()=>{
    store.modeChosen=true;
    session.changeView($('view-mode').value).catch(e=>message(e.message,true));
  };
  const editor=createEditorView({panel:$('runtime-parameters'),unit:$('unit'),parameter:$('parameter'),filter:$('filter'),value:$('value'),apply:$('apply'),
    profiles:$('profiles'),profileName:$('profile-name'),profile:$('profile')},
    {store,rpc,sim,action,message,shown:()=>{ sourceMode(); showConnection(); },expand:expandPanel});
  function selectUnit(unit) { editor.selectUnit(unit); }
  function refresh(probed) { return editor.refresh(probed); }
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
    if (link && event.button === 0) setTimeout(()=>editor.link(event,link));
    if (gate !== null && event.button === 0 && !store.offline) gateMenuView.open(gate,event.clientX,event.clientY);
  });
  // The action menu on a gate's spool or number, while connected to a printer or the simulator
  const gateMenuView=createGateMenu($('scene').parentNode,{
    items:gate=>{
      const connected=store.connected;
      if (typeof gate !== 'object') return gateMenu(store.unitObjects,gate,connected);
      return gate.nfc === undefined ? td1Menu(store.unitObjects,gate,connected) : nfcMenu(store.unitObjects,gate.nfc,connected);
    },
    title:gate=>typeof gate !== 'object' ? (gate === BYPASS ? 'Bypass' : `Gate ${gate}`) : gate.nfc !== undefined ? 'NFC · shared reader'
      : gate.offpath === undefined ? `TD-1 · Gate ${gate.gate}` : 'TD-1 · off-path',
    run:script=>sendScript(script)});
  store.unitObjectsChanged=()=>gateMenuView.refresh();  // What can be sent follows the printer's state
  $('scene').addEventListener('keydown', editor.link);
  $('thm-map').addEventListener('click', editor.link);
  $('thm-map').addEventListener('keydown', editor.link);
  $('scene-macros').addEventListener('click', editor.link);
  $('scene-macros').addEventListener('keydown', editor.link);
  $('library-mode').addEventListener('click', editor.link);
  $('library-mode').addEventListener('keydown', editor.link);
  const commandHistory = new CommandHistory();
  $("command").addEventListener('keydown', event => {
    if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    const input = event.currentTarget;
    input.value = commandHistory.navigate(event.key === 'ArrowUp' ? -1 : 1, input.value);
    input.setSelectionRange(input.value.length, input.value.length);
  });
  const toolMappingView=createToolMappingView({panel:$('tool-mapping'),svg:$('ttg-map'),editing:$('ttg-editing'),undo:$('ttg-undo'),reset:$('ttg-reset')},
    {store,send:sendScript,confirm:shell.confirm});
  const libraryView=createLibraryView({card:$('spool-library'),wall:$('spool-wall'),rack:$('spool-rack'),available:shown=>{ shell.ui.libraryAvailable=shown; },mode:$('library-mode'),
    status:$('library-status'),count:$('library-count'),filter:$('library-filter'),color:$('library-color'),refresh:$('library-refresh'),scene:$('scene'),
    page:document.querySelector('main')},{store,settings,rpc,redraw:draw,send:sendScript});
  const toolheadView=createToolheadView({panel:$('toolhead-movement'),map:$('thm-map'),readout:$('thm-readout'),status:$('thm-status'),note:$('thm-note')},
    {store,settings,redraw:draw});
  shell.settings.on('originCorner',draw);
  const commands=createCommands(store,{rpc, history:commandHistory, followLive,
    page:{draw, sending:script=>{ consoleLog.scrollToEnd(); scene.returnRackFor(script); },
      failed:text=>{ if (!consoleLog.endsWith(text)) consoleLog.line(text, 'error'); }}});
  function sendScript(script) { commands.send(script); }
  $('pause-unlock').onclick=()=>sendScript('MMU_UNLOCK');
  $('pause-resume').onclick=()=>sendScript('RESUME');
  $("command-form").onsubmit = (event) => {
    event.preventDefault();
    const script = $("command").value.trim();
    if (!script) return;
    sendScript(script);
    if (store.socketOpen) $("command").value = "";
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
      selectUnit(0);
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
      selectUnit(0);
      await refresh();
      simulatorMessage("Configuration loaded.");
    });
  // Temporary visual-debug clock: telemetry and simulator execution keep their original timing.
  const clock=createClock(), animationNow=clock.now;
  const scene=createScene($('scene'), {now:animationNow, requestFrame:draw,
    rackHeld:()=>shell.tooltipShown() || gateMenuView.isOpen() || libraryView.dragging(), rackMoved:()=>gateMenuView.close()});
  const traceView=createTraceView({list:$('trace'),ticks:$('toolchange-ticks'),details:$('show-internal')},{store,settings,seek});
  // UI, telemetry, and animation changes share the existing frame loop.
  function draw() { store.sceneDirty=true; }
  // How the scene is drawn: the remembered choices, the page it is drawn in, and the debug controls
  function sceneSettings() {
    return {spoolSpacing:spoolSpacingPixels(settings.get('spoolSpacing')), spoolAngle:settings.get('spoolAngle'),
      spoolStyle:settings.get('spoolStyle'), spoolRealism:settings.get('spoolRealism'),
      unitLogos:settings.get('unitLogos'), unitNames:settings.get('unitNames'), toolNumbers:settings.get('toolNumbers'),
      dark:settings.get('theme')==='dark', width:$('scene').clientWidth, reducedMotion:matchMedia('(prefers-reduced-motion: reduce)').matches,
      heatingPreview:debug.heatingPreview, previewGateCount:Number(debug.previewGateCount) || 0, nozzleDiameter:debug.nozzleDiameter};
  }
  // Everything one frame draws from: see view-model.js. What the view finds settled is recorded here
  function currentView() {
    store.cursor = Math.max(0, Math.min(store.cursor, store.events.length - 1));
    const view=viewModel(store,{overlay:idleOverlay(store),spools:libraryView.entries(),now:performance.now()/1000});
    if (view.caughtUp) store.replayingHistory = false;
    return view;
  }
  function renderScene() {
    if (store.viewMode==='live' ? !store.displayed : !store.events.length || store.historyPending) return;
    const view=currentView();
    shell.publish(view);
    renderControls(view);
    if (store.viewMode==='live') {
      const replay=store.replay;
      // Following, the play button pauses on the latest update; there is nothing after it to play
      $('replay').disabled=!replay.count;
      $('live').disabled=replay.following;
      statusView.show();
    } else $('live').disabled=false;
    toolMappingView.render(view.state);
    toolheadView.render(view);
    libraryView.render(view);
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
        sensorsSwitched(store).sensors[name]=enabled ?? enable;
        draw();
        message(`Sensor ${name} ${enable ? 'enabled' : 'disabled'}.`);
      })});
    renderDevices(view.state);
  }
  // The same buttons step through telemetry, or in the Live view through the recorded status updates
  for (const id of playback.controls) $(id).onclick=()=>{
    if (store.viewMode!=='live' && ['play-previous','play-step'].includes(id) && $(id).disabled) return;
    playback.press(id);
  };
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
  $("timeline").oninput = () => seek(Number($("timeline").value));
  shell.settings.on('bowdenSpeed',()=>traceView.render());
  for (const key of ['spoolStyle','spoolRealism','spoolAngle','spoolSpacing','unitLogos','unitNames','toolNumbers']) shell.settings.on(key,draw);
  shell.settings.on('libraryLayout',libraryView.place);
  const debug=shell.ui.debug;
  watch(()=>[debug.previewGateCount,debug.heatingPreview,debug.nozzleDiameter],draw);
  watch(()=>debug.slowAnimation,slow=>clock.setRate(slow ? .1 : 1));
  shell.settings.on('showDimensions',shown=>$('scene').classList.toggle('hide-dimensions',!shown),{immediate:true});
  function download(text,name) {
    const url = URL.createObjectURL(new Blob([text],{type:'application/x-ndjson'}));
    const link = document.createElement('a');
    link.href=url; link.download=name; link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  function downloadTelemetry() {
    if (!store.sourceRecords.length) return message('No telemetry captured yet', true);
    download(source.saved(),'happy-hare-motion.jsonl');
  }
  $('save-motion').onclick = downloadTelemetry;
  $('save-status').onclick = () => download(store.statusLog.serialize(),'happy-hare-status.jsonl');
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
  shell.settings.on('statusHistory',()=>{
    renderWindowTooltips();
    store.replay.resize(historyLimit());
    if (store.replay.count) store.statusLog.trim(store.replay.entries[0].seq);
    statusView.renderTimeline();
    draw();
  });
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
      if (file.size > RECORDING_LIMIT) throw Error('Telemetry file exceeds 32 MB');
      const loaded = readRecording(await file.text()), {capture, replay} = loaded;
      if (store.connected) rpc('printer.objects.subscribe',{objects:{}}).catch(()=>{}); // Not awaited: a long G-code would hold the load up
      await telemetryStream.stop();
      showRecording(store,loaded,()=>transport.abandon('Switched to offline recording'));
      if (capture) {
        clearStatusCapture(); scene.clear();
        store.replay=newReplay(); store.statusLog=new StatusLog(capture.config); store.statusLog.start=capture.start;
        store.liveState=capture.liveState; store.unitObjects=capture.objects; store.unitObjectsChanged?.();
        capture.steps.forEach(({status,eventtime,state,memory},i)=>statusView.record(status,eventtime,state,i===0,memory));
        store.liveTarget=store.liveFrom=capture.last; store.liveStart=animationNow(); store.liveDuration=1; store.liveSettled=true;
        store.replay.seek(0); store.displayed=store.replay.frame(0);
      }
      $('recording-name').textContent='Loaded: '+file.name;
      setConnection('Offline recording · not connected', 'offline');
      sourceMode(); draw(); traceView.render();
      if (replay.checkpoint) message('Loaded checkpoint: earlier motion and inferred geometry are unavailable.');
    } catch(error) { message(error.message,true); }
    finally { $('telemetry-file').value=''; }
  }

  const source=createSource(store,{followLive,
    page:{changed:renderConnectionControls, sessionChanged:()=>$('mini-console').replaceChildren(), draw, render:()=>traceView.render()}});
  const telemetryStream=new TelemetryStream(rpc, async data=>{
    if (store.offline) return false;
    store.historyPending=historyPending(data,store.historyUntil);
    source.update(data.records,data.reset);
    playback.skipHistory();
    const latest=store.viewMode==='playback' ? store.rawEvents.at(-1)?.state : null;
    const selectedGate=latest ? `${store.session}:${latest.unit}:${latest.gate}` : null;
    if (latest && selectedGate!==store.parameterGate && isSimulator()) {
      store.parameterGate=selectedGate;
      const unit=latest.units?.indexOf(latest.unit) ?? -1;
      if (unit>=0 && store.unit!==unit) {
        selectUnit(unit); refresh().catch(error=>message(error.message,true));  // Not awaited: the batch must be acknowledged promptly
      }
    }
    return store.sourceRecords.length>historyLimit();   // Past the window the stream starts again from a checkpoint
  }, error=>{
    setConnection('Telemetry stream unavailable', 'warning');
    message(`${error.message}. On a printer, enable [mmu_telemetry] in moonraker.conf. You can also load a recording.`,true);
  });
  const updateLiveIndicator=createLiveIndicator($('console-live'),{store,stream:telemetryStream});
  const session=createSession(store,{rpc, stream:telemetryStream, now:animationNow,
    page:{status:statusArrived, leaving:statusView.dropLoaded, viewChanged, showStreamStatus, showLatest, showStream, identify:identifyConnection}});
  const connection=createConnection(store,transport,{settings,
    page:{connecting:()=>{ $('connection-error').hidden=true; }, opened:socketOpened, notified, closed:socketClosed, refused:connectionRefused,
      identified:sourceIdentified, start:session.begin}});
  const frameLoop=createFrameLoop(store,{now:animationNow, scene, settings, indicate:updateLiveIndicator, followStatus:statusView.follow, followTrace:()=>traceView.follow(), seek,
    render:renderScene, report:text=>message(text,true), schedule:callback=>requestAnimationFrame(callback)});

  settings.errors(text=>message(text,true));
  $('printer-url').value=store.connectionUrl;
  $('printer-url').oninput=renderConnectionControls;
  $('connect-printer').onclick=()=>{
    try {
      const url=printerUrl($('printer-url').value);
      telemetryStream.stop(false);
      statusView.dropLoaded();
      connection.reconnect(url);
      scene.clear(); $('mode').textContent='Live view · Connecting…';
    } catch(error) { message(error.message,true); }
  };
  try { connection.connect(); } catch (error) { message(error.message, true); }
  requestAnimationFrame(frameLoop.animate);
}
