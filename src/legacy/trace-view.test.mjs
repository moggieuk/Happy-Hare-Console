import test from 'node:test';
import assert from 'node:assert/strict';
import {traceRow} from './trace-view.js';

test('a fast Bowden move played at speed says so in its trace row tooltip',()=>{
 const made=[];
 const node=()=>made[made.push({dataset:{},append() {},setAttribute() {},classList:{toggle() {},add() {}},style:{}})-1];
 globalThis.document={createElement:node};
 try {
  const event={seq:1,time:0,kind:'movement',fast_bowden:true,origin:'MMU_LOAD',state:{}};
  const row=options=>{ made.length=0; traceRow(event,{showDetails:false,records:new Map(),expanded:new Set(),select() {},...options}); return made.map(item=>item.dataset.tooltip).find(Boolean); };
  assert.equal(row({compressed:true}),'MMU_LOAD · Compressed Bowden playback');
  assert.equal(row({compressed:false}),'MMU_LOAD');
 } finally { delete globalThis.document; }
});
