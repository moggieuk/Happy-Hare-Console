import {short as sensorName, DEFAULT_COLOR, round1, clamp, clamp01} from './util.js';

// The drawing's vertical axes: the MMU side (Bowden exit, gears, sensors) on the left, the extruder column on the right.
import {isBypass} from './bypass.js';
import {td1Scanner} from './td1.js';
export const SCENE_WIDTH=850, BOWDEN_EXIT_X=270, EXTRUDER_X=680;
// The buffer sits on the Bowden's horizontal run; everything left of its centre belongs to the MMU side.
export const BUFFER_CENTER_X=BOWDEN_EXIT_X+200;
export const VIRTUAL_COLUMNS=6;
// From the exit up and over to the top of the extruder: a vertical run, then a rounded horizontal run at y=75.
export const BOWDEN_STRAIGHT_TOP=150;
// A scanner in the Bowden sits just before its top bend, whatever the selector
export const TD1_TOP=BOWDEN_STRAIGHT_TOP+12;
const bowdenToExtruder=endY=>`L${BOWDEN_EXIT_X} ${BOWDEN_STRAIGHT_TOP} Q${BOWDEN_EXIT_X} 75 ${BOWDEN_EXIT_X+95} 75 L${EXTRUDER_X-95} 75 Q${EXTRUDER_X} 75 ${EXTRUDER_X} 170 L${EXTRUDER_X} ${endY}`;

// How the Bowden descends into the MMU: from the hub at the exit, over a diagonal, to the lane of a gate,
// then on to the extruder. `pathFrom` starts at height `start` and ends at `endY` in the extruder.
// The straight run below the shoulder holds a gate's exit sensor, its park, the gears and the entry sensor
function bowdenDescent(verticalOffset, shoulderRise=0) {
  const bottom=570+verticalOffset, shoulder=346-shoulderRise+verticalOffset, hub=156+verticalOffset;
  const distanceAtY=laneX=>{
    const diagonal=Math.hypot(laneX-BOWDEN_EXIT_X,shoulder-hub);
    return y=>y>=shoulder ? bottom-y : y<=hub ? bottom-shoulder+diagonal+hub-y
      : bottom-shoulder+diagonal*(shoulder-y)/(shoulder-hub);
  };
  const bend=20, sweep=46;
  const branchPath=(x,start=bottom)=>{
    // Each bend starts `bend` along the vertical, just above an exit sensor, and sweeps `sweep` along the
    // diagonal, which softens the radius.
    const diagonalLength=Math.hypot(BOWDEN_EXIT_X-x,hub-shoulder);
    const dx=(BOWDEN_EXIT_X-x)*sweep/diagonalLength, dy=(hub-shoulder)*sweep/diagonalLength;
    return `M${x} ${start} V${shoulder+bend} Q${x} ${shoulder} ${x+dx} ${shoulder+dy} L${BOWDEN_EXIT_X-dx} ${hub-dy} Q${BOWDEN_EXIT_X} ${hub} ${BOWDEN_EXIT_X} ${hub-bend}`;
  };
  const lane=x=>({distanceAtY:distanceAtY(x),
    pathFrom:(start=bottom,endY=449)=>`${branchPath(x,start)} ${bowdenToExtruder(endY)}`});
  // `joined` is where every gate's path has finished bending into the one Bowden
  const joined=hub-bend;
  // Where devices sit on a merged selector's path, as heights: A the top of a gate's vertical section before its
  // bend, B past that bend on every gate's diagonal, C where the gates have merged, T just before the Bowden's top
  // bend, D halfway from C to T. `near0` and `near1` are a pair drawn close together around C, the first met and then the second
  const refs={A:shoulder+bend,B:shoulder-sweep+6,C:joined,D:(joined+TD1_TOP)/2,T:TD1_TOP,near0:joined+7,near1:joined-12};
  return {bottom,shoulder,hub,joined,refs,branchPath,lane};
}

// A selector with one gate position (not virtual) uses the path of the right-most gate of a four gate virtual selector,
// which sits further from the exit than the rest and so brings the unit closer to the middle of the drawing.
export const bowdenLaneOffset=spacing=>1.5*spacing;
export function bowdenLane(spacing=54, verticalOffset=0) {
  const x=BOWDEN_EXIT_X+bowdenLaneOffset(spacing);
  return {x,...bowdenDescent(verticalOffset).lane(x)};
}

// Which side of a virtual selector's gates the 'synced' indicator sits: left while the gears are in the first half
// of the gates, right in the second half and at the centre.
export const syncIndicatorSide=({branches,active})=>branches.indexOf(active) < (branches.length-1)/2 ? -1 : 1;

// Only a linear selector carries one gear along its gates, drawn as a rack sliding under the Bowden. Every other
// kind (virtual, rotary, servo, indexed, macro) has its gates merge into the Bowden. One not reported is taken as linear.
export const mergedSelector=type=>Boolean(type) && !type.startsWith('Linear');
// A merged selector's gates bend toward the Bowden this much higher than a linear selector's lane does
const MERGED_SHOULDER_RISE=16;
export function virtualSelectorLayout(state, spacing=54, verticalOffset=0) {
  if (!mergedSelector(state.selector_type)) return null;
  const gates=state.unit_gates || state.tips.map((_,index)=>index);
  const columns=Math.min(VIRTUAL_COLUMNS,gates.length), selected=Math.max(0,gates.indexOf(state.gate));
  const firstGate=Math.floor(selected/VIRTUAL_COLUMNS)*VIRTUAL_COLUMNS, rowGates=gates.slice(firstGate,firstGate+VIRTUAL_COLUMNS);
  const branches=rowGates.map((gate,column)=>({gate,x:BOWDEN_EXIT_X+(column-(columns-1)/2)*spacing}));
  const active=branches.find(branch=>branch.gate===state.gate) || branches[0];
  if (!active) return null;
  const {bottom,shoulder,hub,joined,refs,branchPath,lane}=bowdenDescent(verticalOffset,MERGED_SHOULDER_RISE);
  return {branches,active,bottom,shoulder,hub,joined,refs,branchPath,parkDistance:bottom-shoulder-12,...lane(active.x)};
}

// Every unit side by side as one scrollable rack. The rack slides so the focused gate (or, for a virtual
// selector, its unit) stays under the Bowden exit. Gates wrap into rows within their unit.
// `manual` is an extra shift from the edge arrows; the clamped value is returned.
export function rackGrid(layouts, {focus, slide=null, spacing, angle, manual=0, bleed=0, fullOpacity=1, availableWidth=SCENE_WIDTH, gap=18}) {
  const padding=17*3.3*Math.cos(angle)+(34/3)*3.3*Math.sin(angle)/2+24, margin=14;
  const capacity=Math.max(1,Math.floor((availableWidth-2*margin-2*padding)/spacing)+1);
  const units=[], lanes=[], anchors=new Map(), laneExit=BOWDEN_EXIT_X+bowdenLaneOffset(spacing);
  let left=0;
  for (const layout of layouts) {
    const count=layout.gates.length;
    if (!count) continue;
    const virtual=mergedSelector(layout.selector_type);
    const columns=Math.min(virtual ? VIRTUAL_COLUMNS : capacity,count), width=(columns-1)*spacing+2*padding;
    units.push({name:layout.name,gates:layout.gates,virtual,columns,first:left+padding,last:left+padding+(columns-1)*spacing,rows:Math.ceil(count/columns),left,right:left+width});
    layout.gates.forEach((index,slot)=>{
      const x=left+padding+(slot%columns)*spacing;
      lanes.push({index,row:Math.floor(slot/columns),x,unit:layout.name,virtual});
      anchors.set(index,virtual ? left+width/2 : x-bowdenLaneOffset(spacing));
    });
    left+=width+gap;
  }
  const first=lanes[0]?.index, anchorOf=gate=>anchors.get(gate) ?? anchors.get(first) ?? BOWDEN_EXIT_X;
  // A slide moves the rack by distance, so its speed stays constant across the gap between units.
  const low=Math.floor(focus), high=Math.ceil(focus);
  const anchor=slide ? anchorOf(slide.from)+(anchorOf(slide.to)-anchorOf(slide.from))*slide.t
    : anchorOf(low)+(anchorOf(high)-anchorOf(low))*(focus-low);
  const rackRight=Math.max(0,left-gap);
  // A slide that starts with the rack scrolled by hand goes straight from there to the gate it is selecting.
  // `hidden` is one scrolled far enough to have hidden the Bowden already
  const direct=Number.isFinite(slide?.start), hidden=direct && Boolean(slide.hidden), travelled=direct ? clamp01(slide.progress ?? slide.t) : 0;
  const base=direct ? slide.start+(BOWDEN_EXIT_X-anchorOf(slide.to)-slide.start)*travelled*travelled*(3-2*travelled) : BOWDEN_EXIT_X-anchor;
  const applied=direct ? 0 : Math.max(Math.min(0,availableWidth-margin-(rackRight+base)),Math.min(Math.max(0,margin-base),manual));
  const shift=base+applied;
  // Everything on the MMU side of the exit (Bowden, gears, sensors) stays attached to the unit holding the
  // selected gate. When the gate change crosses units it fades before the slide starts (`fullOpacity` is the
  // animation's own fade phase), stays hidden while the units pass, and fades in again once the new unit is in
  // place. Moving between gates of one unit never fades. Scrolled by hand, it fades as the exit leaves the unit, and
  // a slide that starts with it hidden keeps it so until the new unit is in place.
  const unitOf=gate=>units.find(unit=>unit.gates.includes(gate)) ?? units[0];
  const attached=(unit,role)=>{
    if (!unit) return 1;
    if (slide) return (role==='from' && slide.t===0 && !hidden) || (role==='to' && slide.t===1) ? fullOpacity : 0;
    return unit.virtual ? clamp01(Math.min(BOWDEN_EXIT_X-(unit.left+shift),unit.right+shift-BOWDEN_EXIT_X)/padding)
      : clamp01(1-Math.max(0,unit.first+shift-laneExit,laneExit-(unit.last+shift))/spacing);
  };
  const from=slide ? slide.from : low, to=slide ? slide.to : high;
  const reach=unitOf(from)===unitOf(to) && slide && !hidden ? 1 : Math.max(attached(unitOf(from),'from'),attached(unitOf(to),'to'));
  return {rows:Math.max(1,...units.map(unit=>unit.rows)),shift,manual:applied,reach,
    // Only units actually clipped by the panel edge (which bleeds out by `bleed`) call for an arrow.
    overflow:{left:shift<-bleed,right:rackRight+shift>availableWidth+bleed},
    units:units.map(unit=>({...unit,left:unit.left+shift,right:unit.right+shift})),
    // The spool passing under the exit rises with it; a virtual unit's spools rise by gate number instead.
    lanes:lanes.map(lane=>({...lane,x:lane.x+shift,lift:10*Math.max(0,1-(lane.virtual ? Math.abs(lane.index-focus) : Math.abs(lane.x+base-laneExit)/spacing))}))};
}

// Once scrolled away, the MMU side stays detached (faded) until the selected spool is back under the Bowden, then
// fades back in over `spacing` of scroll. A selection slide has its own fade and never stays detached.
export function bowdenAttachment(detached, reach, offset, spacing, sliding=false) {
  if (sliding) return {detached:false,reach};
  const alignment=clamp01(1-Math.abs(offset)/spacing);
  const held=(detached || reach<1) && alignment<1;
  return {detached:held,reach:held ? Math.min(reach,alignment) : reach};
}

