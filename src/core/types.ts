/*
 * Happy Hare Console
 * Shared types
 *
 * Copyright (C) 2022-2026  moggieuk#6538 (discord)
 *                          moggieuk@hotmail.com
 *
 * Goal: The shapes the modules pass between them: what Happy Hare reports, and the scene state made from it
 *
 * (\_/)
 * ( *,*)
 * (")_(") Happy Hare Ready
 *
 * This file may be distributed under the terms of the GNU GPLv3 license.
 */

// Happy Hare's values for a unit or a toolhead, by their configuration names
export interface Parameters {
  gate_homing_endstop?: string
  gate_parking_distance?: number
  gate_preload_parking_distance?: number
  form_tip_macro?: string
  gate_preload_endstop?: string
  gate_endstop_to_encoder?: number
  extruder_homing_endstop?: string
  [name: string]: unknown
}

// A filament as Happy Hare describes the active or the bypass one
interface FilamentDetails {
  color?: string
  filament_name?: string
  material?: string
  vendor?: string
  temperature?: number
  spool_id?: number
}

// `printer.mmu`, as far as the Console reads it
export interface MmuStatus {
  unit: string
  gate: number
  tool: number
  filament_pos: number
  filament_position?: number
  selector?: { grip?: string }
  filament_grip_state?: number
  sync_mode?: number
  drive_motors: { gear: string[]; extruder: string[] }
  sensors: Record<string, { triggered: boolean | null; enabled: boolean }>
  active_sensors: string[]
  gate_status?: number[]
  gate_color: string[]
  gate_color_alpha?: string[]
  gate_filament_name?: string[]
  gate_material?: string[]
  gate_vendor?: string[]
  gate_td?: number[]
  gate_temperature?: number[]
  gate_spool_id?: number[]
  gate_speed_override?: number[]
  gate_spool_rfid?: string[]
  gate_initial_weight?: number[]
  gate_remaining_weight?: number[]
  gate_td1_color?: string[]
  ttg_map?: number[]
  endless_spool_groups?: number[]
  td1?: unknown[]
  active_filament?: FilamentDetails
  bypass_filament?: FilamentDetails
  pending_nfc_tag?: unknown
  pending_spool_id?: number
  pending_spool_id_timeout?: number
  pending_td1?: unknown
  nfc?: unknown
  print_state?: string
  sync_feedback_state?: string | null
  sync_feedback_flow_rate?: number | null
  sync_feedback_flow_rate_calibrated?: number | null
  sync_feedback_rd_correction?: number | null
  flowguard?: FlowStatus['flowguard']
  tangle_prevention?: FlowStatus['tangle_prevention']
}
// What `printer.mmu` says of clog and tangle detection, and of the print it watches
export interface FlowStatus {
  print_state?: string
  sync_mode?: number
  sync_feedback_state?: string | null
  sync_feedback_flow_rate?: number | null
  sync_feedback_flow_rate_calibrated?: number | null
  sync_feedback_rd_correction?: number | null
  flowguard?: {
    active?: boolean
    enabled?: boolean | number
    // The encoder's detection: 0 off, 1 a fixed length, 2 a length that adapts
    encoder_mode?: number
    trigger?: string
    reason?: string
    // The detector that tripped, `buffer` or `encoder`. A Happy Hare that does not say is the buffer's
    source?: string
    // From -1, a tangle, to 1, a clog, and the furthest it has been each way
    level?: number
    max_clog?: number
    max_tangle?: number
  } | null
  tangle_prevention?: { enabled?: boolean; active?: boolean; boosted?: boolean } | null
}

