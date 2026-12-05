import test from 'node:test';
import assert from 'node:assert/strict';
import {readerStatus, pendingSpool, readerMarkup, readerWidth, rowPlace, readerTooltip} from './nfc-reader.js';
import {unitInfo, savedUnits, recordedUnitInfo} from './unit-info.js';
import {visibleSteps} from './playback.js';

const held=(fields={})=>({pending:{uid:'04A1B2C3',unit:0,deep_read:true},spool_id:-1,deadline:120,timeout:20,readers:null,...fields});

test('a held tag counts down to its deadline, and warns over the last five seconds',()=>{
  const status=readerStatus(held(),0,'unit0',108);
  assert.deepEqual(status,{uid:'04A1B2C3',deepRead:true,spoolId:null,remaining:12,fraction:.6,expiring:false,onReader:null,td:null});
  assert.equal(readerStatus(held(),0,'unit0',115).expiring,true);
  assert.equal(readerStatus(held(),0,'unit0',130).remaining,0);
  // A short wait warns for half of it, as Happy Hare's LEDs do
  assert.equal(readerStatus(held({timeout:6,deadline:106}),0,'unit0',102).expiring,false);
  assert.equal(readerStatus(held({timeout:6,deadline:106}),0,'unit0',103).expiring,true);
});

test('only the unit that read the tag shows it, with the spool it resolved to',()=>{
  assert.equal(readerStatus(held(),1,'unit1',108),null);
  assert.equal(readerStatus(held({pending:null}),0,'unit0',108),null);
  assert.equal(readerStatus(held({spool_id:7}),0,'unit0',108).spoolId,7);
  assert.equal(readerStatus(held({pending:{uid:'AB',unit:0,deep_read:false}}),0,'unit0',108).deepRead,false);
});

test('a Happy Hare that publishes no pending tag shows what is on the reader, with no countdown',()=>{
  const nfc={pending:undefined,readers:[{unit:0,shared:{present:true,uid:'CAFE'}},{unit:1,shared:{present:false,uid:null}}]};
  assert.deepEqual(readerStatus(nfc,0,'unit0',50),{uid:'CAFE',deepRead:null,spoolId:null,remaining:null,fraction:null,expiring:false,onReader:true,td:null});
  assert.equal(readerStatus(nfc,1,'unit1',50),null);
  assert.equal(readerStatus(undefined,0,'unit0',50),null);
});

test('the reader is drawn idle, and with the time left and deep read once it holds a tag, or its uid where there is neither',()=>{
  const idle=readerMarkup({name:'unit0_nfc',unit:0,status:null,right:120,y:515});
  assert.match(idle,/data-captured="false"/);
  assert.match(idle,/r="2.2" fill="#c62828"/);
  assert.match(idle,/>NFC</);
  assert.doesNotMatch(idle,/nfc-reader-(pulse|countdown|time)/);
  const status=readerStatus(held(),0,'unit0',108);
  const shown=readerMarkup({name:'unit0_nfc',unit:0,status,right:120,y:515,phase:.25});
  assert.doesNotMatch(shown,/nfc-reader-uid/);   // the uid is in the tooltip
  assert.match(readerTooltip('unit0_nfc',status),/Tag: 04A1B2C3/);
  assert.match(shown,/data-part="nfc-reader-time"[^>]*>0:12</);
  assert.match(shown,/>deep read</);
  assert.match(shown,/nfc-reader-pulse/);
  // The target stays where it is when a tag arrives, with the text to its left
  const target=markup=>markup.match(/<circle cx="([\d.]+)" cy="515" r="5"/)[1];
  assert.equal(target(shown),target(idle));
  assert.ok(Number(idle.match(/<text x="([\d.]+)"/)[1]) < Number(target(idle)));
  assert.match(shown,/nfc-reader-countdown/);
  assert.match(readerMarkup({name:'r',unit:0,status:{...status,spoolId:7},right:120,y:515}),/>Spool 7</);
  assert.match(readerTooltip('unit0_nfc',status),/Discarded in 0:12/);
  const older=readerStatus({readers:[{unit:0,shared:{present:true,uid:'CAFE'}}]},0,'unit0',50);
  assert.match(readerMarkup({name:'r',unit:0,status:older,right:120,y:515}),/data-part="nfc-reader-uid"[^>]*>CAFE</);
});

test('a unit\'s markers go in a row from just right of its Bowden, kept in view and clear of the purge',()=>{
  assert.deepEqual(rowPlace(373,[46,62]),[373,429]);
  assert.deepEqual(rowPlace(373,[120]),[373]);
  // A unit running off the panel's right edge: the row stops at the edge
  assert.deepEqual(rowPlace(700,[46,62],{max:780}),[662,718]);
  assert.deepEqual(rowPlace(-40,[46],{min:20}),[20]);
  // A row that would cross where the purge falls under the nozzle starts past it
  assert.deepEqual(rowPlace(300,[46,62],{purge:[420,570]}),[300,356]);
  assert.deepEqual(rowPlace(340,[46,62],{purge:[420,570]}),[570,626]);
});

