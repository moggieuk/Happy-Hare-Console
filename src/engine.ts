/*
 * Happy Hare Console
 * Session engine
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The session behind the page: the connection, its source, playback and the frame loop, wired to the
 *       stores the panels are drawn from
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// `shell` is those stores, and `publish(frame)` for what each frame is drawn from.
import { watch } from 'vue'
import { TelemetryStream, historyPending } from './core/telemetry-stream.ts'
import { lastingWarnings } from './core/live-tip.ts'
import { pauseStatus } from './core/pause-status.ts'
import { createAlerts } from './core/alerts.ts'
import { simulatorApi, hasMmuConfig, savedRealtime } from './core/simulator.ts'
import type { SensorChange } from './core/sensor-menu.ts'
import { idleOverlay, sensorsSwitched } from './core/overlay.ts'
import { selectorNotice } from './core/trace-text.ts'
import { arrowKeySteps } from './core/playback-timing.ts'
import { setEngine } from './composables/useEngine'
import { CommandHistory } from './core/command-history.ts'
import { sceneView } from './composables/useScene'
import { operating, pausedView, showingLive } from './core/live-indicator.ts'
import { StatusReplay } from './core/status-replay.ts'
import { StatusLog } from './core/status-log.ts'
import { settings } from './core/settings-store.ts'
import { createStore } from './core/store.ts'
import { t } from './core/i18n.ts'
import { looksLikeRecords } from './core/util.ts'
import { viewModel } from './core/view-model.ts'
import { flowMeters, meteredState } from './core/flow-meters.ts'
import { LiveFlow, flowSample } from './core/flow-history.ts'
import { FLOW_WINDOW } from './core/flow-stream.ts'
import { animationRate, createClock, createFrameLoop } from './core/frame.ts'
import { createTransport, printerUrl } from './core/transport.ts'
import { createStatusView } from './core/status-view.ts'
import { createEditor } from './core/editor-control.ts'
import { liveToolhead, trailStep, NO_TRAIL } from './core/toolhead-map.ts'
import { createConnection } from './core/connection.ts'
import { createSession } from './core/session.ts'
import { createPlayback } from './core/playback-control.ts'
import { createCommands } from './core/commands.ts'
import { createSource } from './core/source.ts'
import { readRecording, showRecording, RECORDING_LIMIT } from './core/recording.ts'
import { captureSummary, recordingSummary } from './core/file-summary.ts'
import { warningBoxes } from './core/alert-text.ts'
import type { Batch } from './core/telemetry-stream.ts'
import type { Setup } from './core/store.ts'
import type { LiveScene, PrinterObjects, ReplayEvent } from './core/types.ts'
import type { publishFrame } from './composables/useFrame'
import type { useCapture } from './stores/capture'
import type { useConnection } from './stores/connection'
import type { useConsoleLog } from './stores/consoleLog'
import type { usePrompt } from './stores/prompt'
import type { useEditor } from './stores/editor'
import type { useLibrary } from './stores/library'
import type { usePage } from './stores/page'
import type { useSettings } from './stores/settings'
import type { useTrace } from './stores/trace'
import type { useFlowGraph } from './stores/flowGraph'
import type { useUi } from './stores/ui'

// The page's stores, and what each frame is published through
interface Shell {
  settings: ReturnType<typeof useSettings>
  connection: ReturnType<typeof useConnection>
  ui: ReturnType<typeof useUi>
  publish: typeof publishFrame
  page: ReturnType<typeof usePage>
  consoleLog: ReturnType<typeof useConsoleLog>
  prompt: ReturnType<typeof usePrompt>
  trace: ReturnType<typeof useTrace>
  flowGraph: ReturnType<typeof useFlowGraph>
  capture: ReturnType<typeof useCapture>
  editor: ReturnType<typeof useEditor>
  library: ReturnType<typeof useLibrary>
}
const failure = (error: unknown) => (error as Error).message

export function startEngine(shell: Shell) {
  const consoleLog = shell.consoleLog,
    page = shell.page,
    libraryView = shell.library,
    scene = sceneView()
  const sim = simulatorApi(rpc)
  // The event window: how many status updates, or telemetry records, are kept for replay. The choice in Settings
  function historyLimit() {
    return settings.get('statusHistory')
  }
  function newReplay() {
    return new StatusReplay(historyLimit())
  }
  const store = createStore({ replay: newReplay(), connectionUrl: settings.printerUrl || location.origin })
  const transport = createTransport(store)
  function rpc<T = unknown>(method: string, params?: object) {
    return transport.rpc<T>(method, params)
  }
  const playback = createPlayback(store, {
    now: () => animationNow(),
    page: {
      draw,
      follow: () => traceView.follow(),
      followStatus: () => statusView.follow(),
      resetSpoolArrows: () => scene.resetSpoolArrows(),
      ejectReach: (gate) => scene.ejectReach(gate),
    },
  })
  const { seek, followLive } = playback
  // A hidden tab draws no frames, so the steps of a stream pile up unplayed: on return they are skipped
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') playback.catchUp()
  })
  const setConnection = (...told: Parameters<Shell['connection']['setStatus']>) => shell.connection.setStatus(...told)
  function showConnection() {
    const kind = store.setup?.connection_kind
    if (store.refused) return setConnection(t('Status.Connection.Refused'), 'disconnected')
    if (!store.socketOpen) return setConnection(t('Status.Connection.Retrying'), 'disconnected')
    setConnection(
      kind === 'simulator'
        ? t('Status.Connection.Simulator')
        : kind === 'live_machine'
          ? t('Status.Connection.Printer')
          : t('Status.Connection.UnknownSource'),
      'connected',
    )
  }
  // The telemetry log line, the source row and the like follow the store through the page's copy of it
  function renderRecordControl() {
    page.sync(store)
  }
  function renderConnectionControls() {
    page.sync(store)
  }
  function sourceMode() {
    renderConnectionControls()
    renderWarning()
  }

  // The red box: an MMU pause, with what it means for the heater and the idle timeout
  function renderPause() {
    const target = store.viewMode === 'live' && store.connected ? store.liveTarget : null
    const now = performance.now() / 1000
    const result = target
      ? pauseStatus(
          store.liveState.objects,
          target.filament?.extruder,
          store.pauseMemory,
          now,
          store.liveState.eventtime + now - store.liveReceived,
        )
      : null
    store.pauseMemory = result?.memory ?? null
    store.pauseShown = Boolean(result?.text)
    showAlert('error', result?.text ?? '', { linger: false }) // Dealt with: it must not go on saying the MMU is paused
    if (result?.text) page.pauseLocked = Boolean(result.locked) // RESUME unlocks too, so it is always offered
  }
  const showAlert = createAlerts((id) => page.alerts[id])
  // The countdowns tick, and the subscription note runs out
  setInterval(() => {
    renderPause()
    const [warnings, notice] = store.alertArguments || []
    renderWarning(warnings, notice)
  }, 1000)

  // A notice (blue, "i") and a warning (amber, "!") each have their own box, stacked
  function renderWarning(warnings: string[] = [], notice: string | null = null) {
    const { info, warning, linger } = warningBoxes(store, warnings, notice, performance.now())
    for (const [id, text] of [
      ['notice', info],
      ['warning', warning],
    ] as const)
      showAlert(id, text, { linger })
  }

  function message(text: string, error = false) {
    page.message = { text, error }
  }
  function isSimulator() {
    return store.simulator
  }
  // `report` shows a failure in the status line too; the command box leaves that to the console, which already has it.
  async function action(fn: () => unknown, report = true) {
    if (store.busy) return
    store.busy = page.busy = true
    try {
      await fn()
    } catch (e) {
      if (report) message(failure(e), true)
      if (!consoleLog.endsWith(failure(e))) consoleLog.line(failure(e), 'error')
    } finally {
      store.busy = page.busy = false
      if (store.offline) sourceMode()
    }
  }
  // What the page does at each stage of a connection: see connection.ts
  function socketOpened() {
    sourceMode()
    if (store.offline) return
    setConnection(t('Status.Connection.Identifying'), 'pending')
    identifyConnection().catch((e) => message(failure(e), true))
    libraryView.probe()
  }
  // What the printer says of sync feedback and FlowGuard, kept for the graph of it
  const liveFlow = new LiveFlow()
  // The graph is drawn from the controller's own updates where the telemetry has any: a recording's, or a printer's
  // stream. Without them it is drawn from what the printer's status says, which is less
  function showFlow(now = false) {
    const stream = store.sourceReplay.flow,
      streamed = store.offline || stream.length > 0
    // The graph is of the gate that is selected: where a recording is being played, or on the printer
    const played = store.offline && store.viewMode === 'playback' ? store.events[store.currentIndex] : undefined,
      stamp = played?.time ?? null,
      selected = (played ? played.state.gate : store.liveState.objects.mmu?.gate) ?? null
    shell.flowGraph.followPrinter(
      streamed ? stream : liveFlow,
      performance.now(),
      streamed ? 'stream' : 'status',
      now,
      stamp,
      selected,
    )
  }
  function sampleFlow(time: number) {
    const sample = flowSample(store.unitObjects, time)
    if (sample) liveFlow.add(sample)
    showFlow()
  }
  function notified(method = '', params: unknown[] = []) {
    if (method === 'notify_mmu_telemetry') {
      telemetryStream.receive(params[0] as Batch)
    } else if (method === 'notify_status_update') {
      const [delta, time] = params as [PrinterObjects, number]
      session.acceptUnitObjects(delta)
      // Status is captured in either view; only the Live view shows it
      const state = session.advance(delta, time)
      sampleToolhead()
      sampleFlow(time)
      if (store.viewMode === 'live') presentLive(state)
      if (store.liveSubscribed) statusView.record(delta, time, state ?? null)
      if (store.viewMode !== 'live') {
        const mmu = delta.mmu
        if (mmu?.sensors) store.statusSensors = mmu.sensors
        draw()
        if (mmu && 'telemetry_mode' in mmu) {
          store.statusRecordMode = mmu.telemetry_mode ?? null
          renderRecordControl()
        }
      }
    } else if (['notify_klippy_ready', 'notify_klippy_shutdown', 'notify_klippy_disconnected'].includes(method)) {
      if (method === 'notify_klippy_ready') {
        editor.reload()
        statusView.clear()
      }
      store.resetStatus()
      shell.prompt.clear()
      telemetryStream.stop(false)
      if (store.viewMode === 'live') {
        store.liveTarget = null
        store.displayed = null
        store.stopMotion()
      }
      if (method === 'notify_klippy_ready') session.startView().catch((e) => message(failure(e), true))
      else if (store.viewMode === 'live') {
        page.showMode(t('Status.LiveUnavailable'))
        scene.clear()
      }
    } else if (['notify_active_spool_set', 'notify_spoolman_status_changed'].includes(method)) {
      libraryView.read()
    } else if (typeof params[0] !== 'string') {
      return
    } else if (method === 'notify_gcode_command') {
      consoleLog.line(params[0], 'command')
    } else if (method === 'notify_gcode_response') {
      // A macro's prompt is a dialog; its lines are console text too, drawn where host actions are asked for
      const text = params[0]
      for (const line of text.split('\n')) shell.prompt.accept(line)
      consoleLog.line(text)
    }
  }
  function socketClosed() {
    shell.prompt.clear()
    telemetryStream.stop(false)
    draw()
    sourceMode()
    if (!store.offline && !store.refused) setConnection(t('Status.Connection.Retrying'), 'disconnected')
  }
  function connectionRefused(problem: string) {
    page.connectionError = problem
    setConnection(t('Status.Connection.Refused'), 'disconnected')
  }
  function identifyConnection() {
    editor.forget()
    return connection.identify()
  }
  // The source shown, and its editor filled, before anything is asked of it
  async function sourceIdentified(probe: Setup) {
    page.urls = settings.printerUrls
    if (probe.connection_kind === 'live_machine') {
      store.setup = probe
      if (consoleLog.command === 'MMU_LOAD') consoleLog.command = '' // The simulator's default must not be one Enter away on a printer
      setConnection(t('Status.Connection.Printer'), 'connected')
      sourceMode()
      await editor.refreshLive().catch((error) => message(failure(error), true))
    } else {
      await refresh(probe)
      await restoreRealtime().catch((error) => simulatorMessage(failure(error), true))
    }
  }
  function presentLive(next: LiveScene | null | undefined) {
    if (!next) {
      if (!store.liveTarget) page.showMode(t('Status.LiveWaiting'))
      return
    }
    const previous = session.present(next)
    if (next.live_warnings?.length) setTimeout(draw, 1050)
    if (isSimulator() && previous?.unit !== next.unit) {
      const unit = next.units.indexOf(next.unit)
      if (unit >= 0 && store.unit !== unit) {
        selectUnit(unit)
        refresh().catch((error) => message(failure(error), true))
      }
    }
    draw()
  }
  // A status update as the page shows it: drawn in the Live view, and listed in the capture in either
  function statusArrived(delta: PrinterObjects, time: number, state: LiveScene | undefined, initial: boolean) {
    sampleFlow(time)
    if (store.viewMode === 'live') presentLive(state)
    // The Telemetry view's clog and tangle meters are the printer's own status while it follows the stream
    else if (state) draw()
    statusView.record(delta, time, state ?? null, initial)
  }
  const capture = shell.capture
  const statusView = createStatusView(
    {
      capture: (delta, time, initial, seq) =>
        capture.add(delta as Parameters<typeof capture.add>[0], time, initial, seq),
      clear: capture.clear,
      timeline: () => capture.timeline(store.replay),
      show: (seq, reveal) => capture.show(store.replay, seq, reveal),
    },
    { store, newReplay, now: () => animationNow(), redraw: draw },
  )
  function showLatest() {
    if (!statusView.showLatest()) page.showMode(t('Status.LiveWaiting'))
  }
  // The near-live stream shows the printer's event stream; sensor readings are overlaid while it is idle, and the
  // recording mode (a status variable) drives the telemetry log line. Both come from the status subscription.
  function showStreamStatus() {
    const mmu = store.liveState.objects.mmu
    store.statusSensors = mmu?.sensors || null
    store.statusRecordMode = mmu?.telemetry_mode ?? null
    renderRecordControl()
  }
  // The stream stayed open behind the Live view: show where it has got to
  function showStream() {
    showStreamStatus()
    store.session = store.sourceReplay.session
    if (store.events.length) followLive()
    traceView.render()
  }
  // The page cleared for the view chosen, before its source is asked for anything
  function viewChanged(mode: string, streaming: boolean) {
    scene.clear()
    if (mode === 'live' || !streaming || !store.events.length)
      page.showMode(
        mode === 'live'
          ? t('Status.LiveConnecting')
          : isSimulator()
            ? t('Status.WaitingSimulator')
            : t('Status.WaitingPrinter'),
      )
    sourceMode()
    showConnection()
    traceView.render()
  }
  function changeView(mode: string) {
    store.modeChosen = true
    session.changeView(mode as 'live' | 'playback').catch((e) => message(failure(e), true))
  }
  const editor = createEditor(
    {
      shown: () => {
        if (store.setup) page.setupRead(store.setup)
        sourceMode()
        showConnection()
      },
      listed: () => shell.editor.listed(store),
    },
    { store, rpc, sim, action, message },
  )
  function selectUnit(unit: number) {
    editor.selectUnit(unit)
  }
  function refresh(probed?: Setup) {
    return editor.refresh(probed)
  }
  store.unitObjectsChanged = () => scene.refreshMenu() // What can be sent follows the printer's state
  const commandHistory = new CommandHistory()
  // Where the printer says the toolhead is, added to the path it has taken
  let toolheadTrail = NO_TRAIL
  function sampleToolhead() {
    const status = liveToolhead(store.liveState.objects)
    if (status) toolheadTrail = trailStep(toolheadTrail, status.head, status.active)
  }
  const commands = createCommands(store, {
    rpc,
    history: commandHistory,
    followLive,
    page: {
      draw,
      sending: (script) => {
        consoleLog.scrollToEnd()
        scene.returnRackFor(script)
      },
      failed: (text) => {
        if (!consoleLog.endsWith(text)) consoleLog.line(text, 'error')
      },
    },
  })
  function sendScript(script: string) {
    commands.send(script)
  }
  // Progress and errors from the simulator's own controls show beside them
  function simulatorMessage(text: string, error = false) {
    page.simulatorMessage = { text, error }
  }
  const simulatorAction = (fn: () => Promise<void>) =>
    action(async () => {
      try {
        await fn()
      } catch (e) {
        simulatorMessage(failure(e), true)
        throw e
      }
    }, false)
  const restartProfile = (profile: string) =>
    simulatorAction(async () => {
      if (!profile) throw Error(t('Errors.NoProfile'))
      simulatorMessage(t('Status.Simulator.Restarting'))
      await sim.restart({ profile })
      selectUnit(0)
      await refresh()
      simulatorMessage(t('Status.Simulator.Restarted'))
    })
  const loadConfig = (chosenFiles: File[]) =>
    simulatorAction(async () => {
      const chosen = chosenFiles.filter((f) => f.name.endsWith('.cfg'))
      if (!hasMmuConfig(chosen.map((f) => f.webkitRelativePath || f.name))) throw Error(t('Errors.NoConfiguration'))
      const files = await Promise.all(
        chosen.map(async (f) => ({
          name: f.webkitRelativePath || f.name,
          text: await f.text(),
        })),
      )
      simulatorMessage(t('Status.Simulator.Loading'))
      await sim.restart({ files })
      selectUnit(0)
      await refresh()
      simulatorMessage(t('Status.Simulator.Loaded'))
    })
  // Temporary visual-debug clock: telemetry and simulator execution keep their original timing.
  const clock = createClock()
  // The rate is set as each frame is timed: the status view plays faster only while it is not following the printer
  const animationNow = () => {
    clock.setRate(
      animationRate({
        recorded: store.viewMode !== 'live' || !store.replay.following,
        speed: settings.get('playbackSpeed'),
        slow: shell.ui.debug.slowAnimation,
      }),
    )
    return clock.now()
  }
  const trace = shell.trace
  const traceView = {
    render: () => trace.render(store, settings.get('bowdenSpeed') > 1),
    follow: () => trace.follow(store),
  }
  watch(() => trace.showDetails, traceView.render)
  // UI, telemetry, and animation changes share the existing frame loop.
  function draw() {
    store.sceneDirty = true
  }
  // Everything one frame draws from: see view-model.ts. What the view finds settled is recorded here
  function currentView() {
    store.cursor = Math.max(0, Math.min(store.cursor, store.events.length - 1))
    const view = viewModel(store, {
      overlay: idleOverlay(store),
      spools: libraryView.entries,
      now: performance.now() / 1000,
    })
    if (view.caughtUp) store.replayingHistory = false
    return view
  }
  function renderScene() {
    if (store.viewMode === 'live' ? !store.displayed : !store.events.length || store.historyPending) return
    const view = currentView()
    if (store.offline) showFlow()
    page.showMode(view.modeText, view.modeDetail)
    page.positionText = view.positionText
    if (store.viewMode === 'live') statusView.show()
    const { warnings, unitSensors } = scene.render(view)
    // The printer as the meters are read of it, which is its latest status while it is followed
    const metered = meteredState(store, view)
    shell.publish({
      ...view,
      unitSensors,
      meters: flowMeters(metered),
      metered: { flow: metered.flow, unit: metered.unit },
      spoolmanSupport: store.unitObjects.mmu?.spoolman_support,
      status: store.viewMode === 'live' ? { count: store.replay.count, following: store.replay.following } : null,
    })
    const live = store.viewMode === 'live'
    renderPause()
    // A replayed step carries its own warnings; the printer's current ones are held until they have lasted
    renderWarning(
      live && !store.replay.following
        ? view.state.live_warnings || []
        : live
          ? lastingWarnings(
              store.liveWarnings,
              store.liveTarget?.live_warnings || [],
              performance.now(),
              view.state.action === 'Idle',
            )
          : warnings,
      store.viewMode === 'playback'
        ? selectorNotice(store.events, view.event as ReplayEvent, Boolean(store.playing), store.live && !store.paused)
        : null,
    )
  }
  const toggleSensor = (name: string, enable: boolean) =>
    action(async () => {
      const { enabled } = await sim.sensor(name, { enabled: enable })
      sensorsSwitched(store).sensors[name] = enabled ?? enable
      draw()
      message(enable ? t('Status.SensorEnabled', { name }) : t('Status.SensorDisabled', { name }))
    })
  // The simulator's sensor is put in a state: the status it then reports is what shows it
  const setSensor = (name: string, change: SensorChange) =>
    'enabled' in change
      ? toggleSensor(name, Boolean(change.enabled))
      : action(async () => {
          await sim.sensor(name, change)
          if (change.follow) message(t('Status.SensorFollowing', { name }))
          else message(change.triggered ? t('Status.SensorTriggered', { name }) : t('Status.SensorReleased', { name }))
        })
  const setRealtime = (factor: number) =>
    simulatorAction(async () => {
      const { realtime } = await sim.realtime(factor)
      if (store.setup) store.setup.realtime = realtime
      page.realtime = realtime
      shell.settings.set('simulatorSpeed', realtime)
    })
  // A simulator connected to runs at the speed last set here
  async function restoreRealtime() {
    const factor = savedRealtime(settings.get('simulatorSpeed'), store.setup?.realtime)
    if (factor === null) return
    const { realtime } = await sim.realtime(factor)
    if (store.setup) store.setup.realtime = realtime
    page.realtime = realtime
  }
  const arrowSteps = (key: string) =>
    arrowKeySteps(store.viewMode === 'live' ? store.replay.following : !store.paused && store.live, key)
  shell.settings.on('bowdenSpeed', () => traceView.render())
  function download(text: string, name: string) {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/x-ndjson' }))
    const link = document.createElement('a')
    link.href = url
    link.download = name
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  function downloadTelemetry() {
    if (!store.sourceRecords.length) return message(t('Errors.Telemetry.NoneCaptured'), true)
    download(source.saved(), 'happy-hare-motion.jsonl')
  }
  const saveStatus = () => download(store.statusLog.serialize(), 'happy-hare-status.jsonl')
  shell.settings.on('statusHistory', () => {
    store.replay.resize(historyLimit())
    if (store.replay.count) store.statusLog.trim(store.replay.entries[0].seq)
    statusView.renderTimeline()
    draw()
  })
  // One dropped beside a panel that takes it must not make the browser leave the page to open it
  const fileDragged = (event: DragEvent) => [...(event.dataTransfer?.types || [])].includes('Files')
  for (const type of ['dragover', 'drop'] as const)
    window.addEventListener(type, (event) => {
      if (fileDragged(event)) event.preventDefault()
    })
  async function loadRecording(file: File | null | undefined) {
    if (!file) return
    try {
      if (file.size > RECORDING_LIMIT) throw Error(t('Errors.Telemetry.TooLarge'))
      const text = await file.text()
      if (!looksLikeRecords(text)) throw Error(t('Errors.File.Unrecognized', { name: file.name }))
      const loaded = readRecording(text),
        { capture: captured, replay } = loaded
      // What it holds is said first, and it is loaded only if that is accepted
      const wanted = await page.confirmFile(
        captured
          ? captureSummary(file.name, captured.steps.length)
          : recordingSummary(file.name, loaded.records, replay.flow, replay.checkpoint),
      )
      if (!wanted) return
      if (store.connected) rpc('printer.objects.subscribe', { objects: {} }).catch(() => {}) // Not awaited: a long G-code would hold the load up
      await telemetryStream.stop()
      showRecording(store, loaded, () => transport.abandon(t('Errors.SwitchedOffline')))
      shell.prompt.clear()
      if (captured) {
        capture.clear()
        scene.clear()
        store.replay = newReplay()
        store.statusLog = new StatusLog(captured.config)
        store.statusLog.start = captured.start
        store.liveState = captured.liveState
        store.unitObjects = captured.objects
        store.unitObjectsChanged?.()
        captured.steps.forEach(({ status, eventtime, state, memory }, i) =>
          statusView.record(status, eventtime, state, i === 0, memory),
        )
        store.liveTarget = store.liveFrom = captured.last
        store.liveStart = animationNow()
        store.liveDuration = 1
        store.liveSettled = true
        store.replay.seek(0)
        store.displayed = store.replay.frame(0)
      }
      page.recordingName = t('Status.Recording', { name: file.name })
      setConnection(t('Status.Connection.Offline'), 'offline')
      sourceMode()
      showFlow(true)
      draw()
      traceView.render()
      if (replay.checkpoint) message(t('Status.Checkpoint'))
    } catch (error) {
      message(failure(error), true)
      // Said where it cannot be missed: the status line may be out of sight
      page.fileError = failure(error)
    }
  }

  const source = createSource(store, {
    followLive,
    page: {
      changed: renderConnectionControls,
      sessionChanged: () => consoleLog.clear(),
      draw,
      render: () => traceView.render(),
    },
  })
  const telemetryStream = new TelemetryStream(
    rpc,
    async (data) => {
      if (store.offline) return false
      store.historyPending = historyPending(data, store.historyUntil)
      source.update(data.records ?? [])
      showFlow()
      playback.skipHistory()
      const latest = store.viewMode === 'playback' ? store.rawEvents.at(-1)?.state : null
      const selectedGate = latest ? `${store.session}:${latest.unit}:${latest.gate}` : null
      if (latest && selectedGate !== store.parameterGate && isSimulator()) {
        store.parameterGate = selectedGate
        const unit = latest.units?.indexOf(latest.unit) ?? -1
        if (unit >= 0 && store.unit !== unit) {
          selectUnit(unit)
          refresh().catch((error) => message(failure(error), true)) // Not awaited: the batch must be acknowledged promptly
        }
      }
      // Past the window the stream starts again from a checkpoint. The sync controller's updates are not steps, and
      // have a window of their own
      const updates = store.sourceReplay.flow.ticks
      return store.sourceRecords.length - updates > historyLimit() || updates > FLOW_WINDOW
    },
    (error) => {
      setConnection(t('Status.Connection.StreamUnavailable'), 'warning')
      message(t('Errors.Telemetry.StreamFailed', { message: failure(error) }), true)
    },
  )
  const updateLiveIndicator = () => {
    const live = showingLive(store, telemetryStream),
      paused = pausedView(store, telemetryStream),
      busy = operating(store.liveState.objects.mmu)
    if (page.live === live && page.paused === paused && page.operating === busy) return
    page.live = live
    page.paused = paused
    page.operating = busy
    scene.refreshMenu()
  }
  const session = createSession(store, {
    rpc,
    stream: telemetryStream,
    now: animationNow,
    page: {
      status: statusArrived,
      leaving: statusView.dropLoaded,
      viewChanged,
      showStreamStatus,
      showLatest,
      showStream,
      identify: identifyConnection,
    },
  })
  const connection = createConnection(store, transport, {
    settings,
    page: {
      connecting: () => {
        page.connectionError = ''
      },
      opened: socketOpened,
      notified,
      closed: socketClosed,
      refused: connectionRefused,
      identified: sourceIdentified,
      start: session.begin,
    },
  })
  const frameLoop = createFrameLoop(store, {
    now: animationNow,
    rate: clock.rate,
    scene,
    settings,
    indicate: updateLiveIndicator,
    followStatus: statusView.follow,
    followTrace: () => traceView.follow(),
    seek,
    render: renderScene,
    report: (text) => message(text, true),
    schedule: (callback) => requestAnimationFrame(callback),
  })

  settings.errors((text) => message(text, true))
  function connect(typed: string) {
    try {
      const url = printerUrl(typed)
      telemetryStream.stop(false)
      statusView.dropLoaded()
      connection.reconnect(url)
      scene.clear()
      page.showMode(t('Status.LiveConnecting'))
    } catch (error) {
      message(failure(error), true)
    }
  }
  function forgetUrl(url: string) {
    settings.forgetUrl(url)
    page.urls = settings.printerUrls
  }
  page.urls = settings.printerUrls
  setEngine({
    store,
    rpc,
    redraw: draw,
    now: () => animationNow(),
    toolheadTrail: () => toolheadTrail,
    connect,
    forgetUrl,
    loadRecording,
    changeView,
    restartProfile,
    loadConfig,
    press: (control) => playback.press(control as Parameters<typeof playback.press>[0]),
    arrowSteps,
    send: sendScript,
    history: commandHistory,
    toggleSensor,
    setSensor,
    setRealtime,
    selectUnit,
    chooseUnit: editor.chooseUnit,
    refreshEditor: () => refresh(),
    applyParameter: editor.apply,
    seek,
    seekStep: (seq) => seek(store.events.findIndex((event) => event.seq === seq)),
    seekStatus: (seq) => {
      const index = store.replay.entries.findIndex((entry) => entry.seq === seq)
      if (index >= 0) statusView.seek(index)
    },
    seekStatusIndex: statusView.seek,
    saveTelemetry: downloadTelemetry,
    saveStatus,
  })
  page.sync(store)
  try {
    connection.connect()
  } catch (error) {
    message(failure(error), true)
  }
  requestAnimationFrame(frameLoop.animate)
}