// How bright the selected gate's path into the Bowden is. During a gate change it fades out over the first part
// of the slide and back in over the last, the same however far apart the gates are.
const BRANCH_FADE=.25;
export function branchFade(state) {
  if (state.gate_slide===undefined) return Math.max(0,1-Math.abs(state.gate-(state.gate_focus ?? state.gate)));
  const arriving=state.gate===state.gate_to;
  return clamp01(1-(arriving ? 1-state.gate_slide : state.gate_slide)/BRANCH_FADE);
}

// Whether a gate's branch draws its own dim cone tip. The selected gate's is drawn bright over it, and fades with
// its path during a gate change: the dim one is then what is left showing
export const parkedTipShown=(branchGate,gate,fade)=>branchGate!==gate || fade<1;

// How selected a gate looks while the selection moves. Only the gate being left and the gate being reached
// change; gates the selection passes over stay unselected.
export function gateSelectionLit(state, gate) {
  const from=state.gate_from ?? state.gate, to=state.gate_to ?? state.gate, span=Math.abs(to-from);
  const arrived=state.gate_focus===undefined || !span ? 1 : clamp01(Math.abs(state.gate_focus-from)/span);
  return gate===to ? arrived : gate===from ? 1-arrived : 0;
}

const gateTiming={retract:200,fade:340,slide:900,advance:200};
// Between a virtual selector's own gates nothing retracts or fades, so the selection moves at once
const gatePhases=event=>mergedSelector(event.state?.selector_type) && event.before?.unit===event.state.unit
  ? {...gateTiming,retract:0,fade:0,advance:0} : gateTiming;
const gateDuration=event=>{ const {retract,fade,slide,advance}=gatePhases(event); return retract+2*fade+slide+advance; };

// Residual contact melts only the immersed hair; retain at least 5mm.
export function shortenedHair(length, tip, residualTop) {
  return Math.max(5,Math.min(length,residualTop-tip-1));
}

/* Copyright (C) 2022-2026 Paul Morgan. GPLv3. */
export function interpolate(event, fraction) {
  const a = event.before, b = event.state;
  if (!a || fraction >= 1) return event.settled_state || b;
  const motorMode = event.telemetry?.start?.motor_mode || event.motor_mode;
  const synced = ['gear+extruder', 'extruder+gear', 'synced'].includes(motorMode);
  const hasMotorMode = event.kind === 'movement' && Boolean(motorMode);
  if (fraction <= 0) return hasMotorMode ? {...a, synced} : a;
  if (event.kind === 'gate_changed') {
    const selection=clamp01((fraction-.25)/.5);
    const eased = selection*selection*(3-2*selection);
    const state = structuredClone(fraction < .5 ? a : b);
    const from = a.gate >= 0 ? a.gate : b.gate;
    const to = b.gate >= 0 ? b.gate : a.gate;
    state.gate_focus = from+(to-from)*eased;
    Object.assign(state,{gate_slide:eased,gate_from:from,gate_to:to}); // Pixel progress of the rack slide
    const retract=fraction < .25 ? fraction/.25 : fraction > .75 ? (1-fraction)/.25 : 1;
    state.gate_retraction=retract*retract*(3-2*retract);
    return state;
  }
  if (event.kind === 'cut') return fraction < .4 ? a : b;
  if (event.gate_transition) return gateTransitionFrame(event.gate_transition,a,b,fraction);
  if (gripChanges(event)) return fraction < .4 ? a : event.settled_state || b; // The late grip change belongs to this step
  const mix = (x,y) => typeof x === 'number' && typeof y === 'number' ? x+(y-x)*fraction : x;
  const s = structuredClone(a);
  if (hasMotorMode) s.synced = synced;
  s.tip_shapes = b.tip_shapes || a.tip_shapes;
  if (a.tip_shapes?.[b.gate] === 'square' && b.tip_shapes?.[b.gate] === 'cone'
      && b.tips[b.gate] < a.tips[b.gate]) s.cone_edge_opacity=fraction;
  // Older captures flagged the successful reverse-home endpoint as a clear-sensor conflict.
  const reverseHome = event.homing && event.homed && (event.distance ?? event.requested) < 0;
  s.sensor_conflicts = (b.sensor_conflicts || []).filter(warning =>
    !reverseHome || warning !== `${event.endstop}: movement past a clear sensor`);
  for (const key of ['tips','tails']) s[key] = a[key].map((x,i)=>mix(x,b[key][i]));
  s.filament_position = mix(a.filament_position,b.filament_position);
  if (event.raw_before && event.raw_state && !event.homing_anchor) {
    // Reach a physical stop at commanded pace, then hold while gears keep feeding.
    s.tips = a.tips.map((tip, i) => {
      const delta = i === b.gate && event.filament_travel_mm != null ? event.filament_travel_mm
        : event.raw_state.tips[i] - event.raw_before.tips[i];
      const takeup=i === b.gate ? event.buffer_takeup_mm || 0 : 0;
      const approach=event.buffer_takeup_after_mm || 0;
      const recovered=takeup && delta < 0 ? Math.min(takeup,Math.max(0,-delta*fraction-approach)) : 0;
      const candidate = tip + delta*fraction+recovered;
      return delta >= 0 ? Math.min(candidate, b.tips[i]) : Math.max(candidate, b.tips[i]);
    });
  }
  const gate=b.gate;
  if (a.tip_shapes?.[gate] === 'cone' && b.tip_shapes?.[gate] === 'square'
      && b.tips[gate] >= b.layout.nozzle-.001) {
    s.tip_shapes=[...s.tip_shapes];
    s.tip_shapes[gate]='cone';
  }
  s.hair_lengths=(b.hair_lengths || a.hair_lengths || []).map((length,i)=>
    a.tip_shapes?.[i] === 'cone' && s.tips[i] > a.tips[i] && s.tips[i] >= s.layout.extruder_gears
      ? shortenedHair(a.hair_lengths?.[i] ?? 15,s.tips[i],s.layout.nozzle-s.filament.residual_mm) : length);
  if (a.retained_segment) {
    const segment = a.retained_segment;
    const gate = b.gate;
    const push = Math.max(0, s.tips[gate] - Math.max(a.tips[gate], segment.start));
    const nozzle = b.layout.nozzle;
    s.retained_segment = {...segment, start: Math.min(nozzle, segment.start+push),
      end: Math.min(nozzle, segment.end+push)};
    if (push > 0 && segment.tip_shape === 'cone')
      s.retained_segment.hair_length=shortenedHair(segment.hair_length ?? 15,segment.end+push,nozzle-s.filament.residual_mm);
    if (s.retained_segment.start >= s.retained_segment.end) s.retained_segment = null;
  }
  s.extruded_mm = a.extruded_mm || 0;
  const emitted = (b.extruded_mm || 0) - s.extruded_mm;
  if (emitted > 0) {
    const gate = b.gate;
    const segment = a.retained_segment;
    const approach = event.purge_approach_mm ?? (segment
      ? Math.max(0,segment.start-a.tips[gate]) + Math.max(0,(b.layout.nozzle-(b.filament?.residual_mm || 0))-segment.end)
      : Math.max(0,(b.layout?.nozzle ?? a.tips[gate])-a.tips[gate]));
    s.extruded_mm += Math.max(0, Math.min(emitted, (approach + emitted) * fraction - approach));
  }
  s.purge_base_mm = b.purge_base_mm ?? 0;
  if ((b.purge_base_mm || 0) > (a.purge_base_mm || 0)) {
    s.purge_base_mm = a.purge_base_mm || 0;
    s.purge_drop = fraction;
  }
  s.purge_transition = b.purge_transition || a.purge_transition;
  s.nozzle_color = purgeColor(s, s.extruded_mm);
  s.nozzle_outlet_color = purgeOutletColor(s,s.extruded_mm);
  if ((emitted <= 0 || a.nozzle_outlet_color === b.nozzle_outlet_color) && a.nozzle_outlet_color && b.nozzle_outlet_color) {
    s.nozzle_outlet_color=purgeColor({purge_transition:{start_mm:0,retained_mm:1,mix_mm:1,
      old_color:a.nozzle_outlet_color,new_color:b.nozzle_outlet_color}},fraction);
  }
  for (const [name,value] of Object.entries(b.motors)) s.motors[name]=mix(a.motors[name]||0,value);
  const contact=event.buffer_contact_fraction;
  const bufferFraction=contact == null ? fraction : clamp01((fraction-contact)/Math.max(1e-9,1-contact));
  const bufferMix=(x,y)=>typeof x === 'number' && typeof y === 'number' ? x+(y-x)*bufferFraction : x;
  for (const [name,device] of Object.entries(a.devices)) {
    for (const [key,value] of Object.entries(device)) s.devices[name][key]=(name.endsWith(':buffer') ? bufferMix : mix)(value,b.devices[name]?.[key]);
  }
  const wheel=s.devices[`${b.unit}:encoder`], turned=b.devices[`${b.unit}:encoder`]?.rotation;
  if (wheel && typeof turned === 'number' && typeof a.devices[`${b.unit}:encoder`]?.rotation === 'number') {
    const from=a.devices[`${b.unit}:encoder`].rotation;
    wheel.rotation=from+(turned-from)*encoderTurnFraction(a.tips[gate],b.tips[gate],s.tips[gate],b.layout?.mmu_encoder,fraction);
  }
  s.bowden_unabsorbed_mm = mix(a.bowden_unabsorbed_mm || 0,b.bowden_unabsorbed_mm || 0);
  for (const [name, device] of Object.entries(s.devices)) {
    if (!name.endsWith(':buffer') || !Number.isFinite(device.displacement) || !(device.maximum > 0)) continue;
    if (event.buffer_release && name === `${s.unit}:buffer`) {
      const {approach_mm,travel_mm,from,to}=event.buffer_release;
      const released=Math.max(0,travel_mm*fraction-approach_mm);
      device.displacement=from+Math.sign(to-from)*Math.min(Math.abs(to-from),released);
    }
    device.travel = Math.max(0,Math.min(device.maximum,device.displacement));
    device.excess = device.displacement-device.travel;
    if (!device.proportional) device.value = Math.max(-1,Math.min(1,(2*device.travel-device.maximum)/(device.range || device.maximum)));
    if (name === `${s.unit}:buffer`) s.bowden_unabsorbed_mm = device.excess;
  }
  const occupancy = (state, name, position) => {
    const suffix=name.match(/_(\d+)$/), gate=suffix?Number(suffix[1]):state.gate;
    return gate>=0 && state.tips[gate]>=position && (state.tails[gate]===null || state.tails[gate]<=position);
  };
  for (const [name,sensor] of Object.entries(s.sensors)) {
    const end=b.sensors[name];
    if (!end || sensor.state===null || end.state===null || sensor.position===null) continue;
    if (/filament_(tension|compression)$/.test(name)) {
      const geometry=Object.values(a.buffers).find(g=>g.gates.includes(a.gate));
      const next=Object.values(b.buffers).find(g=>g.gates.includes(a.gate));
      if (geometry && next) {
        const travel=s.devices[`${s.unit}:buffer`]?.travel ?? Math.max(0,Math.min(geometry.maxrange,bufferMix(geometry.travel[a.gate]+(geometry.excess?.[a.gate] || 0),next.travel[a.gate]+(next.excess?.[a.gate] || 0))));
        const threshold=name.endsWith('tension')?v=>v<=(geometry.tension_travel || 0):v=>v>=geometry.compression_travel;
        if (sensor.state !== end.state && threshold(geometry.travel[a.gate])===sensor.state && threshold(next.travel[a.gate])===end.state) sensor.state=threshold(travel);
      }
    } else if (!name.includes('encoder') && occupancy(a,name,sensor.position)===sensor.state && occupancy(b,name,end.position)===end.state) {
      sensor.state=occupancy(s,name,sensor.position);
    }
  }
  // Recorded buffer sensors bound inferred relaxation, including between frames.
  for (const [name,device] of Object.entries(s.devices)) {
    if (!name.endsWith(':buffer')) continue;
    const unit=name.slice(0,-7);
    const triggered=suffix=>Object.entries(s.sensors).some(([n,v])=>
      n.startsWith(unit+':') && n.endsWith(suffix) && v.enabled !== false && v.state === true);
    const piston=bufferPiston(device,triggered('filament_tension'),triggered('filament_compression'));
    device.travel=piston.position;
    device.displacement=piston.position+piston.excess;
    device.excess=piston.excess;
  }
  return s;
}
// All positions use the same drawing-path coordinates. Sensor readings win last.
export function constrainFilament(tip, tail, sensors, fragments = [], reported = []) {
  let lower = 0, upper = Infinity;
  const warnings = [...reported];
  for (const sensor of sensors) {
    const {position,state,name} = sensor;
    // A sensor drawn at a nominal place says nothing about where the tip is
    if (!Number.isFinite(position) || sensor.enabled === false || typeof state !== 'boolean' || sensor.assumed) continue;
    const fragment = fragments.some(part => part.start <= position && part.end >= position);
    if (!state && (tail === null || tail <= position)) {
      upper = Math.min(upper, position);
      // The tip is still pulled back to the sensor, but an encoder-derived estimate within the
      // sensor's tolerance (the encoder resolution) of it is not a disagreement worth reporting.
      if (tip > position + (sensor.tolerance || 0) || fragment) warnings.push(`${name}: estimated tip is beyond a clear sensor`);
    } else if (state && !fragment && (tail === null || tail <= position)) {
      lower = Math.max(lower,position);
    }
  }
  if (lower > upper) warnings.push('Presence sensors disagree');
  const bounded = value => Math.max(0,Math.min(upper,Math.max(lower,value)));
  return {tip:bounded(tip), warnings:[...new Set(warnings)]};
}

