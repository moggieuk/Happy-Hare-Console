import test from 'node:test';
import {createStore} from './store.js';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {detectConnection, telemetryAvailable, hasMmuConfig, versionProblem, versionAtLeast, simulatorApi} from './simulator.js';
import {connectionControls} from './telemetry-stream.js';
const app=readFileSync(new URL('./app.js',import.meta.url),'utf8');
const isSimulator=app.match(/function isSimulator\(\) \{.*\}/)[0];
const initialize=app.slice(app.indexOf('async function initializeConnection()'),app.indexOf('async function subscribeStatus()'))
 +app.slice(app.indexOf('async function startView()'),app.indexOf('function advanceLive('));
async function connection(kind,chosen=false,mode='live',offline=false,components=[]) {
 const calls=[];
 const c=vm.createContext({store:createStore({connectionGeneration:1,modeChosen:chosen,viewMode:mode,setup:null,offline,socket:{readyState:1}}),
   rpc:async method=>{ if (method==='server.info') return {components};
     if (kind!=='simulator') throw Error(`Method not found: ${method}`); return {units:[]}; },
   detectConnection,telemetryAvailable,versionProblem:async()=>null,settings:{connect:async()=>{}},$:()=>({value:'0'}),sourceMode:()=>{},setConnection:()=>{},refreshLiveEditor:async()=>{},message:()=>{},
   refresh:async probed=>{c.store.setup=probed;},
   startStream:async()=>calls.push('telemetry'),
   changeView:async mode=>calls.push(mode),subscribeStatus:async()=>calls.push('subscribe')});
 vm.runInContext(isSimulator+initialize,c);await vm.runInContext('initializeConnection()',c);return calls;
}
test('simulator and a printer with telemetry default to the stream, a printer without it to subscriptions',async()=>{
 assert.deepEqual(await connection('simulator'),['playback']);
 assert.deepEqual(await connection('live_machine'),['subscribe']);
 assert.deepEqual(await connection('live_machine',false,'live',false,['mmu_telemetry']),['playback']);
 assert.deepEqual(await connection('live_machine',true,'live',false,['mmu_telemetry']),['subscribe']);
});
test('the connection panel shows what the source in use allows',()=>{
 const show=o=>connectionControls({connected:true,offline:false,viewMode:'playback',telemetryAvailable:true,records:0,...o});
 const printer=show({kind:'live_machine',telemetryAvailable:false,viewMode:'live'});
 assert.deepEqual([printer.sourceRow,printer.telemetryOption,printer.hint,printer.save,printer.simulator],[true,false,true,false,false]);
 const stream=show({kind:'live_machine'});
 assert.deepEqual([stream.telemetryOption,stream.hint,stream.save,stream.saveEnabled],[true,false,true,false]);
 assert.equal(show({kind:'live_machine',records:3}).saveEnabled,true);
 const sim=show({kind:'simulator'});
 assert.deepEqual([sim.sourceRow,sim.simulator,sim.save],[true,true,true]);
 const file=show({kind:'simulator',offline:true,records:5});
 assert.deepEqual([file.sourceRow,file.simulator,file.save,file.saveEnabled],[false,false,true,true]);
 const unknown=show({kind:undefined});
 assert.deepEqual([unknown.sourceRow,unknown.save,unknown.simulator],[false,false,false]);
});
test('reconnect preserves explicitly selected live or playback mode, and status is subscribed to in both',async()=>{
 assert.deepEqual(await connection('simulator',true,'live'),['subscribe']);
 assert.deepEqual(await connection('simulator',true,'playback'),['subscribe','telemetry']);
 assert.deepEqual(await connection('live_machine',true,'playback'),['subscribe','telemetry']);
});