export interface MachineExtruder {
  name: string
  retracted_length?: number
  filament_cut_fragment?: number
  filament_cut_fragment_position?: number | null
  filament_remaining?: number
  filament_remaining_color?: string
  target_temperature?: number
  nozzle_diameter?: unknown
  [status: string]: unknown
}
export interface MachineEncoder {
  name: string
  distance: number
  parameters?: { resolution?: number }
  status?: Record<string, unknown>
  // The gates whose filament passes it, where the unit has an encoder on each gate
  gates?: number[]
}
export interface MachineBuffer {
  name: string
  buffer_maxrange?: number
  buffer_range?: number
  buffer_spring_state?: string
  proportional?: boolean
  value?: number | null
}
// One MMU unit of `printer.mmu_machine`
export interface MachineUnit {
  gates: number[]
  sensors: string[]
  selector_type?: string
  filament_always_gripped?: boolean
  require_bowden_move?: boolean
  has_per_gate_heaters?: boolean
  has_bypass?: boolean
  // By the unit's gates in order, or by gate number
  bowden_lengths: number[] | Record<number, number>
  parameters: Parameters
  toolhead: { name?: string; display_name?: string; parameters: Parameters }
  extruder: MachineExtruder
  encoder?: MachineEncoder | null
  // By name, where the unit has an encoder on each gate; `encoder` is then the selected gate's
  encoders?: Record<string, MachineEncoder>
  buffer?: MachineBuffer | null
  espooler?: { operations?: Record<string, unknown> }
  td1_devices?: string[]
}
// `printer.mmu_machine`
export interface Machine {
  num_gates: number
  units: Record<string, MachineUnit>
  form_tip_macro: string
  purge_macro?: string
  park_macro?: string
  mmu_cutter?: { blade_pos?: number | null; cut_length?: number | null } | null
  parameters?: Parameters
}
// What a scene state is made from: the two printer objects and the macros' variables
export interface Facts {
  printer: { mmu: MmuStatus; mmu_machine: Machine }
  macros?: Record<string, Record<string, unknown>>
}

export type TipShape = string
// Where the path's fixed points are, in millimeters from the gate
export interface PathLayout {
  mmu_entry: number
  mmu_exit: number
  mmu_shared_exit: number
  mmu_encoder: number
  extruder_entry: number
  extruder_gears: number
  nozzle: number
  toolhead: number
}
export interface SensorReading {
  state: boolean | null
  enabled: boolean
  position: number | null
  assumed?: boolean
}
// Where a gate's filament homes or preloads, and how far from there it parks
export interface GateReference {
  endstop?: string
  parking: number
  offset?: number
  overshoot?: number
}
export interface FilamentSegment {
  start: number
  end: number
  tip_shape?: TipShape
  hair_length?: number
  color?: string
  alpha?: string
}
// The piece cut off at the MMU, until the cutter's release drops it
export interface Offcut {
  gate: number
  tip_shape?: TipShape
  hair_length?: number
  color?: string
  length?: number
  // How far down the blade got, where a live view holds the piece
  peak?: number
}
// One filament giving way to the next in the hotend
export interface PurgePlan {
  start_mm: number
  retained_mm: number
  old_color: string
  new_color: string
  mix_mm: number
  nozzle_arrival_mm?: number
}
export interface Cutter {
  kind: 'toolhead' | 'mmu'
  position: number
  before_extruder?: unknown
  blade?: number
  blade_pos?: number | null
  cut_length?: number | null
}
export interface UnitLayout {
  name: string
  gates: number[]
  selector_type: string | null
  buffer: string | null
  bypass?: boolean
}
export interface BufferDevice {
  maximum: number
  range: number
  rest: number
  spring?: string
  occupied: boolean
  proportional?: boolean
  value?: number | null
  travel: number
  displacement: number
  modeled_displacement: number
  excess: number
  // How far a gear has drawn the piston back inside a switch that is still closed: a switch lets go later than it closes
  latched?: number
}
export interface EncoderDevice {
  encoder_pos: number
  rotation?: number
  resolution?: number
  gates?: number[]
}
export interface BufferSummary {
  gates: number[]
  maxrange: number
  range: number
  spring?: string
  travel: Record<number, number>
  excess: Record<number, number>
  tension_travel: number
  compression_travel: number
}
export interface GateMap {
  filament_name?: (string | undefined)[]
  material?: (string | undefined)[]
  vendor?: (string | undefined)[]
  td?: number[]
  temperature?: (number | null | undefined)[]
  spool_id?: (number | undefined)[]
  speed_override?: number[]
  rfid?: string[]
  ttg_map?: number[]
  endless_spool_groups?: number[]
  initial_weight?: number[]
  remaining_weight?: number[]
}