// A parked tip as the gate's own sensors allow it to be shown. They are drawn at nominal places, so a tip resolved
// from status, in millimetres, has not been held to them
export const heldByGateSensors=(tip,tail,sensors)=>constrainFilament(tip,tail,
  sensors.filter(sensor=>/^mmu_(?:entry|exit)(?:_\d+)?$/.test(String(sensor.name).split(':').at(-1)))).tip;

// A gate's tip as the toolhead sensors allow it to be shown: at least at a triggered one, at most at a clear one
export function visualTip(s, gate) {
  let result=s.tips[gate];
  for (const [name,sensor] of Object.entries(s.sensors || {})) {
    if (s.active_sensors && !s.active_sensors.includes(name)) continue;
    if (!['extruder','toolhead'].includes(sensorName(name)) || sensor.enabled === false || !Number.isFinite(sensor.position)) continue;
    const fragment=s.retained_segment;
    if (fragment && fragment.start<=sensor.position && fragment.end>=sensor.position) continue;
    if (sensor.state === true) result=Math.max(result,sensor.position);
    else if (sensor.state === false) result=Math.min(result,sensor.position);
  }
  return result;
}

// A sensor reading can hold the drawn tip back from where a move's distance puts it. Blend that hold from the
// move's start to its end, so the tip leaves from where it was drawn and arrives where it will be drawn.
export function movingTip(free, progress, startHold, endHold) {
  return free + startHold*(1-progress) + endHold*progress;
}

// Where a playing move's tip was last drawn, when that is where the move starts. A move played backward starts
// from its end, so its start is wherever the state before it is drawn.
export const drawnStart=(last,gate,from,reverse)=>!reverse && last?.gate===gate && Math.abs(last.raw-from)<25 ? last.drawn : null;

// An empty gate has no filament to show: what was drawn there withdraws into the spool, and returns the same way.
// `previous` is the last result (null at first); the result's `tip` is the one to draw.
// `placed` is a filament put there by hand, which is there at once.
export function withdrawTip(previous, {gate, tip, empty, spool, now, animate = true, placed = false}) {
  const last = previous?.gate === gate ? previous : {tween: null, shown: empty ? spool : tip};
  const tween = tweenTo(animate && !(placed && !empty) ? last.tween : null, empty ? 1 : 0, now, 450);
  const shown = !empty && tween.value === 0 ? tip : last.shown;
  const from = empty ? shown : tip;
  return {gate, tween, shown, tip: from + (Math.min(from, spool) - from)*tween.value};
}

// Approximate each discrete move from rest; recorded distances remain authoritative.
function motionProfile(event) {
  const distance=Math.abs(event.distance ?? 0), speed=event.speed, acceleration=event.acceleration;
  if (event.kind !== 'movement' || !Number.isFinite(distance) || distance <= 0
      || !Number.isFinite(speed) || speed <= 0 || !Number.isFinite(acceleration) || acceleration <= 0) return null;
  const stopAtSensor=Boolean(event.homing && event.homed);
  const ramps=stopAtSensor ? 1 : 2;
  const peak=Math.min(speed,Math.sqrt(2*acceleration*distance/ramps));
  const rampTime=peak/acceleration, rampDistance=peak*rampTime/2;
  const cruiseTime=Math.max(0,(distance-ramps*rampDistance)/peak);
  return {distance,acceleration,peak,rampTime,rampDistance,cruiseTime,
    seconds:ramps*rampTime+cruiseTime};
}

export function motionFraction(event, timeFraction) {
  if (timeFraction <= 0) return 0;
  if (timeFraction >= 1) return 1;
  const profile=motionProfile(event);
  if (!profile) return timeFraction;
  const {distance,acceleration,peak,rampTime,rampDistance,cruiseTime,seconds}=profile;
  const time=timeFraction*seconds;
  const travelled=time < rampTime ? acceleration*time*time/2
    : time < rampTime+cruiseTime ? rampDistance+peak*(time-rampTime)
    : distance-acceleration*(seconds-time)**2/2;
  return clamp01(travelled/distance);
}

const gripChanges = event => event.kind === 'selector_move' && event.before
  && (event.settled_state || event.state).mmu_gripped !== event.before.mmu_gripped;

// A gate's filament arriving or leaving is read from the gate map, which both views have. An eject is a gate with
// filament going empty with its spool's weight cleared too, as Happy Hare's eject leaves it, and no filament in use
// there; anything else that empties a gate (marked unavailable, found empty, run out) just switches. A preload is
// an empty gate no longer empty. Only the first such gate in an update is animated.
export function gateTransition(before, after) {
  const was=before?.gate_status, now=after?.gate_status;
  if (!Array.isArray(was) || !Array.isArray(now)) return null;
  // The bypass entry fills and empties as it is loaded: no spool is put in or taken out
  for (let gate=0; gate<(after.num_gates ?? now.length); gate++) {
    const a=was[gate], b=now[gate];
    if (a === undefined || b === undefined || a === b) continue;
    if (a === 0) return {gate,kind:'preloaded'};
    if (a > 0 && b === 0 && after.spool_percentages?.[gate] == null && (after.gate !== gate || after.filament_pos === 0))
      return {gate,kind:'ejected'};
  }
  return null;
}
// An eject takes whatever filament is drawn at the gate back into its spool, then fades the spool to the empty one
// the gate is left with. A preload is that in reverse. `spoolOnly` leaves the filament to the move that feeds it.
// A preload is brisk: the spool is simply there
export const EJECT_WITHDRAW_MS=2400, EJECT_FADE_MS=675, EJECT_TAIL_MS=EJECT_WITHDRAW_MS+EJECT_FADE_MS;
export const PRELOAD_FADE_MS=250, PRELOAD_FEED_MS=350;
export const gateTransitionMs=(transition,spoolOnly=false)=>transition.kind === 'ejected' ? EJECT_TAIL_MS
  : PRELOAD_FADE_MS+(spoolOnly ? 0 : PRELOAD_FEED_MS);
export function gateTransitionFrame({gate,kind}, before, after, fraction, spoolOnly=false) {
  const t=fraction*gateTransitionMs({kind},spoolOnly), ease=x=>x*x*(3-2*x);
  // The filament runs at a steady pace, as a move does. The scene draws both from `gate_eject`
  if (kind === 'ejected')
    return {...before,gate_eject:{gate,withdraw:clamp01(t/EJECT_WITHDRAW_MS),fade:ease(clamp01((t-EJECT_WITHDRAW_MS)/EJECT_FADE_MS))}};
  return {...after,gate_eject:{gate,withdraw:spoolOnly ? 0 : 1-clamp01((t-PRELOAD_FADE_MS)/PRELOAD_FEED_MS),fade:1-ease(clamp01(t/PRELOAD_FADE_MS))}};
}
// One gate's contents taken from another state: the rest of the gate map is left as it is
export function withGate(state, from, gate) {
  const entry=(now,then)=>Array.isArray(now) && Array.isArray(then) && now.length === then.length
    ? now.map((value,index)=>index === gate ? then[index] : value) : now;
  const s={...state};
  for (const key of ['gate_colors','gate_color_alpha','gate_status','spool_percentages']) s[key]=entry(state[key],from[key]);
  if (state.gate_map && from.gate_map) s.gate_map=Object.fromEntries(Object.entries(state.gate_map)
    .map(([key,value])=>[key,key === 'ttg_map' ? value : entry(value,from.gate_map[key])]));
  if (state.gate === gate && state.filament && from.filament) {
    s.filament={...state.filament,incoming_color:from.filament.incoming_color,incoming_alpha:from.filament.incoming_alpha};
    s.purge_transition=from.purge_transition;
  }
  return s;
}
// An eject may report its gate empty only once its move is over: the update that follows the move at once
const ejectedAfter=(moved,before,record)=>Boolean(moved) && record.time-moved.time < .5 &&
  gateTransition(before,record.state)?.kind === 'ejected' && gateTransition(before,record.state).gate === moved.gate;
const emptiedStep=(record,gate,before,state)=>({seq:record.seq,time:record.time,kind:'gate_emptied',label:`Gate ${gate} emptied`,
  gate_transition:{gate,kind:'ejected'},before,state,telemetry:record.telemetry});
const TOOLHEAD_MS=[150,3000];
// How many times faster than its usual pace a fast Bowden move (`bowdenSpeed`: 1, 2 or 4) and a purge (`purgeSpeed`:
// 1, 4 or 8) are played
export function duration(event, bowdenSpeed = 1, purgeSpeed = 1) {
  if (event.gate_transition) return gateTransitionMs(event.gate_transition);
  if (event.kind === 'gate_changed') return gateDuration(event);
  if (event.kind === 'cut' || event.kind === 'release') return 650;
  // A toolhead move takes its own time, within what can be followed by eye
  if (event.kind === 'toolhead') return clamp((event.duration || 0)*1000,TOOLHEAD_MS[0],TOOLHEAD_MS[1]);
  if (gripChanges(event)) return 650; // Long enough to see the gears grip or release
  if (event.kind !== 'movement') return 0;
  const travel=Math.abs(event.distance ?? Math.max(0,...Object.values(event.motors||{}).map(Math.abs)));
  // Use resolved feed speed, not console pacing or time spent waiting for sensors.
  let seconds = motionProfile(event)?.seconds
    ?? (event.speed > 0 && travel > 0 ? travel/event.speed : event.duration || travel/100);
  if (bowdenSpeed > 1 && event.fast_bowden && !event.homing && event.before && travel > 0) {
    // Only travel inside the Bowden runs faster; any end sections keep their pace.
    const a=event.before, b=event.state, entry=a.layout.extruder_entry ?? 700;
    const start=a.tips[a.gate], end=b.tips[a.gate];
    const overlap=Math.max(0,Math.min(entry,Math.max(start,end))-Math.max(0,Math.min(start,end)));
    seconds *= (travel-Math.min(travel,overlap)*(1-1/bowdenSpeed))/travel;
  }
  // Half-speed visual playback for moves that deposit filament at the nozzle, or that many times faster.
  // Recorded feed rates and the running simulator remain unchanged.
  if ((event.state?.extruded_mm || 0) > (event.before?.extruded_mm || 0)) seconds *= 2/Math.max(1,purgeSpeed);
  // Let the detached purge fall visibly even when the releasing retract is brief.
  const releasingPurge = (event.state?.purge_base_mm || 0) > (event.before?.purge_base_mm || 0);
  return Math.max(releasingPurge ? 0.65 : 0.12,seconds)*1000;
}