const warning=app.slice(app.indexOf('function renderWarning('),app.indexOf('const RPC_TIMEOUT_MS'));
test('the subscription note is information that gives way, the amber box is for ambiguous status, and both clear on mode and connection changes',()=>{
 const nodes={'filament-warning':{},'filament-warning-message':{},'filament-notice':{},'filament-notice-message':{}};
 let clock=1000;
 const c=vm.createContext({store:createStore({viewMode:'live',offline:false,socket:{readyState:1},setup:{connection_kind:'simulator'}}),$:id=>nodes[id],
  NOTE_MS:10000,performance:{now:()=>clock},showAlert:(id,text)=>{ nodes[id].hidden=!text; nodes[`${id}-message`].textContent=text; }});
 vm.runInContext(isSimulator+warning,c);
 const draw=()=>vm.runInContext('renderWarning()',c);
 draw();assert.equal(nodes['filament-warning'].hidden,true);
 assert.match(nodes['filament-notice-message'].textContent,/subscriptions may skip/);
 assert.equal(nodes['filament-notice'].hidden,false);
 vm.runInContext("renderWarning(['IN BOWDEN but the toolhead sensor is triggered'])",c);
 assert.equal(nodes['filament-warning-message'].textContent,'Status is ambiguous: IN BOWDEN but the toolhead sensor is triggered');
 assert.equal(nodes['filament-warning'].hidden,false);
 assert.equal(nodes['filament-notice'].hidden,false);   // A second box moves it down; it is still there to read
 c.store.pauseShown=true;vm.runInContext("renderWarning(['IN BOWDEN but the toolhead sensor is triggered'])",c);
 assert.equal(nodes['filament-notice'].hidden,true);   // A third takes its place, and it stays out
 c.store.pauseShown=false;draw();assert.equal(nodes['filament-notice'].hidden,true);
 c.store.viewMode='playback';draw();assert.equal(nodes['filament-warning'].hidden,true);assert.equal(nodes['filament-notice'].hidden,true);
 vm.runInContext("renderWarning(['sensor conflict'])",c);
 assert.match(nodes['filament-warning-message'].textContent,/sensor conflict/);
 assert.equal(nodes['filament-notice'].hidden,true);
 vm.runInContext("renderWarning([], 'Selector: moved')",c);
 assert.equal(nodes['filament-notice-message'].textContent,'Selector: moved');
 assert.equal(nodes['filament-notice'].hidden,false);assert.equal(nodes['filament-warning'].hidden,true);
 vm.runInContext("renderWarning(['sensor conflict'], 'Selector: moved')",c);   // Each in its own box
 assert.equal(nodes['filament-notice-message'].textContent,'Selector: moved');
 assert.equal(nodes['filament-warning-message'].textContent,'Displayed tip adjusted to sensor readings: sensor conflict');
 assert.equal(nodes['filament-notice'].hidden,false);assert.equal(nodes['filament-warning'].hidden,false);
 c.store.viewMode='live';c.store.setup.connection_kind='live_machine';draw();assert.equal(nodes['filament-notice'].hidden,false);
 assert.match(nodes['filament-notice-message'].textContent,/^Status subscriptions may skip/);
 clock+=9000;draw();assert.equal(nodes['filament-notice'].hidden,false);
 clock+=2000;draw();assert.equal(nodes['filament-notice'].hidden,true);   // A reminder, not a fixture
 c.store.socket.readyState=3;draw();c.store.socket.readyState=1;draw();assert.equal(nodes['filament-notice'].hidden,false);
 c.store.setup.connection_kind='simulator';c.store.socket.readyState=3;draw();
 assert.equal(nodes['filament-notice'].hidden,true);assert.equal(nodes['filament-warning'].hidden,true);
});

test('an uploaded folder is a configuration only when it holds mmu.cfg',()=>{
 assert.equal(hasMmuConfig(['cfg/mmu/base/mmu.cfg','cfg/printer.cfg']),true);
 assert.equal(hasMmuConfig(['mmu.cfg']),true);
 assert.equal(hasMmuConfig(['cfg/mmu/base/mmu_hardware.cfg','cfg/printer.cfg']),false);
});

test('a source older than the required Happy Hare, or without it, is a problem; one that cannot answer is not',async()=>{
 const source=(version,objects=['mmu_machine'])=>async method=>method==='printer.objects.list' ? {objects} : {status:{mmu_machine:{happy_hare_version:version}}};
 assert.equal(await versionProblem(source('4.3.0')),null);
 assert.equal(await versionProblem(source('4.10.1')),null);
 assert.match(await versionProblem(source('4.2.0')),/This is Happy Hare 4\.2\.0\. The Console needs 4\.3\.0 or later/);
 assert.match(await versionProblem(source(null,['mmu'])),/Happy Hare was not found/);
 assert.equal(await versionProblem(async()=>{throw Error('Klippy Disconnected');}),null);
 assert.equal(versionAtLeast('5.0','4.3.0'),true);assert.equal(versionAtLeast('4.3','4.3.0'),true);assert.equal(versionAtLeast('3.99.9','4.3.0'),false);
});