test('a unit says which shared reader it has, live and in a recording',()=>{
  const machine={num_units:2,unit_0:{name:'unit0',first_gate:0,num_gates:4,nfc_reader:'unit0_nfc'},unit_1:{name:'unit1',first_gate:4,num_gates:4,nfc_reader:''}};
  assert.deepEqual(unitInfo({mmu_machine:machine},0).map(info=>[info.index,info.nfcReader]),[[0,'unit0_nfc'],[1,null]]);
  assert.equal(savedUnits(machine).unit_0.nfc_reader,'unit0_nfc');
  const recorded={state:{printer:{mmu_machine:{units:{unit0:{gates:[0,1],nfc_reader:'unit0_nfc'},unit1:{gates:[2,3],nfc_reader:null}}}}}};
  assert.deepEqual(recordedUnitInfo(recorded,0).map(info=>info.nfcReader),['unit0_nfc',null]);
  // Units saved by a Console that knew of no reader still take it from the recording
  const saved={...recorded,console_units:{num_units:1,unit_0:{name:'unit0',first_gate:0,num_gates:2}}};
  assert.equal(recordedUnitInfo(saved,0)[0].nfcReader,'unit0_nfc');
});

test('an update folded into a step brings its time, for a countdown drawn from its state',()=>{
  const step={seq:1,time:10,kind:'movement',state:{gate:0}}, update={seq:2,time:25,kind:'state',internal:true,state:{gate:0}};
  const [shown]=visibleSteps([step,update]);
  assert.equal(shown.settled_state,update.state);
  assert.equal(shown.settled_time,25);
});

test('the tooltip gives all that is known of the held tag: the read, the reader, the spool and a waiting TD',()=>{
  const readers=[{unit:'unit0',shared:{present:true,uid:'04A1B2C3'}}];
  const status=readerStatus(held({spool_id:7,td:1.5,readers}),0,'unit0',108);
  const spool={id:7,material:'PLA',name:'Galaxy Black',vendor:'Acme',color:'101010',alpha:'ff',temperature:215,initial:1000,remaining:400,percent:40};
  const lines=readerTooltip('unit0_nfc',status,spool).split('\n');
  for (const line of ['Tag: 04A1B2C3','Read: tag memory (deep read)','Tag is on the reader','Spool ID: 7','Material: PLA','Filament: Galaxy Black',
    'Vendor: Acme','Temperature: 215 °C','Weight: 400 of 1000 g (40%)','TD: 1.5','Discarded in 0:12 unless a gate is loaded']) assert.ok(lines.includes(line),line);
  // A spool the library has not read is named by its id; a tag taken off the reader says so
  const lifted=readerStatus(held({spool_id:7,readers:[{unit:'unit0',shared:{present:false,uid:null}}]}),0,'unit0',108);
  assert.match(readerTooltip('unit0_nfc',lifted),/Tag has been taken away\nSpool ID: 7\n/);
  assert.match(readerTooltip('unit0_nfc',readerStatus(held(),0,'unit0',108)),/Spool: not resolved/);
});

test('a spool ID waiting with no tag is named beside its countdown ring alone, and a tag takes its place',()=>{
  const nfc={pending:null,spool_id:7,deadline:120,timeout:20,readers:[]};
  const status=pendingSpool(nfc,108);
  assert.equal(status.spoolId,7);
  assert.equal(status.remaining,12);
  const shown=readerMarkup({name:'unit0_nfc',unit:1,status,right:120,y:515,phase:.4});
  assert.match(shown,/data-part="nfc-reader-time"[^>]*>0:12</);
  // The time is level with the ring; the name is under both, ending at the ring's right edge
  assert.match(shown,/data-part="nfc-reader-time"[^>]*y="515"/);
  assert.match(shown,/data-part="nfc-reader-detail" x="123" y="532"[^>]*>next spool 7</);
  assert.match(shown,/data-part="nfc-reader-countdown"/);
  assert.doesNotMatch(shown,/nfc-reader-pulse|>NFC</);
  // The ring goes around the unit's reader, and stands alone where it has none
  assert.match(shown,/r="5" fill="#fff"/);
  assert.doesNotMatch(readerMarkup({name:null,unit:1,status,right:120,y:515}),/fill="#fff"/);
  assert.match(readerTooltip(null,status),/^Spool waiting for the next gate loaded\nSpool ID: 7/);
  assert.equal(pendingSpool({...nfc,spool_id:-1},108),null);
  assert.equal(pendingSpool({...nfc,pending:{unit:0,uid:'CAFE'}},108),null);
});