// The complete gate map entry for one spool, one "label: value" line each. Unset values are left out.
const gateStatusNames = {'-1': 'Unknown', 0: 'Empty', 1: 'Available', 2: 'Available from buffer'};
const gateValue = value => value !== undefined && value !== null && value !== '' && value !== -1;
export function spoolTooltip(state, index) {
  const map = state.gate_map || {}, at = name => map[name]?.[index];
  const lines = [isBypass(state,index) ? `Bypass · ${state.gate !== index ? 'Not selected' : state.filament_pos > 0 ? 'Loaded' : 'Selected'}`
    : `Gate ${index} · ${gateStatusNames[state.gate_status?.[index]] ?? 'Unknown'}`];
  const add = (label, value, unit = '') => { if (gateValue(value)) lines.push(`${label}: ${value}${unit}`); };
  add('Material', at('material')); add('Filament', at('filament_name')); add('Vendor', at('vendor'));
  const bypass = isBypass(state, index);
  if (!bypass || state.bypass_colored) add('Color', state.gate_colors?.[index] && `#${state.gate_colors[index]}${state.gate_color_alpha?.[index] || ''}`);
  add('Temperature', at('temperature'), ' °C');
  if (at('speed_override') !== 100) add('Speed override', at('speed_override'), '%');
  add('Spool ID', at('spool_id')); add('TD', at('td')); add('RFID', at('rfid'));
  const initial = at('initial_weight'), remaining = at('remaining_weight'), percent = state.spool_percentages?.[index];
  if (!bypass) lines.push(Number.isFinite(percent) && initial > 0 && remaining >= 0
    ? `Weight: ${remaining} of ${initial} g (${Math.round(percent)}%)` : 'Weight: unavailable');
  const tools = (map.ttg_map || []).flatMap((gate, tool) => gate === index ? [`T${tool}`] : []);
  if (tools.length) lines.push(`Tool: ${tools.join(', ')}`);
  add('Endless spool group', at('endless_spool_groups'));
  return lines.join('\n');
}

// The MMU gears ease between gripped and released over half a second. Returns the tween advanced to `now`.
const gripSpacingTime = 500;
export function tweenTo(tween, target, now, duration = gripSpacingTime) {
  if (!tween) return {from: target, to: target, start: now, value: target, done: true};
  if (tween.to !== target) tween = {...tween, from: tween.value, to: target, start: now};
  const t = Math.min(1, Math.max(0, (now - tween.start) / duration));
  return {...tween, value: tween.from + (tween.to - tween.from) * t * t * (3 - 2 * t), done: t >= 1};
}

// A rack scrolled by hand returns to the selected gate once the user has been idle this long.
export const rackIdleReturn = (manual, idleMs, limit = 2500) => manual !== 0 && idleMs >= limit;

// A short pause after a homing move that found its sensor, before the next step starts.
export const homingHold = event => event.kind === 'movement' && event.homing && event.homed === true ? 200 : 0;

// A selected movement describes its motor mode; idle live view describes now.
export function syncForDisplay(event, state, inspectingMovement = false) {
  const mode = event?.telemetry?.start?.motor_mode || event?.motor_mode;
  if (inspectingMovement && event?.kind === 'movement' && mode)
    return ['gear+extruder', 'extruder+gear', 'synced'].includes(mode);
  return Boolean(state.synced);
}

export function gearAngle(distance, pixelsPerMm, radius = 19) {
  return distance * pixelsPerMm / radius * 180 / Math.PI;
}


// Session-local command history preserves the unfinished input when returning to the end.
export class CommandHistory {
  constructor() { this.entries = []; this.index = 0; this.draft = ''; }
  add(command) {
    if (command && this.entries.at(-1) !== command) this.entries.push(command);
    if (this.entries.length > 200) this.entries.shift();
    this.index = this.entries.length;
    this.draft = '';
  }
  navigate(direction, input) {
    if (!this.entries.length) return input;
    if (this.index === this.entries.length) this.draft = input;
    this.index = Math.max(0, Math.min(this.entries.length, this.index + direction));
    return this.index === this.entries.length ? this.draft : this.entries[this.index];
  }
}

// "Positioning selector 4.2 → 46.2 mm (0.19s)", "Move selector servo 140 → 30°"
export function selectorSummary(event) {
  const {start={},outcome={}}=event.telemetry || {};
  const value=v=>Number.isInteger(v) ? String(v) : v.toFixed(1);
  const range=(from,to,unit)=>Number.isFinite(from) && Number.isFinite(to) ? ` ${value(from)} → ${value(to)}${unit}` : '';
  const text=(event.label || 'Selector movement')
    + (start.actuator === 'servo'
      ? range(start.position_angle_deg,outcome.position_angle_deg ?? start.target_angle_deg,'°')
      : range(start.position_mm,outcome.position_mm ?? start.target_position_mm,' mm'));
  return outcome.elapsed_s > 0 ? `${text} (${outcome.elapsed_s.toFixed(2)}s)` : text;
}

// The notice for a selector move: up from the move through the gate-selection slide that follows a
// stepper move, and until the console leaves that gate change. Following the stream at rest, a selector
// move that is not about to slide (a lone servo move) does not leave it behind.
export function selectorNotice(events, event, playing, following) {
  const index=events.indexOf(event);
  if (event.kind === 'selector_move')
    return playing || !following || events[index+1]?.kind === 'gate_changed' ? `Selector: ${selectorSummary(event)}` : null;
  const previous=events[index-1];
  return event.kind === 'gate_changed' && previous?.kind === 'selector_move' && previous.actuator === 'stepper'
    ? `Selector: ${selectorSummary(previous)} · Gate ${event.before?.gate} → ${event.state?.gate}` : null;
}

// A state update as the status subscription would list it: [object heading, [[field, value as JSON], ...]] for each
// object changed, in the order first met. The recording keeps the full path/value records.
export function changeRows(changes) {
  const rows=new Map();
  for (const {path, value, remove} of changes) {
    const heading=path.length>2 ? `${path[0]}['${path[1]}']` : path[0];
    if (!rows.has(heading)) rows.set(heading,[]);
    rows.get(heading).push([path.slice(path.length>2 ? 2 : 1).join('.'),remove ? '(removed)' : JSON.stringify(value)]);
  }
  return [...rows];
}

// Where a move took the toolhead, as the trace lists it
export function toolheadText(path) {
  const at=point=>point.map(value=>Number(value.toFixed(2))).join(', ');
  return `TOOLHEAD: (${at(path.from)}) → (${at(path.to)})` +
    (Number.isFinite(path.speed_mm_s) ? ` · speed=${path.speed_mm_s.toFixed(1)}` : '') +
    (Number.isFinite(path.acceleration_mm_s2) ? ` · accel=${Math.round(path.acceleration_mm_s2)}` : '');
}

// What a step is called in the header. A G0 or G1 is named by what it moved: the trace has the line itself.
// `step` is a replayed event, or the start record of a move still under way
export function stepHeading(step) {
  const label=step.label || step.telemetry?.start?.label || '', start=step.telemetry?.start || step;
  const command=/^G[01]\b/i.test(label) ? label.slice(0,2).toUpperCase() : null;
  if (step.kind === 'toolhead') return /^G[01]$/i.test(step.command || '') ? `${step.command.toUpperCase()} · TOOLHEAD` : label;
  if ((step.source || start.source) !== 'mmu_gcode' || !command) return label;
  const mode=start.motor_mode || 'extruder';
  const motors=mode === 'synced' ? 'GEAR+EXTRUDER' : mode.toUpperCase();
  return `${command} · ${motors}${step.toolhead ? '+TOOLHEAD' : ''}`;
}

export function traceText(event) {
  let type = {state:'state changed', gate_changed:'gate changed', gate_emptied:'gate emptied',move_completed:'move completed',selector_move:'selector',selector_completed:'selector'}[event.kind] || event.kind;
  if (event.kind === 'movement') {
    const source = event.source || event.telemetry?.start?.source;
    type = event.homing ? 'homing move' : source === 'mmu_gcode' ? 'G1' : 'move';
  }
  if (event.kind === 'toolhead') type = event.command;
  const prefix = `${event.seq} · ${event.time.toFixed(2)}s · ${type} · `;
  if (event.kind === 'config') return prefix + configurationObjects(event.changes).join(' · ');
  if (event.kind === 'selector_move') return prefix + selectorSummary(event);
  if (event.kind === 'toolhead') return prefix + toolheadText(event.toolhead);
  if (event.kind !== 'movement') return prefix + event.label;
  const start = event.telemetry?.start;
  let motor = start?.motor_mode || event.motor_mode;
  if (!motor) {
    const names = Object.keys(event.motors || {}).filter(n => event.motors[n] !== 0);
    const gear = names.some(n => /gear/i.test(n));
    const extruder = names.some(n => /extruder/i.test(n));
    motor = gear && extruder ? 'gear+extruder' : gear ? 'gear' : extruder ? 'extruder' : 'move';
  }
  const name = motor === 'synced' ? 'SYNCED GEAR+EXTRUDER' : motor.toUpperCase();
  const number = v => Number.isFinite(v) ? v.toFixed(1) : '?';
  const distance = event.distance ?? event.requested;
  let text;
  if (event.homing) {
    const result = event.homed === true ? 'Homed' : event.homed === false ? 'Did not home' : 'Homing result unknown';
    text = `${name}: ${result} after ${number(event.distance)}mm`;
    if (event.requested != null) text += ` | requested: dist=${number(event.requested)}`;
  } else text = `${name}: dist=${number(distance)}mm`;
  if (Number.isFinite(event.speed)) text += ` · speed=${number(event.speed)}`;
  if (Number.isFinite(event.acceleration)) text += ` · accel=${number(event.acceleration)}`;
  if (event.homing && event.endstop) text += ` · endstop=${event.endstop}`;
  if (event.error) text += ` · error: ${event.error}`;
  return prefix + text;
}

export function homingTarget(event) {
  if (event?.kind !== 'movement' || !event.homing) return null;
  const sensors = event.state?.sensors || {};
  const target = event.endstop;
  const short = name => name.split(':').at(-1).replace(/^mmu_/, '').replace(/_\d+$/, '');
  const candidates = Object.keys(sensors).filter(name => target &&
    (name === target || (!target.includes(':') && short(name) === short(target))) &&
    (!event.state.active_sensors || event.state.active_sensors.includes(name) || name === `${event.state.unit}:mmu_gear_touch`));
  if (candidates.length !== 1) return null;
  if (sensors[candidates[0]].position == null && short(candidates[0]) !== 'gear_touch') return null;
  return candidates[0];
}

// A move that jogs a gate's filament to bring its spool's tag to the NFC reader: {gate, reverse}, else null
export function nfcScan(event) {
  if (event?.kind !== 'movement' || !(/\bNFC\b/.test(event.label || '') || /nfc/i.test(event.endstop || ''))) return null;
  return {gate: event.state.gate, reverse: (event.requested ?? event.distance ?? 0) < 0};
}