// Everything one drawing of the scene is made from
export interface SceneState {
  unit: string
  units: string[]
  unit_layouts: UnitLayout[]
  unit_gates: number[]
  selector_type: string | null
  has_per_gate_heaters: boolean
  tool: number
  gate: number
  filament_pos: number
  filament_position: number | null | undefined
  filament_pos_name: string
  // By gate, with the bypass in the slot after the last
  tips: (number | undefined)[]
  tails: (number | null | undefined)[]
  tip_shapes: (TipShape | undefined)[]
  hair_lengths: (number | undefined)[]
  gate_colors: (string | undefined)[]
  gate_color_alpha: (string | undefined)[]
  gate_status: (number | undefined)[]
  spool_percentages: (number | null | undefined)[]
  layout: PathLayout
  sensors: Record<string, SensorReading>
  active_sensors: string[]
  gate_map: GateMap
  unit_sensors: string[]
  devices: Record<string, BufferDevice | EncoderDevice>
  buffers: Record<string, BufferSummary>
  object_status: Record<string, Record<string, unknown> | null>
  // Clog and tangle detection, where status reports it
  flow?: FlowStatus
  configuration: {
    parameters: Record<number, Parameters>
    calibration: Record<string, { bowden_lengths: number[] | Record<number, number> }>
    macros: Record<string, unknown>
    sensors: Record<string, boolean>
  }
  filament: {
    extruder: string
    retracted_length?: number
    residual_mm: number
    fragment_mm: number
    retained_color: string
    incoming_color: string
    incoming_alpha: string
  }
  cutters: Cutter[]
  cutter_pressed: boolean
  mmu_cutter_pressed: boolean
  mmu_offcut: Offcut | null
  espoolers: Record<string, unknown>
  // The toolhead as menuconfig names it, empty when it is not known
  toolhead_name: string
  extruder_target_temperature: number | null
  nozzle_diameter: number
  no_bowden_move: boolean
  mmu_gripped: boolean
  synced: boolean
  drive_motors: { gear: string[]; extruder: string[] }
  motors: Record<string, number>
  encoder_reference: GateReference
  unloaded_gates: number[]
  // Gates whose filament was fed in as far as the entry sensor and no further
  fed_in_gates?: number[]
  preload_reference: GateReference
  retained_segment: FilamentSegment | null
  extruded_mm: number
  purge_base_mm: number
  purge_transition: PurgePlan | null
  td1: { devices: string[]; colors: string[]; modes: unknown[] }
  nfc: {
    pending: unknown
    spool_id: number | null
    deadline: number | null
    td1: unknown
    driver: 'td1' | 'nfc' | null
    timeout: number | null
    readers: unknown
  }
  nozzle_color: string
  nozzle_outlet_color: string
  bowden_unabsorbed_mm: number
  sensor_conflicts: unknown[]
  // Set once the bypass has its slot
  num_gates?: number
  bypass_gate?: number
  bypass_colored?: boolean
  rack_unit?: string
}

// A scene state as playback draws it part way through a step
export interface SceneFrame extends SceneState {
  gate_focus?: number
  gate_slide?: number
  gate_from?: number
  gate_to?: number
  gate_retraction?: number
  gate_full_opacity?: number
  gate_progress?: number
  gate_feed?: number
  gate_eject?: { gate: number; withdraw: number; fade: number }
  cone_edge_opacity?: number
  purge_drop?: number
  nozzle_fill_fraction?: number
  nozzle_fill_from?: string | null
  visual_tips?: (number | undefined)[]
}

