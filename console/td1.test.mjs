import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {td1Scanner, td1Tooltip, td1Markup, td1BenchMarkup, td1BenchTooltip} from './td1.js';
import {gateDevicePositions, mergedDevicePositions} from './playback.js';
import {TelemetryReplay} from './telemetry.js';
import {liveMachine} from './live-config.js';
import {unitInfo, savedUnits, recordedUnitInfo} from './unit-info.js';

const state=(fields={})=>({unit_layouts:[{name:'unit0',gates:[0,1,2,3]}],gate_map:{td:[1.5,null,null,null]},
  td1:{devices:['A','B','','A'],colors:['ff8800','','',''],modes:['auto','enabled','','disabled']},...fields});

test('a serial that another gate of the unit names is one scanner in the shared Bowden, a blank entry no scanner',()=>{
  assert.deepEqual(td1Scanner(state(),0),{gate:0,serial:'A',shared:true,color:'ff8800',td:1.5,mode:'auto'});
  assert.deepEqual(td1Scanner(state(),1),{gate:1,serial:'B',shared:false,color:null,td:null,mode:'enabled'});
  assert.equal(td1Scanner(state(),2),null);
  assert.equal(td1Scanner({},0),null);
});

test('the scanner shows the color measured for its gate in its lens, and says when there is none',()=>{
  const read=td1Markup({x:100,y:200,scanner:td1Scanner(state(),0)});
  assert.match(read,/data-part="td1" data-gate="0" data-shared="true"/);
  assert.match(read,/data-part="td1-lens"[^>]*fill="#ff8800"/);
  assert.doesNotMatch(read,/td1-swatch/);
  assert.deepEqual(td1Tooltip(td1Scanner(state(),0)).split('\n'),['TD-1 scanner A','Shared Bowden · Gate 0','Color: #ff8800','TD: 1.5','Scans on every load']);
  const none=td1Markup({x:100,y:200,scanner:td1Scanner(state(),1)});
  assert.match(none,/data-part="td1-lens" data-empty="true"/);
  assert.match(td1Tooltip(td1Scanner(state(),1)),/^TD-1 scanner B\nGate 1\nNo reading/);
  // A gate's branch has no room beside it: the lens alone, dimmed with the branch while another gate is selected
  const branch=td1Markup({x:100,y:200,scanner:td1Scanner(state(),1),label:false,lit:0});
  assert.doesNotMatch(branch,/<text/);
  assert.match(branch,/opacity="0.55"/);
  assert.match(td1Markup({x:100,y:200,scanner:td1Scanner(state(),3)}),/opacity="0.45"/);
});

test('a scanner takes no place among a linear selector\'s sensors, and a merged selector\'s shared one is at the top',()=>{
  const sensors=[['unit0:mmu_exit_0',{position:0}],['unit0:mmu_shared_exit',{position:10}]];
  const shared=state({gate:0,unit:'unit0',devices:{}}), none=state({gate:2,unit:'unit0',devices:{}});
  assert.deepEqual(gateDevicePositions(shared,sensors),{exit:260,sharedExit:228});
  assert.equal(mergedDevicePositions(shared,sensors).td1,'T');
  // A gate's own is on its branch, not the Bowden
  assert.equal(mergedDevicePositions(state({gate:1,unit:'unit0',devices:{}}),sensors).td1,undefined);
  assert.equal(mergedDevicePositions(none,sensors).td1,undefined);
});

test('the scene carries each gate\'s scanner and reading from a recording, and none for the bypass',()=>{
  const r=new TelemetryReplay();
  r.accept(JSON.parse(fs.readFileSync(new URL('./fixtures/ercf-vvd.json',import.meta.url))));
  assert.ok(r.snapshot().td1.devices.every(serial=>serial===''));   // A recording made before it was captured
  const machine=r.facts.printer.mmu_machine, [first]=Object.keys(machine.units), gates=machine.units[first].gates;
  machine.units[first].td1_devices=gates.map(()=>'TD1-X');
  r.facts.printer.mmu.gate_td1_color=gates.map(()=>'3399ff');
  const s=r.snapshot();
  assert.deepEqual(s.td1.devices.slice(0,gates.length),gates.map(()=>'TD1-X'));
  assert.equal(s.td1.devices[s.bypass_gate],'');
  assert.equal(td1Scanner(s,gates[0]).color,'3399ff');
});

test('a connected printer\'s td1_devices is read as Klipper reports it or as it was written',()=>{
  const objects=devices=>({configfile:{settings:{mmu_machine:{units:['unit0']},'mmu_unit unit0':{num_gates:3,td1_devices:devices}}}});
  assert.deepEqual(liveMachine(objects(['A','','A'])).units.unit0.td1_devices,['A','','A']);
  assert.deepEqual(liveMachine(objects('A, , A')).units.unit0.td1_devices,['A','','A']);
});

test('a unit says which off-path scanner it has, live and in a recording, and it shows the reading waiting',()=>{
  const machine={num_units:1,unit_0:{name:'unit0',first_gate:0,num_gates:2,td1_device:'TD1-BENCH'}};
  assert.equal(unitInfo({mmu_machine:machine},0)[0].td1Device,'TD1-BENCH');
  assert.equal(savedUnits(machine).unit_0.td1_device,'TD1-BENCH');
  const recorded={state:{printer:{mmu_machine:{units:{unit0:{gates:[0,1],td1_device:'TD1-BENCH'}}}}}};
  assert.equal(recordedUnitInfo(recorded,0)[0].td1Device,'TD1-BENCH');
  // The color waiting is in its lens with the TD underneath, and its name across the tube
  const reading={td:1.8,color:'DD0000',scan_time:'2026-09-19T14:02:11+00:00'};
  const named=td1BenchMarkup({serial:'TD1-BENCH',unit:0,reading,x:224,y:162,labelX:274});
  assert.match(named,/data-waiting="true"[^]*data-part="td1-lens"[^>]*fill="#dd0000"[^]*x="274"[^]*>TD-1<[^]*x="224" y="178" text-anchor="middle"[^]*font-size="8"[^]*>TD 1\.8</);
  assert.match(td1BenchTooltip('TD1-BENCH',reading),/^Off-path TD-1 scanner TD1-BENCH\nColor: #dd0000\nTD: 1\.8\nScanned at \d\d:\d\d:11\nWaiting for the gate loaded next$/);
  // With nothing waiting the lens is dark and struck through. Beside a scanner on the Bowden, which is named
  // there, it has no name of its own
  const empty=td1BenchMarkup({serial:'TD1-BENCH',unit:0,x:224,y:162});
  assert.match(empty,/data-waiting="false"[^]*data-part="td1-lens" data-empty="true"/);
  assert.doesNotMatch(empty,/>TD-1<|td1-bench-td/);
  assert.equal(td1BenchTooltip('TD1-BENCH',null),'Off-path TD-1 scanner TD1-BENCH\nNo reading waiting');
});