// The spool turns through a whole scan: its NFC moves (when the tag also pulses), and the moves that follow at once
// to park the filament again. {gate, reverse, pulse} for a move of `events` that belongs to a scan, else null.
export function scanMove(events, event) {
  if (event?.kind !== 'movement') return null;
  const gate = event.state.gate, reverse = (event.requested ?? event.distance ?? 0) < 0;
  if (nfcScan(event)) return {gate, reverse, pulse: true};
  let later = event;
  for (let i = events.indexOf(event)-1; i >= 0; i--) {
    const earlier = events[i];
    if (earlier.kind !== 'movement') continue;
    if (earlier.state.gate !== gate || later.time-earlier.time-(earlier.duration || 0) >= 1) return null;
    if (nfcScan(earlier)) return {gate, reverse, pulse: false};
    later = earlier;
  }
  return null;
}

export function homingPulse(event) {
  const sensor=event.homed === true ? homingTarget(event) : null;
  return sensor ? {sensor, reverse:(event.requested ?? event.distance ?? 0) < 0} : null;
}

export function bladeStroke(event, fraction, kind) {
  if (event?.cutter === kind && event.kind === 'release') return 1-clamp01(fraction);
  if (event?.cutter === kind && event.kind === 'cut' && event.state?.[kind === 'mmu' ? 'mmu_cutter_pressed' : 'cutter_pressed']) return Math.min(1,Math.max(0,fraction)/.4);
  if (event?.kind !== 'cut' || event.cutter !== kind) return 0;
  const t = Math.max(0, Math.min(1, fraction));
  return t < .4 ? t / .4 : t <= .6 ? 1 : (1 - t) / .4;
}

export function configurationLabel(name) {
  if (name.startsWith('macros.macro:')) return name.slice(13).replace(':', '.');
  if (name.startsWith('parameters.')) return name.replace(/^parameters\.(\d+)\./, 'Unit $1 · ');
  if (name.startsWith('sensors.')) return name.slice(8) + ' enabled';
  return name;
}

// The Klipper objects a config step changed, each once: the variables are in the telemetry details
export function configurationObjects(changes) {
  return [...new Set((changes || []).map(({name}) => {
    const [root, next] = name.split('.');
    if (root === 'printer' && next) return next;
    if (root === 'macros' && next) return `gcode_macro ${next.replace(/^macro:/, '').split(':')[0]}`;
    return root;
  }))];
}

export function bowdenLengthLabel(state) {
  if (isBypass(state, state.gate)) return 'Bowden · Bypass';
  if (state.no_bowden_move) return 'Bowden · No fast bowden move';
  const length = state.configuration?.calibration?.[state.unit]?.bowden_lengths?.[state.gate];
  return state.gate >= 0 && Number.isFinite(length) && length > 0
    ? `Bowden · ${round1(length)}mm` : 'Bowden · Uncalibrated length';
}
// Only a status subscription reports how far a Bowden move has got
export const bowdenProgressLabel=state=>Number.isFinite(state.bowden_progress) && state.bowden_progress>=0
  ? `${Math.round(state.bowden_progress)}% travelled` : '';

export function toolheadReferences(state) {
  const {nozzle, extruder_gears: gears} = state.layout || {};
  if (!Number.isFinite(nozzle)) return [];
  const refs = [{label: 'Nozzle', position: nozzle}];
  if (Number.isFinite(gears)) refs.push({label: 'Extruder entry', position: gears});
  for (const cutter of state.cutters || []) {
    if (cutter.kind === 'toolhead') refs.push({label: 'Blade', position: cutter.position});
  }
  for (const [name, sensor] of Object.entries(state.sensors || {})) {
    if (state.active_sensors && !state.active_sensors.includes(name)) continue;
    const short = name.split(':').at(-1);
    if (!['extruder', 'toolhead'].includes(short)) continue;
    if (Number.isFinite(sensor.position)) refs.push({
      label: short === 'extruder' ? 'Extruder sensor' : 'Toolhead sensor', position: sensor.position,
      gap: short === 'extruder' && Number.isFinite(gears) ? gears - sensor.position : null});
  }
  return refs.filter(r => Number.isFinite(r.position)).map(r => ({...r, distance: nozzle - r.position}));
}

export function coolingTubeMeasurements(state) {
  const unit = state.units?.indexOf(state.unit) ?? 0;
  const params = state.configuration?.parameters?.[unit];
  const macro = params?.form_tip_macro?.trim().split(/\s+/)[0];
  const vars = state.configuration?.macros || {};
  if (!macro || !Number.isFinite(state.layout?.nozzle)) return null;
  const get = name => vars[`macro:${macro}_VARS:${name}`] ?? vars[`macro:${macro}:${name}`];
  const position = get('cooling_tube_position'), length = get('cooling_tube_length');
  if (!Number.isFinite(position) || !Number.isFinite(length) || position < 0 || length <= 0) return null;
  return {position, length, start: state.layout.nozzle-position, end: state.layout.nozzle-position-length};
}

export function dimensionParameter(state, label) {
  const parameters = {'Bowden': 'calibrated_bowden_length',
    'Extruder entry': 'toolhead_extruder_to_nozzle',
    'Extruder sensor': 'toolhead_entry_to_extruder',
    'Extruder to entry': 'toolhead_entry_to_extruder',
    'Toolhead sensor': 'toolhead_sensor_to_nozzle',
    'Encoder offset': 'gate_endstop_to_encoder',
    'Gate parking': 'gate_parking_distance',
    'Preload parking': 'gate_preload_parking_distance',
    'Residual': 'toolhead_residual_filament'};
  if (parameters[label]) return parameters[label];
  if (label === 'Blade position') return ['macro:_MMU_SERVO_CUTTER_VARS:blade_pos'].find(key => Object.hasOwn(state.configuration?.macros || {}, key)) || null;
  const variable = {'Blade':'blade_pos', 'Cooling tube':'cooling_tube_position',
    'Cooling tube length':'cooling_tube_length'}[label];
  if (!variable) return null;
  const unit = state.units?.indexOf(state.unit) ?? 0;
  const macro = state.configuration?.parameters?.[unit]?.form_tip_macro?.trim().split(/\s+/)[0];
  const vars = state.configuration?.macros || {};
  return [`macro:${macro}_VARS:${variable}`, `macro:${macro}:${variable}`]
    .find(key => Object.hasOwn(vars, key)) || null;
}

// Keep the encoder parking reference through bookkeeping state changes. Fade
// its schematic offset along the Bowden so the toolhead landmarks stay exact.
export function encoderFilamentDistance(events, event, state, tip, pathDistance, encoderDistance, fallback = null, parkOffset = () => 18) {
  let anchor = null, encoderHome=false;
  for (const item of events) {
    if (item.seq > event.seq) break;
    const value = item.state;
    if (value?.gate !== state.gate || value.unit !== state.unit) continue;
    if (item.encoder_rehome) { anchor=value; encoderHome=true; continue; }
    if (item.kind === 'movement') continue;
    const pos = value.filament_pos;
    const manual = item.telemetry?.source === '_MMU_TEST';
    if (manual || item.kind === 'session' || item.kind === 'gate_changed' || (!anchor && [0,1].includes(pos))) {
      anchor = [0,1,2].includes(pos) ? value : null;
      encoderHome=false;
    } else if (!anchor && pos === 2) anchor = value;
  }
  anchor ??= fallback;
  if (!anchor) return pathDistance(tip);
  const anchorTip = anchor.tips[state.gate];
  const encoder = state.layout.mmu_encoder ?? 20;
  const overshoot = Math.max(0, anchor.encoder_reference?.overshoot || 0);
  // Homed back at the encoder, or parked its parking distance before it, the encoder is where it is drawn: what is
  // short of it is on the way to the park, drawn on the scale that puts the park where its dimension ends
  const parking = state.encoder_reference?.parking;
  const parkedHome = !encoderHome && anchor.filament_pos === 0 && parking < 0 && Math.abs(anchorTip-(encoder+parking)) < 1e-6;
  const homeTip = parkedHome ? encoder : anchorTip;
  if (parkedHome) encoderHome=true;
  if (encoderHome && parking < 0 && tip < encoder) {
    const reach = parkOffset(parking), short = (encoder-tip)/-parking;
    return encoderDistance - (short <= 1 ? reach*short : reach+pathDistance(encoder+parking)-pathDistance(tip));
  }
  const origin = encoderDistance + (encoderHome ? pathDistance(homeTip)-pathDistance(encoder) : anchor.filament_pos === 0 ? -parkOffset(anchorTip-encoder)
    : pathDistance(encoder + overshoot) - pathDistance(encoder));
  const start = pathDistance(homeTip), end = pathDistance(state.layout.extruder_entry);
  const position = pathDistance(tip);
  const remaining = end > start ? Math.max(0, Math.min(1, (end-position)/(end-start))) : 0;
  return position + (origin-start)*remaining;
}

// The anchor a view with no events draws an encoder gate from: its filament unloaded and parked
export function parkedAnchor(state, parking = state.encoder_reference?.parking || 0) {
  const tips=[];
  tips[state.gate]=(state.layout?.mmu_encoder ?? 20)+parking;
  return {filament_pos:0,tips,encoder_reference:state.encoder_reference};
}

// The parking distances to dimension, each from its own endstop: where an unload parks the filament, and where a
// preload leaves it if that is another place
export function parkingDimensions(state) {
  const a=state.encoder_reference, b=state.preload_reference;
  const parameters=state.configuration?.parameters?.[state.units?.indexOf(state.unit) ?? 0] || {};
  const name=endstop=>String(endstop || '').split(':').at(-1).replace(/_\d+$/,'');
  const dimensions=[];
  if (a && Object.hasOwn(parameters,'gate_parking_distance'))
    dimensions.push({label:'Gate parking',endstop:name(a.endstop),distance:a.parking,preload:false});
  if (a && b && Object.hasOwn(parameters,'gate_preload_parking_distance') && (name(b.endstop)!==name(a.endstop) || b.parking!==a.parking))
    dimensions.push({label:'Preload parking',endstop:name(b.endstop),distance:b.parking,preload:true});
  return dimensions;
}

// How far before the encoder a park is drawn: a nominal step for a short parking distance, more for a longer one,
// and never beyond `room`, the space the scene has between the encoder and the gears
export function encoderParkOffset(distance, room, nominal = 18) {
  return Math.max(0,Math.min(room,nominal+Math.max(0,room-nominal)*gateSpacingScale(distance)));
}

// Two parks measured from the encoder are drawn apart even where their distances would put them together: the
// shorter one is brought that much nearer the encoder. Offsets are how far before the encoder each is drawn
export function separatedPark(offset, distance, other, otherOffset, gap = 5) {
  if (!Number.isFinite(other) || other === distance || Math.abs(offset-otherOffset) >= gap) return offset;
  return Math.abs(distance) < Math.abs(other) ? Math.max(0,otherOffset-gap) : offset;
}

// Where a parking dimension ends, given the endstop's height and where the scene's scale puts the park. The gate is
// drawn schematically and can put a park on its endstop or on the wrong side of it: the dimension is then given a
// nominal length on the side its sign says, towards the Bowden (up) for a park past the endstop
export function parkingSpanEnd(endstopY, scaledY, distance, nominal = 8) {
  const way=Math.sign(distance), past=endstopY-scaledY;
  if (!way) return endstopY;
  return Math.sign(past) === way && Math.abs(past) >= 2 ? scaledY : endstopY-way*nominal;
}