// Where a move took the toolhead
export interface ToolheadPath {
  from: number[]
  to: number[]
  origin?: number[]
  speed_mm_s?: number
  acceleration_mm_s2?: number
}
export interface StateChange {
  path: string[]
  value?: unknown
  remove?: boolean
}
// One record of Happy Hare's motion telemetry: what each kind of event carries is optional here
export interface TelemetryRecord {
  event: string
  sequence: number
  timestamp: number
  schema?: string
  version?: number
  session_id?: string
  checkpoint?: boolean
  // In a session record: when the clock the records are stamped with read zero, as Unix time
  clock_epoch?: number
  // In a sync_feedback_reset record: false where the controller starts again on a gate that was already synced
  hard?: boolean
  // In a print_start record: the file being printed, where one is named. In a print_end record: how it ended
  filename?: string
  print_state?: string
  // In a session record: what each unit's sync controller did before it (flow-stream.ts)
  sync_feedback_history?: Record<string, unknown>[]
  // In a recording_end record: why the recording of one toolchange ended (unloaded, print_end or error)
  reason?: string
  state?: Facts
  console_units?: Record<string, { name?: string; require_bowden_move?: boolean } | undefined>
  changes?: StateChange[]
  move_id?: unknown
  label?: string
  command?: string
  commandline?: string
  context?: unknown[]
  source?: string
  actuator?: string
  unit?: string
  gate?: number
  previous_gate?: number
  tool?: number
  filament_pos?: number
  filament_pos_name?: string
  homing_overshoot_mm?: number
  requested_mm?: number
  actual_mm?: number
  elapsed_s?: number
  estimated_duration_s?: number
  motor_mode?: string
  motors?: string[]
  homing?: boolean
  homed?: boolean
  endstop?: string
  trigger_state?: boolean
  speed_mm_s?: number
  extrusion_speed_mm_s?: number
  acceleration_mm_s2?: number
  position_reference?: string
  position_mm?: number
  target_position_mm?: number
  position_angle_deg?: number
  target_angle_deg?: number
  encoder_delta_mm?: number
  sensors?: Record<string, boolean | null>
  error?: string
  status?: string
  direction?: string
  output_power?: number
  mode?: string
  cutter?: string
  phase?: string
  blade_pos?: number
  toolhead?: ToolheadPath
  from?: number[]
  to?: number[]
  origin?: number[]
}
// What a step keeps of its telemetry: the record itself, or a move's start and outcome
type StepTelemetry = Partial<TelemetryRecord> & { start?: TelemetryRecord; outcome?: TelemetryRecord }
export interface ConfigChange {
  name: string
  before?: unknown
  after?: unknown
}
export interface GateTransition {
  gate: number
  kind: 'ejected' | 'preloaded'
  // How long an ejected filament takes to be withdrawn, where the scene has measured it
  withdraw_ms?: number
}
// One step of a replay: the state it leaves, and what a move adds to that
export interface ReplayEvent {
  version?: number
  session?: string | null
  seq: number
  time: number
  kind: string
  label?: string
  state: SceneState
  before?: SceneState
  settled_state?: SceneState
  settled_time?: number
  // The session's toolhead moves this step shows: [first, one past the last]
  path?: [number, number]
  telemetry?: StepTelemetry
  internal?: boolean
  // A step that is said over the scene as it is played (a print starting or ending, what is printed with), and
  // whether to point at the synchronization graph
  callout?: { sync?: boolean }
  // Where a print starts or ends
  print?: 'start' | 'end'
  // A stretch of printing beginning: what is printed with, the print's toolchange that led to it (and of how many,
  // once the print has ended), and which use of the gate this is, as the FlowGuard graph numbers them
  printing?: { gate: number; tool: number; use: number; toolchange?: number; total?: number }
  during_move?: boolean
  // The tool a toolchange step's command ended on
  tool?: number
  origin?: string
  actuator?: string
  changes?: ConfigChange[]
  cutter?: string
  move?: number
  toolhead?: ToolheadPath
  command?: string
  duration?: number
  source?: string
  requested?: number
  distance?: number
  speed?: number
  acceleration?: number
  homing?: boolean
  homed?: boolean
  endstop?: string
  error?: string
  outcome?: string
  motors?: Record<string, number>
  motor_mode?: string
  fast_bowden?: boolean
  filament_travel_mm?: number
  buffer_takeup_mm?: number
  buffer_takeup_after_mm?: number
  buffer_contact_fraction?: number
  buffer_release?: { approach_mm: number; travel_mm: number; from: number; to: number }
  homing_anchor?: boolean
  encoder_rehome?: boolean
  residual_separation_mm?: number
  purge_approach_mm?: number
  raw_before?: SceneState
  raw_state?: SceneState
  gate_transition?: GateTransition
  gate_preloading?: number
}