test('reconnect leaves loaded recordings offline',async()=>{
 assert.deepEqual(await connection('simulator',true,'playback',true),[]);
 assert.deepEqual(await connection('live_machine',true,'playback',true),[]);
});

test('a failed simulator probe is a live machine and nothing else calls sim.* afterwards',async()=>{
 const methods=[];
 const live=await detectConnection(async method=>{methods.push(method);throw Error('Method not found');},2);
 assert.equal(live.connection_kind,'live_machine');assert.deepEqual(methods,['sim.console.setup']);
 const sim=await detectConnection(async(method,params)=>({units:[],unit:params.unit}),1);
 assert.equal(sim.connection_kind,'simulator');assert.equal(sim.unit,1);
});

test('a simulator too busy to answer the probe in time is asked again, not taken for a printer',async()=>{
 let calls=0;
 const sim=await detectConnection(async()=>{ if (++calls<3) throw Error('sim.console.setup timed out'); return {units:[]}; });
 assert.equal(sim.connection_kind,'simulator');assert.equal(calls,3);
});

test('a command from elsewhere never pulls a paused view back to live; one typed in the console follows it',()=>{
 const handler=app.slice(app.indexOf('data.method === "notify_gcode_command"'),app.indexOf('data.method === "notify_gcode_response"'));
 assert.ok(!handler.includes('followLive'));
 const send=app.slice(app.indexOf('function sendScript('),app.indexOf('$("command-form").onsubmit'));
 assert.match(send,/followLive\(\)/);
 const form=app.slice(app.indexOf('$("command-form").onsubmit'),app.indexOf('$("restart").onclick'));
 assert.match(form,/sendScript\(script\)/);
});

test('jumping to the end of a status capture shows the latest state at once, as the telemetry view does',()=>{
 const follow=app.slice(app.indexOf('function followStatus('),app.indexOf('// The near-live stream'));
 const shown={tip:1}, latest={tip:9};
 const c=vm.createContext({store:createStore({replay:{follow(){}},displayed:shown,liveTarget:latest}),animationNow:()=>0,liveDuration:()=>1,draw:()=>{}});
 vm.runInContext(follow,c);
 vm.runInContext('followStatus()',c);assert.equal(c.store.liveFrom,latest);
 vm.runInContext('followStatus(true)',c);assert.equal(c.store.liveFrom,shown);   // A step played off the end carries on from it
});

test('a status capture played to its end goes back to the printer from its last state, not the frame before it',()=>{
 const frame=app.slice(app.indexOf('  const followed=store.viewMode'),app.indexOf("  } else if (store.viewMode==='live' && store.liveTarget)"))+'}';
 const partway={drop:.9}, last={drop:0}, from=[];
 const c=vm.createContext({now:0,draw:()=>{},withMotion:s=>s,actionPlayed:()=>({}),reportedAt:()=>0,offcutHeld:()=>null,followStatus:()=>from.push(c.store.displayed),
  store:createStore({viewMode:'live',displayed:partway,replay:{following:false,frame(){ this.following=true; return last; }}})});
 vm.runInContext(frame,c);
 assert.deepEqual(from,[last]);
});

test('the simulator keeps the pace it was given, whichever view is shown',()=>{
  const calls=[];
  const api=simulatorApi((method,params)=>calls.push(method));
  for (const request of Object.values(api)) request();
  assert.ok(!calls.includes('sim.console.pace'));
});

test('only a source that has no simulator methods is a printer: a simulator that fails the probe is asked again',async()=>{
 // A unit left selected from another profile: the simulator is asked for its first
 const units=[];
 const stale=await detectConnection(async(method,params)=>{ units.push(params.unit); if (params.unit!==0) throw Error('Unknown MMU unit'); return {units:['unit0']}; },1);
 assert.equal(stale.connection_kind,'simulator');assert.deepEqual(units,[1,0]);
 // A simulator that fails for a moment
 let calls=0;
 const sim=await detectConnection(async()=>{ if (++calls<3) throw Error('AttributeError: mmu'); return {units:[]}; },0,async()=>{});
 assert.equal(sim.connection_kind,'simulator');assert.equal(calls,3);
 // One that never recovers is not asked for ever
 calls=0;
 const broken=await detectConnection(async()=>{ calls++; throw Error('AttributeError: mmu'); },0,async()=>{});
 assert.equal(broken.connection_kind,'live_machine');assert.equal(calls,5);
 // A connection that has gone is not asked again: whatever is concluded is discarded with it
 calls=0;
 await detectConnection(async()=>{ calls++; throw Error('Console disconnected'); },0,async()=>{});
 assert.equal(calls,1);
});