// A playing replay redraws the scene under the pointer, so nothing in it can be clicked: no link is offered then
// They select a runtime parameter, which a printer has as the simulator does
export const sceneLinksActive=({offline,connected,running})=>!offline && Boolean(connected) && !running;

// Where along the path a parking dimension ends: where the scene's scale puts the park, or where the tip parked at that
// distance is drawn if sensor readings hold it somewhere else
export const parkedSpan=(position,tip,scaled,drawn)=>Number.isFinite(drawn) && Math.abs(tip-position) < 1e-6 ? drawn : scaled;
// Where a dimension's two-line label goes when its own place is too near the label before it: clear of that one, on
// the side its dimension is on
export const clearLabelY=(labelY,previous,room=26,step=28)=>Math.abs(labelY-previous) < room ? previous+(labelY < previous ? -step : step) : labelY;
// Whether a dimension ends at the gate's tip: the filament is parked at that dimension's place. An empty gate has no
// filament, and its tip is drawn withdrawn to the spool, as is any gate's while the rack slides to it
export const dimensionFollowsTip=({parked,preload,empty=false,absent=false,feeding=false,withdrawn=false})=>!feeding && !withdrawn && !empty && !absent && parked === (preload ? 'preload' : 'gate');
// Whether the gate's own sensors show there is no filament where its status says it is parked: an entry or exit
// sensor reading clear, other than the endstop the dimension is measured from, which a park before it leaves clear
export function filamentAbsent(sensors, endstop, gate) {
  return sensors.some(sensor=>{
    const name=String(sensor.name).split(':').at(-1);
    return /^mmu_(?:entry|exit)(?:_\d+)?$/.test(name) && ![endstop,`${endstop}_${gate}`].includes(name) && (!/_\d+$/.test(name) || name.endsWith(`_${gate}`))
      && sensor.enabled !== false && !sensor.assumed && sensor.state === false;
  });
}

// How far from a gate sensor a park is drawn, past it for a positive parking distance and before it for a negative one
export const sensorParkReach=parking=>Math.sign(parking)*(8+24*gateSpacingScale(parking));
// The same for a preload that homes on that sensor too but parks at its own distance: on the unload's side it is
// kept apart from the unload's park, nearer the sensor if it is the shorter. `unload` is how far that park is drawn
export function preloadReach(preloadParking, parking, unload = Math.abs(sensorParkReach(parking)), gap = 5) {
  const way=Math.sign(preloadParking);
  let reach=Math.abs(sensorParkReach(preloadParking));
  if (way === Math.sign(parking)) reach=Math.abs(preloadParking) < Math.abs(parking) ? Math.max(0,Math.min(reach,unload-gap)) : Math.max(reach,unload+gap);
  return way*reach;
}

// The least room two parks on one side of a sensor share, however short they are
export const SHARED_PARK_ROOM=24;
// How far from the sensor they both home on an unload and a preload park on the same side of it, where `room` is
// as far as a park is drawn: the longer is at that place and the shorter in proportion, the two kept `gap` apart.
// `preload` is null without a preload parking on that side at its own distance
export function sharedParkReach(parking, preloadParking, room, gap = 5) {
  const both=Number.isFinite(preloadParking) && preloadParking !== parking && parking !== 0 && Math.sign(preloadParking) === Math.sign(parking);
  const longest=Math.max(Math.abs(parking),both ? Math.abs(preloadParking) : 0);
  let unload=room*Math.abs(parking)/longest, preload=both ? room*Math.abs(preloadParking)/longest : null;
  if (both && Math.abs(unload-preload) < gap) {
    if (unload < preload) unload=Math.max(0,preload-gap); else preload=Math.max(0,unload-gap);
  }
  return {unload,preload};
}

// Keep schematic parking and switch homing on the same continuous path.
export function switchFilamentDistance(tip, home, parking, entry, sensorDistance, pathDistance, encoder = null, parkedDistance = null, preload = null, gateEntry = null, preloadParking = null, preloadDistance = null) {
  const knots = [[home,sensorDistance],[entry,pathDistance(entry)]];
  if (encoder && encoder.position !== home && encoder.position < entry) knots.push([encoder.position,encoder.distance]);
  if (parking && home+parking < entry) {
    const parked=home+parking;
    const both=Boolean(preloadParking) && preloadParking !== parking && home+preloadParking < entry;
    // Left to place both on one side of the sensor, the longer is where it would be alone and the shorter in proportion
    const longer=Math.abs(preloadParking) > Math.abs(parking) ? preloadParking : parking;
    const shared=both && parkedDistance === null && preloadDistance === null ? sharedParkReach(parking,preloadParking,Math.max(SHARED_PARK_ROOM,Math.abs(sensorParkReach(longer)))) : null;
    let distance=parkedDistance ?? sensorDistance+Math.sign(parking)*(shared?.unload ?? 8+24*gateSpacingScale(parking));
    for (const [position, landmark] of knots) {
      if (parked < position) distance=Math.min(distance,landmark-8);
      else if (parked > position) distance=Math.max(distance,landmark+8);
      else distance=landmark;
    }
    knots.push([parked,distance]);
    // A preload that homes here too but parks at its own distance has its own place, apart from the unload's
    if (both) {
      knots.push([home+preloadParking,preloadDistance ?? sensorDistance+(shared?.preload !== null && shared ? Math.sign(preloadParking)*shared.preload
        : preloadReach(preloadParking,parking,Math.abs(distance-sensorDistance)))]);
    }
  }
  // A preload on another sensor: known only to lie before every other place
  if (preload && knots.every(([position,landmark])=>preload.position < position && preload.distance < landmark)) {
    knots.push([preload.position,preload.distance]);
    // The sensor it parked beyond is behind it, where that sensor is drawn: homing back off it ends there
    if (preload.sensor && preload.sensor.position < preload.position)
      knots.push([preload.sensor.position,Math.min(preload.sensor.distance,preload.distance-8)]);
  }
  // The gate's entry sensor, where it lies behind everything else: an eject homes back to it and ends there
  if (gateEntry && knots.every(([position,landmark])=>gateEntry.position < position && gateEntry.distance < landmark)) knots.push([gateEntry.position,gateEntry.distance]);
  // A parked tip can coincide with the encoder.
  for (let i=knots.length-1;i>0;i--) if (knots.slice(0,i).some(k=>k[0]===knots[i][0])) knots.splice(i,1);
  knots.sort((a,b)=>a[0]-b[0]);
  if (tip >= entry) return pathDistance(tip);
  let index=knots.findIndex(([position])=>position>=tip);
  if (index <= 0) index=1;
  const [a,b]=[knots[index-1],knots[index]];
  return a[1]+(b[1]-a[1])*(pathDistance(tip)-pathDistance(a[0]))/(pathDistance(b[0])-pathDistance(a[0]));
}

// A unit that makes no bowden move homes its gates on the extruder sensor and parks back from it, in the gate's own
// branch: the park is drawn there, the sensor where it is, and the feed between them runs evenly along the path. A
// preload parked at another distance has its own place in the branch
export function directFeedDistance(tip, home, parking, entry, homeDistance, parkDistance, pathDistance, preloadParking = null, preloadDistance = null) {
  if (tip >= entry) return pathDistance(tip);
  const knots=[[home+parking,parkDistance],[home,homeDistance],[entry,pathDistance(entry)]];
  if (Number.isFinite(preloadParking) && preloadParking !== parking && preloadParking < 0 && Number.isFinite(preloadDistance))
    knots.push([home+preloadParking,preloadDistance]);
  knots.sort((a,b)=>a[0]-b[0]);
  if (tip <= knots[0][0]) return Math.max(0,knots[0][1]-(knots[0][0]-tip));
  const index=knots.findIndex(([position])=>position >= tip), [a,b]=[knots[index-1],knots[index]];
  return a[1]+(b[1]-a[1])*(tip-a[0])/(b[0]-a[0]);
}

// Resolve the recorded endstop, never an arbitrary nearby exit sensor.
export function encoderReference(state, sensors) {
  const unit = state.units?.indexOf(state.unit) ?? 0;
  const params = state.configuration?.parameters?.[unit] || {};
  const endstop = state.encoder_reference?.endstop ?? params.gate_homing_endstop;
  const offset = state.encoder_reference?.offset ?? params.gate_endstop_to_encoder ?? 0;
  const short = name => name.split(':').at(-1).replace(/^mmu_/, '');
  const target = short(endstop || '');
  if (!['exit', 'shared_exit', `exit_${state.gate}`].includes(target)) return null;
  const sensor = sensors.find(([name, value]) => Number.isFinite(value.position) &&
    (short(name) === target || (target === 'exit' && short(name) === `exit_${state.gate}`)));
  return sensor && Number.isFinite(offset) ? {name:sensor[0], offset} : null;
}

function gateSpacingScale(distance) {
  return Number.isFinite(distance) ? clamp01((Math.abs(distance)-25)/75) : 0;
}

// A merged selector's exit sensors are at A, and at B where a park measured back from them is long enough to need
// the room: an unload's or a preload's
const LONG_PARK=-25, APART=10;
const onGateExit=reference=>String(reference?.endstop || '').split(':').at(-1).replace(/_\d+$/,'') === 'mmu_exit';
export const exitReference=state=>[state.encoder_reference,state.preload_reference]
  .some(reference=>onGateExit(reference) && reference.parking <= LONG_PARK) ? 'B' : 'A';
// Which reference each device on a merged selector's path takes (`bowdenDescent`'s `refs`), for those it has. The
// shared exit and the encoder take C then D in the order the filament meets them where they are known to be `APART`
// or more; closer, or how far not known, they are the `near` pair; one alone is at C. A shared scanner is at T.
export function mergedDevicePositions(state, sensors) {
  const has=names=>sensors.some(([name,d]) => Number.isFinite(d.position) && names.includes(sensorName(name)));
  const places={};
  if (has(['mmu_exit',`mmu_exit_${state.gate}`])) places.exit=exitReference(state);
  const shared=has(['mmu_shared_exit']), encoder=Boolean(state.devices?.[`${state.unit}:encoder`]);
  if (shared && encoder) {
    const reference=state.encoder_reference, known=String(reference?.endstop || '').split(':').at(-1) === 'mmu_shared_exit' && Number.isFinite(reference.offset);
    const encoderFirst=known && reference.offset < 0;
    const [first,second]=known && Math.abs(reference.offset) >= APART ? ['C','D'] : ['near0','near1'];
    places.sharedExit=encoderFirst ? second : first;
    places.encoder=encoderFirst ? first : second;
  } else if (shared) places.sharedExit='C';
  else if (encoder) places.encoder='C';
  if (td1Scanner(state,state.gate >= 0 ? state.gate : 0)?.shared) places.td1='T';
  return places;
}