// A homing move under way, as status reports it
export interface Homing {
  endstops: string[]
  triggered: boolean
}
// `printer.mmu` as a status subscription reports it
export interface LiveMmu {
  gate: number
  tool: number
  filament_pos: number
  unit?: number
  filament_position?: number
  filament_position_live?: number
  filament_direction?: number
  bowden_progress?: number
  sync_mode?: number
  sync_drive?: boolean
  homing?: Homing | null
  action?: string
  print_state?: string
  num_toolchanges?: number
  next_tool?: number
  toolchange_purge_volume?: number
  sensors?: Record<string, boolean | null>
  gate_color?: string[]
  gate_color_rgb?: number[][]
  espooler?: string[]
  config_changes?: Record<string, Parameters | undefined>
  reason_for_pause?: string
  pause_hint?: string
  hotend_off_time?: number
  idle_timeout_time?: number
  enabled?: boolean
  spoolman_support?: string
  telemetry_mode?: string
  gate_spool_id?: number[]
  gate_status?: number[]
  drying_state?: string[]
  [field: string]: unknown
}
// The printer objects a subscription has reported, by name
export interface PrinterObjects {
  mmu?: LiveMmu
  configfile?: { settings?: Record<string, Parameters | undefined> }
  save_variables?: { variables?: Record<string, unknown> }
  [name: string]: Record<string, unknown> | undefined
}
// Where the Live view last put the selected gate's tip, and how it is following the reported position
export interface TipMemory {
  unit: string
  gate: number
  pos: number
  filamentPosition: number | undefined
  tip: number
  frame?: 'anchor' | 'nozzle'
  anchor?: number
  ceiling?: number
  direction?: 1 | -1
  cutting?: boolean
  ahead?: number
  // That the gear alone was moving it
  alone?: boolean
  // How far the gear has turned without moving it
  taken?: number
  slack?: number
  // A loaded filament being cut before the extruder: what the position is counted from, which motors moved it last,
  // the tension the gear holds, and the cut once made with what it cut off
  offset?: number
  drive?: number
  tension?: number
  severed?: boolean
  fragment?: { start: number; end: number }
  // The extruder's commanded position, and what the live position is counted from it
  extruded?: number
  counted?: number
  // What a parked filament moved by hand is followed from: the commanded position, the gate's status, what its
  // sensors read, and that it has been moved
  commanded?: number
  contents?: number
  sensed?: Record<string, boolean>
  byHand?: boolean
}
// A scene state made from status, with what only status reports
export interface LiveScene extends SceneFrame {
  homing?: Homing | null
  bowden_progress?: number
  action?: string
  num_toolchanges?: number
  next_tool?: number
  filament_position_live?: number
  tip_resolved?: boolean
  // Where the tip turned around since the last update
  tip_via?: number
  tip_followed?: boolean
  // How far the gear has turned without moving the filament end
  gear_taken_mm?: number
  live_warnings?: string[]
  cutter_stroke?: { toolhead: number; mmu: number }
  cutter_release?: number
}
