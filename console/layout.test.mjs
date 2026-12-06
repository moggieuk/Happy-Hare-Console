import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_LAYOUT, normalizeLayout, moveTile, toggleHalf, mainRows} from './layout.js';

test('a saved layout keeps its order and halves, losing panels not known and gaining those it lacks',()=>{
  assert.deepEqual(normalizeLayout(null),DEFAULT_LAYOUT);
  const saved=normalizeLayout({side:['tool-mapping','gone','connection'],main:[{id:'console',half:true},{id:'scene',half:true},{id:'gone'}]});
  assert.deepEqual(saved.side,['tool-mapping','connection','playback','sensors','parameters','toolhead-config']);
  assert.deepEqual(saved.main,[{id:'console',half:true},{id:'scene'},{id:'toolhead-movement'},{id:'library'},{id:'trace'}]);
});

test('a panel moves within its own column, and two half panels in a row share one',()=>{
  assert.deepEqual(moveTile(DEFAULT_LAYOUT,'tool-mapping',0).side.slice(0,3),['tool-mapping','connection','playback']);
  assert.deepEqual(moveTile(DEFAULT_LAYOUT,'scene',4).main.map(tile=>tile.id),['toolhead-movement','library','trace','console','scene']);
  assert.equal(toggleHalf(DEFAULT_LAYOUT,'scene'),DEFAULT_LAYOUT);
  const halves=toggleHalf(toggleHalf(DEFAULT_LAYOUT,'trace'),'console');
  assert.deepEqual(mainRows(halves),[['scene'],['toolhead-movement'],['library'],['trace','console']]);
  // A half panel with no half panel after it has its row to itself, and one not on the page takes no room
  assert.deepEqual(mainRows(toggleHalf(DEFAULT_LAYOUT,'toolhead-movement')),[['scene'],['toolhead-movement'],['library'],['trace'],['console']]);
  assert.deepEqual(mainRows(toggleHalf(halves,'toolhead-movement'),id=>id!=='library'),[['scene'],['toolhead-movement','trace'],['console']]);
  assert.deepEqual(toggleHalf(halves,'trace').main.find(tile=>tile.id==='trace'),{id:'trace'});
});