// A linear selector: expand the ordered stack for long offsets, keeping every device below the curve. A scanner is
// not in it: it is at the top of the Bowden's straight run.
export function gateDevicePositions(state, sensors) {
  const hasExit = sensors.some(([name,d]) => Number.isFinite(d.position) &&
    ['mmu_exit',`mmu_exit_${state.gate}`].includes(sensorName(name)));
  const hasShared = sensors.some(([name,d]) => Number.isFinite(d.position) && sensorName(name) === 'mmu_shared_exit');
  const devices = [...(hasExit ? ['exit'] : []), ...(hasShared ? ['sharedExit'] : [])];
  if (state.devices?.[`${state.unit}:encoder`]) {
    const reference = encoderReference(state,sensors);
    const target = reference?.name.split(':').at(-1) === 'mmu_shared_exit' ? 'sharedExit' : 'exit';
    const index = reference ? devices.indexOf(target)+(reference.offset < 0 ? 0 : 1) : 0;
    devices.splice(index,0,'encoder');
  }
  // Allocate the unused straight section, rather than a fixed expansion per gap.
  const available=100-Math.max(0,devices.length-1)*32;
  const extra=devices.map(()=>0);
  const reference=encoderReference(state,sensors);
  const params=state.configuration?.parameters?.[state.units?.indexOf(state.unit) ?? 0] || {};
  const endstop=state.encoder_reference?.endstop ?? params.gate_homing_endstop ?? '';
  const target=endstop.includes('shared_exit') ? 'sharedExit' : endstop.includes('exit') ? 'exit' : 'encoder';
  const homeIndex=devices.indexOf(target);
  // The home rises to make room for the longest park measured from it, a preload's included
  const name=value=>String(value || '').split(':').at(-1).replace(/_\d+$/,''), preload=state.preload_reference;
  const parks=[state.encoder_reference?.parking ?? params.gate_parking_distance, ...(preload && name(preload.endstop) === name(endstop) ? [preload.parking] : [])];
  if (homeIndex >= 0) extra[homeIndex]+=available*Math.max(...parks.map(gateSpacingScale));
  if (reference && devices.includes('encoder')) {
    const refDevice=reference.name.includes('shared_exit') ? 'sharedExit' : 'exit';
    extra[Math.max(devices.indexOf(refDevice),devices.indexOf('encoder'))]+=available*gateSpacingScale(reference.offset);
  }
  const total=extra.reduce((sum,value)=>sum+value,0);
  const scale=total ? Math.min(1,available/total) : 1;
  let y=260;
  return Object.fromEntries(devices.map((device,index)=>{
    y-=(index ? 32 : 0)+extra[index]*scale;
    return [device,y];
  }));
}

// A status subscription has no events to look back through: `live` is its current state, which holds the reading
export function lastEncoderReading(events, current, unit, live=null) {
  if (live) { const value=live.devices?.[`${unit}:encoder`]?.encoder_pos; return Number.isFinite(value) ? value : null; }
  const index = events.findIndex(event => event === current || (current?.seq != null && event.seq === current.seq));
  for (let i = index; i >= 0; --i) {
    const event = events[i];
    const state = event.settled_state || event.state;
    const value = state?.devices?.[`${unit}:encoder`]?.encoder_pos;
    if (state?.unit === unit && Number.isFinite(value)) return value;
  }
  return null;
}

// Blend through the last retained melt, finishing when its volume has cleared.
export function purgeColor(state, deposited) {
  const plan = state.purge_transition;
  if (!plan) return state.nozzle_color || state.filament?.retained_color || DEFAULT_COLOR;
  let fraction = plan.mix_mm > 0
    ? Math.max(0, Math.min(1, (deposited-plan.start_mm-plan.retained_mm+plan.mix_mm)/plan.mix_mm))
    : Number(deposited >= plan.start_mm+plan.retained_mm);
  fraction = fraction*fraction*(3-2*fraction);
  return [0,2,4].map(i=>Math.round(parseInt(plan.old_color.slice(i,i+2),16)*(1-fraction)
    +parseInt(plan.new_color.slice(i,i+2),16)*fraction).toString(16).padStart(2,'0')).join('');
}

// How far a cone tip is carried forward as it comes through the melt, 0 to 1. The cone is drawn about the tip, and
// the nozzle is shaped to hold all of it: brought on by half its length, it sits wholly inside once the tip is there
export function coneSeat(tip, nozzle, residual = 0) {
  const span=Math.max(residual,1);
  return clamp01((tip-(nozzle-span))/span);
}

// The encoder wheel turns only for the part of a move with filament over it.
export function encoderTurnFraction(from, to, now, encoder, fallback) {
  const past=tip=>Math.max(0,tip-encoder), whole=past(to)-past(from);
  return Number.isFinite(whole) && Math.abs(whole) > 1e-9 ? Math.max(0,Math.min(1,(past(now)-past(from))/whole)) : fallback;
}

// Pressed into the melt, a cut fragment's formed tip is gone and it fills the bore.
export function fragmentTipShape(segment, melt) {
  return segment.tip_shape === 'cone' && segment.end < melt-.001 ? 'cone' : 'square';
}

// The melt left at the nozzle keeps its colour until the incoming filament has pushed all of it out.
export function meltColor(state) {
  const plan=state.purge_transition;
  return plan && (state.extruded_mm || 0) < plan.start_mm+plan.retained_mm-1e-6 ? plan.old_color
    : state.nozzle_color || state.filament?.retained_color || DEFAULT_COLOR;
}

// The park retraction Happy Hare recorded for the extruder, or nothing when there is none
export function retractionLabel(state) {
  const retracted=Number(state.filament?.retracted_length);
  return retracted > 0 ? `(Retraction · ${Math.round(retracted*10)/10}mm)` : '';
}

// Deposited strand color depends only on extrusion, never the timed nozzle fill.
// Purged past the nozzle's melt, the new colour takes this much more to clear the outlet
export const OUTLET_FLUSH_MM=2;
export function purgeOutletColor(state, deposited) {
  const plan=state.purge_transition;
  if (!plan) return purgeColor(state,deposited);
  const arrival=plan.nozzle_arrival_mm ?? plan.start_mm+plan.retained_mm;
  return purgeColor({...state,purge_transition:{...plan,start_mm:arrival,retained_mm:OUTLET_FLUSH_MM,mix_mm:OUTLET_FLUSH_MM}},deposited);
}

// Equal volume of round 1.75mm feedstock and a round nozzle-sized strand.
export function purgeStrandLength(feedLength, nozzleDiameter = .4) {
  return Math.max(0, feedLength) * (1.75 / nozzleDiameter) ** 2;
}

// Strand drawn per unit of pile: the pile builds at half the strand's rate, so it falls away half as often
const PILE_STRAND = 2;

export function purgeCoils(state, nozzleDiameter = .4) {
  const ratio = purgeStrandLength(1, nozzleDiameter);
  const total = purgeStrandLength((state.extruded_mm || 0)-(state.purge_base_mm || 0), nozzleDiameter);
  const amount = total % (36*PILE_STRAND) / PILE_STRAND;
  const base = (state.purge_base_mm || 0) + (total-amount*PILE_STRAND)/ratio;
  // The drawing uses 7px for 1.75mm filament; leave a small gap between strands.
  const pitch = (7 * nozzleDiameter / 1.75) * 1.15;
  const capacity = 32 / pitch;
  const layers = Math.max(0, (Math.min(30,amount)-1.2)/28.8*capacity);
  const coils = [];
  for (let layer=0; layer<Math.ceil(layers); layer++) {
    const height=layer*pitch, y=498-height, radius=23-height*1.75/3.2;
    const bend=pitch/3.2;
    coils.push({path:`M${EXTRUDER_X},${y} C${EXTRUDER_X+radius},${y-5*bend} ${EXTRUDER_X+radius},${y+5*bend} ${EXTRUDER_X},${y+2*bend} S${EXTRUDER_X-radius*1.6},${y-3*bend} ${EXTRUDER_X},${y-3*bend}`,
      fraction: Math.min(1,layers-layer), color:purgeOutletColor(state,base+(1.2+layer*28.8/capacity)*PILE_STRAND/ratio)});
  }
  return {amount, layers, pitch, coils, drop:state.purge_drop ?? Math.max(0,(amount-30)/6)};
}

// Sensor readings constrain the illustration; modeled displacement supplies overtravel.
export function bufferPiston(device, tension=false, compression=false) {
  const maximum=Math.max(0,device.maximum || 0), range=Math.min(maximum,Math.max(0,device.range ?? maximum));
  const center=maximum/2, low=center-range/2, high=center+range/2;
  let position=device.travel ?? device.rest ?? center;
  if (device.occupied === false) position=device.rest ?? center;
  if (device.proportional) {
    const reading=Math.max(-1,Math.min(1,device.value || 0));
    position=center+reading*range/2;
    if (device.displacement < low) position=device.displacement;
    if (device.displacement > high) position=device.displacement;
  } else {
    if (tension) position=Math.min(position,low);
    if (compression) position=Math.max(position,high);
  }
  const bounded=Math.max(0,Math.min(maximum,position));
  const total=device.occupied === false ? bounded : device.displacement ?? position;
  return {fraction:maximum ? bounded/maximum : .5,position:bounded,low,high,maximum,
    excess:total-Math.max(0,Math.min(maximum,total))};
}

// Five rounded turns with straight ends; fixed height, variable pitch.
export function bufferSpringPath(wall, edge, centerY = 52.5) {
  const direction = Math.sign(edge - wall);
  const lead = Math.min(4, Math.abs(edge - wall) / 4);
  const start = wall + direction * lead, finish = edge - direction * lead;
  const turns = 5, pitch = (finish - start) / turns, amplitude = 3.7 * 4 / 3;
  let path = `M${wall} ${centerY} H${start}`;
  for (let turn = 0; turn < turns; turn++) {
    const x = start + turn * pitch;
    path += ` C${x+.8*pitch} ${centerY-amplitude} ${x-.3*pitch} ${centerY-amplitude} ${x+.5*pitch} ${centerY}`;
    path += ` C${x+1.3*pitch} ${centerY+amplitude} ${x+.2*pitch} ${centerY+amplitude} ${x+pitch} ${centerY}`;
  }
  return path + ` H${edge}`;
}

export function excessFilamentLabel(excess) {
  return `${excess > 0 ? 'compression' : 'tension'} · ${excess > 0 ? '+' : ''}${excess.toFixed(1)}mm`;
}

