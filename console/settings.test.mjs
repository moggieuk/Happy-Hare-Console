import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULTS, normalizeSettings, migrateLegacy} from './settings.js';
import {createSettings} from './settings-store.js';

// A browser's storage, and a printer's database that answers as Moonraker does
function storage(items = {}) {
  return {items, getItem: key => items[key] ?? null, setItem(key, value) { items[key] = String(value); },
    key: i => Object.keys(items)[i] ?? null, get length() { return Object.keys(items).length; }};
}
function printer(saved) {
  const database = {value: saved, writes: 0};
  database.rpc = async (method, {value}) => {
    if (method === 'server.database.post_item') { database.value = value; database.writes++; return {value}; }
    if (database.value === undefined) throw Error("Namespace 'happy_hare_console' not found");
    return {value: database.value};
  };
  return database;
}
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

test('saved settings are made whole: a bad value is the usual one and an unknown one is dropped', () => {
  assert.deepEqual(normalizeSettings(null), DEFAULTS);
  const settings = normalizeSettings({theme: 'light', spoolAngle: 200, bowdenSpeed: 2, purgeSpeed: 3, unitNames: 'no', extra: 1,
    collapsed: {Console: true, Trace: 'yes'}, layout: {side: ['sensors'], main: [{id: 'console', half: true}, {id: 'gone'}]}});
  assert.deepEqual([settings.theme, settings.spoolAngle, settings.bowdenSpeed, settings.purgeSpeed, settings.unitNames],
    ['light', 77, 2, 1, true]);
  assert.equal('extra' in settings, false);
  assert.deepEqual(settings.collapsed, {Console: true});
  assert.equal(settings.layout.side[0], 'sensors');
  assert.deepEqual(settings.layout.main[0], {id: 'console', half: true});
  assert.equal(settings.layout.main.some(tile => tile.id === 'gone'), false);
});

test('settings an earlier Console kept under a key each are carried over', () => {
  const browser = storage({'hh-console-theme': 'light', 'hh-console-status-history': '1000', 'hh-console-library-layout': 'panel',
    'hh-console-origin-corner:http://printer': 'rear-right', 'hh-console-origin-corner:http://other': 'front-right',
    'hh-console-collapsed-Console': '1', 'hh-console-collapsed-Movement trace': '0',
    'hh-console-layout': JSON.stringify({side: ['parameters'], main: []})});
  const settings = migrateLegacy(browser, 'http://printer');
  assert.deepEqual([settings.theme, settings.statusHistory, settings.libraryLayout, settings.originCorner],
    ['light', 1000, 'panel', 'rear-right']);
  assert.deepEqual(settings.collapsed, {Console: true, 'Movement trace': false});
  assert.equal(settings.layout.side[0], 'parameters');
  assert.equal(createSettings(browser, {printer: 'http://printer'}).get('theme'), 'light');
});

test("the printer's copy wins on connect, and a printer with none is given the browser's", async () => {
  const browser = storage({'hh-console-settings': JSON.stringify({theme: 'light', spoolAngle: 80})});
  const settings = createSettings(browser, {delay: 1});
  let told = 0;
  settings.watch(() => told++);
  const has = printer({theme: 'dark', spoolAngle: 70, bowdenSpeed: 4});
  await settings.connect(has.rpc);
  assert.deepEqual([settings.get('theme'), settings.get('spoolAngle'), settings.get('bowdenSpeed'), told, has.writes], ['dark', 70, 4, 1, 0]);
  assert.equal(JSON.parse(browser.items['hh-console-settings']).spoolAngle, 70);

  const empty = printer();
  await settings.connect(empty.rpc);
  assert.deepEqual([empty.writes, empty.value.spoolAngle, told], [1, 70, 1]);
});

test('changes are saved in the browser at once and on the printer together, after a moment', async () => {
  const browser = storage(), database = printer(DEFAULTS);
  const settings = createSettings(browser, {delay: 5});
  await settings.connect(database.rpc);
  for (const angle of [70, 71, 72]) settings.set('spoolAngle', angle);
  settings.set('spoolAngle', 72);
  assert.equal(JSON.parse(browser.items['hh-console-settings']).spoolAngle, 72);
  assert.equal(database.writes, 0);
  await pause(20);
  assert.deepEqual([database.writes, database.value.spoolAngle], [1, 72]);
});

test('a change made with no printer to write to stays in the browser', async () => {
  const browser = storage(), database = printer(DEFAULTS);
  const settings = createSettings(browser, {delay: 1});
  settings.set('theme', 'light');
  let connected = true;
  await settings.connect(database.rpc, () => connected);
  assert.equal(settings.get('theme'), 'dark');
  connected = false;
  settings.set('theme', 'light');
  await pause(10);
  assert.deepEqual([database.writes, settings.get('theme')], [0, 'light']);
});

test('a printer that cannot be read leaves the browser its settings, and says so once', async () => {
  const errors = [];
  const settings = createSettings(storage({'hh-console-settings': JSON.stringify({theme: 'light'})}), {delay: 1, onError: text => errors.push(text)});
  let calls = 0;
  await settings.connect(async () => { calls++; throw Error('server.database.get_item timed out'); });
  settings.set('spoolAngle', 70);
  await pause(10);
  assert.deepEqual([settings.get('theme'), calls, errors.length], ['light', 1, 1]);
});

test('the printer address is remembered by the browser alone', async () => {
  const browser = storage(), database = printer();
  const settings = createSettings(browser, {delay: 1});
  assert.equal(settings.printerUrl, null);
  settings.printerUrl = 'http://printer:7125/';
  await settings.connect(database.rpc);
  assert.equal(settings.printerUrl, 'http://printer:7125/');
  assert.equal(JSON.stringify(database.value).includes('printer:7125'), false);
});

test('a watcher that has been stopped is not told again', async () => {
  const settings = createSettings(storage(), {delay: 1});
  let told = 0;
  const stop = settings.watch(() => told++);
  await settings.connect(printer({spoolAngle: 70}).rpc);
  stop();
  await settings.connect(printer({spoolAngle: 60}).rpc);
  assert.equal(told, 1);
});