const cut=(from,to)=>app.slice(app.indexOf(from),app.indexOf(to));
test('a reconnect behind a loaded recording leaves what it was loaded with',()=>{
 const sockets=[], objects={mmu_machine:{num_units:1}}, liveState={loaded:true}, target={homing:'gate',espoolers:{0:'rewind'}};
 const c=vm.createContext({store:createStore({connectionGeneration:0,connectionUrl:'http://printer/',offline:true,viewMode:'live',unitObjects:objects,liveState,liveTarget:target,pending:new Map()}),
  URL,WebSocket:function() { sockets.push(this); },LiveState:class {},$:()=>({}),sourceMode:()=>{},setConnection:()=>{},draw:()=>{},
  telemetryStream:{stop:()=>{}},setTimeout:()=>0});
 vm.runInContext(cut('function connect()','// An unusable source is dropped'),c);vm.runInContext('connect()',c);
 sockets[0].onopen();sockets[0].onclose();
 assert.equal(c.store.unitObjects,objects);assert.equal(c.store.liveState,liveState);
 assert.deepEqual(target,{homing:'gate',espoolers:{0:'rewind'}});
});
test('a change of view overtaken by another while its stream stops changes nothing',async()=>{
 let stopped;
 const c=vm.createContext({store:createStore({viewGeneration:0,subscriptionGeneration:0,offline:false,socket:{readyState:0},events:[]}),
  streamKept:()=>false,telemetryStream:{active:true,stop:()=>new Promise(resolve=>{ stopped ||= resolve; if (stopped!==resolve) resolve(); })},
  dropLoadedCapture:()=>{},TelemetryReplay:class {},LiveState:class {},$:()=>({replaceChildren:()=>{}}),isSimulator:()=>false,
  sourceMode:()=>{},showConnection:()=>{},renderTrace:()=>{}});
 vm.runInContext(cut('async function changeView(mode)',"$('view-mode').onchange"),c);
 const first=vm.runInContext("changeView('playback')",c);
 await vm.runInContext("changeView('live')",c);
 stopped();await first;
 assert.equal(c.store.viewMode,'live');
});
test('a status subscription replaced while a reply was awaited asks for nothing more',async()=>{
 const calls=[];
 const c=vm.createContext({store:createStore({subscriptionGeneration:0}),rpc:async method=>{ calls.push(method); c.store.subscriptionGeneration++; return {objects:[]}; }});
 vm.runInContext(cut('async function subscribeStatus()','// The subscription, then the event stream'),c);
 await vm.runInContext('subscribeStatus()',c);
 assert.deepEqual(calls,['printer.objects.list']);
});
test('only the latest simulator setup reply is used',async()=>{
 const replies=[];
 const setup=profile=>({profile,units:[],profiles:[],parameters:[]});
 const c=vm.createContext({store:createStore({offline:false,setup:null}),sim:{setup:()=>new Promise(resolve=>replies.push(resolve))},Number,
  $:()=>({value:'0'}),options:()=>{},selectUnit:()=>{},sourceMode:()=>{},showConnection:()=>{},profileName:()=>{},filter:()=>{}});
 vm.runInContext(cut('async function refresh(probed)','function filter()'),c);
 const first=vm.runInContext('refresh()',c), second=vm.runInContext('refresh()',c);
 replies[1](setup('new'));await second;replies[0](setup('old'));await first;
 assert.equal(c.store.setup.profile,'new');
});
test('a fast Bowden move played at speed says so in its trace row tooltip',async()=>{
 const {traceText,isInternalUpdate,configurationLabel,changeRows}=await import('./playback.js');
 const node=()=>({dataset:{},append() {},setAttribute() {},addEventListener() {},classList:{toggle() {},add() {}},style:{}});
 const c=vm.createContext({document:{createElement:node},settings:{get:()=>4},traceText,isInternalUpdate,configurationLabel,changeRows,statusRow:node,
  store:createStore(),$:node});
 vm.runInContext(cut('function traceRow(','function renderTrace('),c);
 c.event={seq:1,time:0,kind:'movement',fast_bowden:true,origin:'MMU_LOAD',state:{}};
 const row=vm.runInContext('traceRow(event,{showDetails:false,records:[],expanded:new Set()})',c);
 assert.ok(row);
});