export function timelineMarkers(events) {
  const markers=events.flatMap((event,index)=>event.kind==='toolchange' ? [{event,index}] : []);
  return markers.map(({event,index},i)=>{
    const record=event.telemetry || {}, command=String(record.command || event.label || '').toUpperCase();
    const requested=String(record.label || event.label || '').match(/\bTOOL\s*=\s*["']?(\d+)/i);
    let tool=requested ? Number(requested[1]) : record.tool ?? event.state?.tool;
    if (command.startsWith('MMU_CHANGE_TOOL') && !requested)
      tool=events[(markers[i+1]?.index ?? events.length)-1]?.state?.tool ?? tool;
    const label=command.startsWith('MMU_UNLOAD') ? 'U' : Number.isInteger(tool) && tool>=0 ? `T${tool}` : 'T?';
    return {index,label:markers.length<30 ? label : ''};
  });
}

export function toolchangeIndex(events, index, direction) {
  for (let i=index+direction; i>=0 && i<events.length; i+=direction)
    if (events[i].kind === 'toolchange') return i;
  return -1;
}

export function annotatedStep(events, event, navigating) {
  if (navigating) return event;
  const animated = item => ['movement', 'gate_changed', 'gate_emptied', 'toolchange', 'selector_move'].includes(item.kind);
  return animated(event) ? event : events.findLast(item => item.seq <= event.seq && animated(item)) || event;
}

export function isInternalUpdate(record) {
  return Boolean(record.internal || (record.kind === 'state'
    && record.label === 'State changed' && !record.telemetry));
}

// Resolve a move before exposing its start, so live playback cannot pass an unfinished pair.
// The result supplies travel once; callbacks retain their original sequence and activity state.
export function orderedSteps(records) {
  const outcomes=new Map(records.filter(e=>e.kind === 'movement' && e.telemetry?.outcome)
    .map(e=>[e.telemetry.start.sequence,e]));
  // Selector moves are anchored the same way. Pairs inside a filament move stay internal bookkeeping.
  const selectors=records.filter(e=>e.kind === 'selector_move' && e.telemetry?.start);
  const selectorSteps=new Map(selectors.filter(e=>!e.internal).map(e=>[e.telemetry.start.sequence,e]));
  const selectorSeen=new Set(selectors.map(e=>e.telemetry.start.sequence));
  const anchored=new Set();
  const steps=[];
  let motion=null, held=null, moved=null;   // `held`: the move's end state with a gate's contents as they were, until its emptying is met
  for (const record of records) {
    if (!motion && record.kind === 'selector' && record.telemetry?.event === 'selector_movement_start') {
      const step=selectorSteps.get(record.seq);
      if (step) { anchored.add(record.seq); steps.push({...step,seq:record.seq,time:record.time}); }
      else if (!selectorSeen.has(record.seq)) break; // Unfinished: hold it back until its outcome arrives
      else steps.push(record);
    } else if (record.kind === 'selector_move' && anchored.has(record.telemetry.start.sequence)) {
      steps.push({seq:record.seq,time:record.time,kind:'selector_completed',internal:true,during_move:true,
        label:'Selector move completed',state:record.state,telemetry:record.telemetry.outcome});
    } else if (record.kind === 'pending_move') {
      motion=outcomes.get(record.seq);
      if (!motion) break;
      // A gate emptied during the move keeps its filament to the end of it: the emptying plays as its own step.
      // One preloaded during it has its filament from the start, so the move shows it come in as the spool appears.
      const change=gateTransition(motion.before,motion.state);
      held=change?.kind === 'ejected' ? {gate:change.gate,state:withGate(motion.state,motion.before,change.gate)} : null;
      steps.push({...motion,seq:record.seq,time:record.time,
        ...(change?.kind === 'preloaded' ? {before:withGate(motion.before,motion.state,change.gate),gate_preloading:change.gate} : {}),
        state:{...(held?.state || motion.state),espoolers:motion.before.espoolers}});
    } else if (motion && record.seq === motion.seq) {
      const completed={seq:record.seq,time:record.time,kind:'move_completed',internal:true,during_move:true,
        label:motion.homing ? (motion.homed ? 'Homing completed' : 'Homing did not trigger') : 'Move completed',
        state:motion.state,telemetry:motion.telemetry.outcome};
      steps.push(held ? emptiedStep(completed,held.gate,{...held.state,espoolers:steps.at(-1).state.espoolers},motion.state) : completed);
      moved={gate:motion.state.gate,time:record.time};
      motion=held=null;
    } else if (motion && held && record.kind === 'state' && record.state.gate_status?.[held.gate] === 0) {
      steps.push(emptiedStep(record,held.gate,{...held.state,espoolers:steps.at(-1).state.espoolers},
        {...motion.state,espoolers:record.state.espoolers}));
      held=null;
    } else if (motion) {
      steps.push({...record,internal:record.kind === 'espooler' ? false : record.internal,
        state:{...(held?.state || motion.state),espoolers:record.state.espoolers},before:undefined});
    } else if (record.kind === 'state' && ejectedAfter(moved,steps.at(-1)?.state,record)) {
      steps.push(emptiedStep(record,moved.gate,steps.at(-1).state,record.state));
    } else steps.push(record);   // With no move behind it the gate map was edited: it just switches
  }
  return steps;
}

// Fold idle bookkeeping into the preceding step; in-move updates belong to its outcome.
export function visibleSteps(records) {
  const steps = [];
  for (const record of orderedSteps(records)) {
    const internal = isInternalUpdate(record);
    if (internal) {
      const previous=steps.at(-1);
      // Gate deltas belong to the following selection animation, not the prior step.
      if (previous && !record.during_move && record.state.gate === previous.state.gate) {
        previous.settled_state = record.state;
        previous.settled_time = record.time;
      }
    } else {
      steps.push({...record});
    }
  }
  return steps;
}


// Time when the true incoming end reaches zero, including acceleration.
export function nozzleArrivalTime(event, movementMs) {
  const gate=event.state.gate, start=event.before?.tips[gate], nozzle=event.state.layout?.nozzle;
  if (event.kind !== 'movement' || !(start < nozzle) || !(event.state.tips[gate] >= nozzle-.001)) return null;
  const travel=event.raw_before && event.raw_state && !event.homing_anchor
    ? event.filament_travel_mm ?? event.raw_state.tips[gate]-event.raw_before.tips[gate]
    : event.state.tips[gate]-start;
  const arrival=Math.min(1,(nozzle-start)/travel);
  let low=0,high=1;
  for(let i=0;i<24;i++) {
    const mid=(low+high)/2;
    if(motionFraction(event,mid)<arrival) low=mid; else high=mid;
  }
  return high*movementMs;
}

// Fill the schematic nozzle after arrival without adding filament travel.
export function playbackFrame(event, elapsed, movementMs, selectionGrip = event.before?.mmu_gripped) {
  let fraction, fullOpacity=1;
  if (event.kind === 'gate_changed') {
    const {retract,fade,slide,advance}=gatePhases(event);
    const t=elapsed, slideStart=retract+fade, slideEnd=slideStart+slide;
    if (t<retract) fraction=.25*t/retract;
    else if (t<slideStart) { fraction=.25; fullOpacity=1-(t-retract)/fade; }
    else if (t<slideEnd) { fraction=.25+.5*(t-slideStart)/slide; fullOpacity=0; }
    else if (t<slideEnd+fade) { fraction=.75; fullOpacity=(t-slideEnd)/fade; }
    else fraction=advance ? .75+.25*(t-slideEnd-fade)/advance : 1;
    fraction=clamp01(fraction);
  } else fraction=motionFraction(event,movementMs ? Math.min(1,elapsed/movementMs) : 1);
  let state=interpolate(event,fraction);
  if (event.gate_preloading !== undefined && elapsed < movementMs)
    state={...state,gate_eject:gateTransitionFrame({gate:event.gate_preloading,kind:'preloaded'},null,null,
      Math.min(1,Math.max(0,elapsed)/PRELOAD_FADE_MS),true).gate_eject};   // The spool appears as the filament comes in
  if (event.kind === 'gate_changed' && elapsed < movementMs) {
    // Keep the gears released through retreat, both fades, the slide, and advance.
    const {retract,fade,slide}=gatePhases(event);
    // How far through the time to the rack's arrival: retreat, fade and slide
    state={...state,gate_full_opacity:fullOpacity,gate_progress:clamp01(elapsed/(retract+fade+slide)),
      mmu_gripped:elapsed > 0 && elapsed < movementMs ? false : selectionGrip};
    if (event.before?.unit !== event.state.unit) {
      // Virtual feeds retract into their spools first, and rise again only once the new unit is in place and the Bowden has faded in.
      const {advance}=gatePhases(event), slideEnd=retract+fade+slide;
      state.gate_feed=clamp01(elapsed<retract ? 1-elapsed/retract : elapsed<slideEnd+fade ? 0 : (elapsed-slideEnd-fade)/advance);
    }
  }
  const gate=event.state.gate;
  const arrivalTime=nozzleArrivalTime(event,movementMs);
  if (arrivalTime !== null) {
    const flood=clamp01((elapsed-arrivalTime)/500);
    // The fill comes down over what the outlet holds by then, which a purge under way may already have flushed
    state={...state,nozzle_fill_fraction:flood,
      nozzle_fill_from:event.before.filament?.residual_mm > 0
        ? state.nozzle_outlet_color || event.before.nozzle_outlet_color || event.before.filament.retained_color : null};
    if (event.before?.tip_shapes?.[gate] === 'cone') state.cone_edge_opacity=1-flood;
  }
  if (event.kind === 'movement' && event.before) {
    const visualEndpoint=s=>visualTip(s,gate);
    // Blend display corrections over the same accelerated travel as the move.
    // Recorded/model positions remain untouched for subsequent accounting.
    const before=event.before, after=event.settled_state || event.state;
    const from=visualEndpoint(before)-before.tips[gate];
    const to=visualEndpoint(after)-after.tips[gate];
    const tips=[...state.tips];
    tips[gate]+=from+(to-from)*fraction;
    state={...state,visual_tips:tips};
  }
  return {state,fraction};
}

// Keep the housing and gear-to-nozzle span fixed; the entry sensor has its own gap.
export function toolheadDrawingRange(state) {
  const entry=state.layout.extruder_gears ?? state.layout.extruder_entry ?? 700;
  const sensor=Object.entries(state.sensors || {}).find(([name,sensor])=>
    (!state.active_sensors || state.active_sensors.includes(name)) &&
    sensorName(name) === 'extruder' && Number.isFinite(sensor.position) && sensor.position < entry);
  // The drawing divides by the length from the gears to the nozzle, so never let it collapse to nothing.
  return {entry,end:Math.max(entry+1,state.layout.nozzle ?? (state.layout.toolhead ?? 760)+30),
    height:243,sensorEntry:sensor?.[1].position ?? entry,sensorGap:sensor ? 35 : 0};
}

// Reserve a 10-unit visible gap between the 19-unit gear and 5-unit sensor.
export function toolheadProgress(state, position, range=toolheadDrawingRange(state)) {
  const fraction=(position-range.entry)/(range.end-range.entry);
  const sensor=Object.entries(state.sensors || {}).find(([name,sensor])=>
    (!state.active_sensors || state.active_sensors.includes(name)) &&
    sensorName(name) === 'toolhead' && Number.isFinite(sensor.position));
  const pivot=sensor ? (sensor[1].position-range.entry)/(range.end-range.entry) : 0;
  if (pivot <= 0 || pivot >= 1) return fraction;
  const drawn=Math.max(pivot,34/range.height);
  return fraction <= pivot ? fraction*drawn/pivot
    : drawn+(fraction-pivot)*(1-drawn)/(1-pivot);
}
// Whether playback stops on the step it has just played. One played alone onto the latest event of a stream
// carries on following it; only a pause holds it there. A recording has nothing after its end.
// Following the latest state there is nothing ahead to step to, but the arrow keys still step back from it
export const arrowKeySteps=(following,key)=>!following || key==='ArrowLeft';
export const holdsAfterStep=({stepping,held,offline,atEnd})=>offline ? stepping || atEnd : stepping && (held || !atEnd);

// How long the piece cut off at the MMU is drawn, from its length as drawn at the blade: enough to be seen, and inside
// the part of the bowden the cutter bends aside
// Where a position past the gate homing endstop is drawn: on the path's own scale, from where that endstop is drawn.
// An encoder gate fades that offset out by the extruder entry, as its filament does
export function pastHomeDistance(position, home, homeDrawn, pathDistance, fadeEnd = null) {
  const start=pathDistance(home), at=pathDistance(position);
  if (fadeEnd === null) return homeDrawn+at-start;
  const end=pathDistance(fadeEnd);
  return at+(homeDrawn-start)*(end > start ? Math.max(0,Math.min(1,(end-at)/(end-start))) : 0);
}
// The blade is drawn a fixed distance past the gate homing endstop, wherever it really is: a tip is drawn so that one cut
// at the real blade ends at the drawn one, easing back to its own place further along the bowden
export function bladeDrawnPosition(position, home, cutter, hold=15) {
  const real=cutter?.blade-home, drawn=cutter?.position-home;
  if (!(real > 0) || !(drawn > 0) || Math.abs(real-drawn) < 1e-9 || !(position > home)) return position;
  if (position <= cutter.blade) return home+(position-home)*drawn/real;
  const past=position-cutter.blade, span=Math.max(40,2*Math.abs(real-drawn));
  if (past <= hold) return cutter.position+past;
  return past >= hold+span ? position : cutter.position+hold+(past-hold)*(span+real-drawn)/span;
}
export const offcutSpan=(length,drawn)=>length>0 && Number.isFinite(drawn) ? Math.min(60,Math.max(4,drawn)) : 8;
