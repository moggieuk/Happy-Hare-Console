import test from 'node:test';
import assert from 'node:assert/strict';
import {createRemembered} from './remembered.js';

function fakeSettings(values) {
  const watchers = [];
  return {get: key => values[key], set(key, value) { values[key] = value; },
    watch(watcher) { watchers.push(watcher); return () => watchers.splice(watchers.indexOf(watcher), 1); },
    replace(next) { Object.assign(values, next); watchers.forEach(watcher => watcher()); }};
}
function fakeBox(checked) {
  const box = new EventTarget();
  box.checked = checked;
  return box;
}

test('the page is told of a setting the printer replaced, with no event fired at its control', () => {
  const settings = fakeSettings({unitNames: true}), box = fakeBox(true), told = [];
  let events = 0;
  box.addEventListener('change', () => events++);
  const remembered = createRemembered(settings, {unitNames: {event: 'change', controls: [box], read: () => box.checked, show: value => { box.checked = value; }}});
  remembered.on('unitNames', value => told.push(value));
  events = 0;

  settings.replace({unitNames: false});
  assert.equal(box.checked, false);
  assert.deepEqual(told, [false]);
  assert.equal(events, 0);

  box.checked = true;
  box.dispatchEvent(new Event('change'));
  assert.equal(settings.get('unitNames'), true);
  assert.deepEqual(told, [false, true]);

  remembered.stop();
  settings.replace({unitNames: false});
  assert.deepEqual(told, [false, true]);
});
