// -----------------------------------------------------------------------------
// The integration end to end, against the SDK's fake Gladys and the fake Windy:
// states, cadence and quota of the requests, errors of the API, scene
// triggers, scene action, "Check the key" action and widget.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { nextQuotaReset } from '../src/monitor.js';
import {
  HOUR,
  KEY,
  LEUCATE_ID,
  START,
  T0,
  TORCHE_ID,
  TRIAL_KEY,
  create,
  createApi,
  createClock,
  createWorld,
  featureId,
  tick,
} from './helpers/world.js';

const weatherRequests = (world) => world.api.requests.filter((r) => r.body.model === 'gfs').length;

test('no request before a device is created; creating it publishes its states at once', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  assert.equal(world.api.requests.length, 0, 'the quota is only spent on created spots');
  const device = await create(world, LEUCATE_ID);
  assert.equal(world.api.requests.length, 1);
  // 09:30 UTC: between the 09:00 (14 km/h NW) and 12:00 (25 km/h NW) steps.
  const wind = world.fake.lastState(featureId(device, 'wind'));
  assert.ok(Math.abs(wind - 15.8) < 0.1, `wind ${wind}`);
  assert.equal(world.fake.lastState(featureId(device, 'wind_direction')), 315);
  assert.equal(
    world.fake.lastState(featureId(device, 'next_hours')),
    '13:00 25 km/h NO · 16:00 32 km/h NO · 19:00 35 km/h NO',
  );
  assert.equal(typeof world.fake.lastState(featureId(device, 'temperature')), 'number');
  assert.ok(world.fake.widgetRefreshes.includes('spot_forecast'));
});

test('the container refreshes the states itself, without onPoll', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const world = await createWorld({ timers: true });
  t.after(() => world.app.stop());
  const device = await create(world, LEUCATE_ID);
  const poll = t.mock.method(world.monitor, 'poll');
  const before = world.fake.lastState(featureId(device, 'wind'));
  world.clock.advance(2 * HOUR);
  t.mock.timers.tick(60 * 1000);
  await world.monitor.cycling;
  const after = world.fake.lastState(featureId(device, 'wind'));
  assert.notEqual(after, before);
  assert.equal(poll.mock.callCount(), 0);
});

test('in m/s the speeds are published in m/s; in knots, in km/h', async (t) => {
  for (const [unit, expected] of [
    ['ms', 15.8 / 3.6],
    ['kt', 15.8],
  ]) {
    const world = await createWorld({ config: { wind_unit: unit } });
    t.after(() => world.app.stop());
    const device = await create(world, LEUCATE_ID);
    const wind = world.fake.lastState(featureId(device, 'wind'));
    assert.ok(Math.abs(wind - expected) < 0.1, `${unit}: ${wind}`);
  }
});

test('one request per spot and per refresh interval, two with waves', async (t) => {
  const world = await createWorld({ config: { refresh_hours: '3', wave_model: 'gfsWave' } });
  t.after(() => world.app.stop());
  await create(world, LEUCATE_ID);
  await create(world, TORCHE_ID);
  for (let i = 0; i < 24 * 60; i += 1) {
    await tick(world, 1);
  }
  // 2 spots x 2 kinds x (1 + 8 refreshes in 24 h).
  assert.equal(world.api.requests.length, 36);
  const device = world.fake.discoveredDevices.find((d) => d.external_id.endsWith(LEUCATE_ID));
  assert.equal(typeof world.fake.lastState(featureId(device, 'wave_height')), 'number');
});

test('a restart reuses the forecast kept in /data', async (t) => {
  const first = await createWorld();
  const device = await create(first, LEUCATE_ID);
  await first.app.stop();
  const api = createApi();
  const second = await createWorld({
    api,
    devices: [device],
    dataDir: first.dataDir,
    clock: createClock(START + 30 * 60 * 1000),
  });
  t.after(() => second.app.stop());
  assert.equal(api.requests.length, 0);
  assert.equal(typeof second.fake.lastState(featureId(device, 'wind')), 'number');
});

test('a refused key: status, no more requests, back with a new key', async (t) => {
  const world = await createWorld({ config: { api_key: 'wrong' } });
  t.after(() => world.app.stop());
  await create(world, LEUCATE_ID);
  assert.equal(world.fake.connectionStatus.connected, false);
  assert.match(world.fake.connectionStatus.message.fr, /refuse la clé/);
  const count = world.api.requests.length;
  for (let i = 0; i < 10; i += 1) {
    await tick(world, 60);
  }
  assert.equal(world.api.requests.length, count);
  await world.fake.configUpdated({ api_key: KEY, spots: 'Leucate: 42.91, 3.05, NW' });
  assert.equal(world.api.requests.length, count + 1);
  assert.equal(world.fake.connectionStatus.connected, true);
});

test('no key: a status says so, nothing is asked', async (t) => {
  const world = await createWorld({ config: { api_key: '' } });
  t.after(() => world.app.stop());
  await create(world, LEUCATE_ID);
  assert.equal(world.api.requests.length, 0);
  assert.match(world.fake.connectionStatus.message.en, /API key/);
});

test('the daily quota: nothing more until midnight UTC', async (t) => {
  const world = await createWorld({ config: { refresh_hours: '1' } });
  t.after(() => world.app.stop());
  await create(world, LEUCATE_ID);
  world.api.down = 429;
  await tick(world, 60);
  // A first 429 may be a burst limit: one more try 15 minutes later.
  assert.equal(world.fake.connectionStatus.connected, true);
  await tick(world, 15);
  assert.match(world.fake.connectionStatus.message.fr, /quota/i);
  const count = world.api.requests.length;
  world.api.down = false;
  // 10:45 UTC: the quota comes back at 00:05 UTC the next day.
  for (let i = 0; i < 13; i += 1) {
    await tick(world, 60);
  }
  await tick(world, 5);
  assert.equal(world.api.requests.length, count);
  assert.equal(nextQuotaReset(START), T0 + 24 * HOUR + 5 * 60 * 1000);
  await tick(world, 60);
  assert.equal(world.api.requests.length, count + 1);
  assert.equal(world.fake.connectionStatus.connected, true);
});

test('Windy down: asked again 15 minutes later, the status follows', async (t) => {
  const world = await createWorld({ config: { refresh_hours: '1' } });
  t.after(() => world.app.stop());
  await create(world, LEUCATE_ID);
  world.api.down = 500;
  await tick(world, 60);
  assert.equal(world.fake.connectionStatus.connected, false);
  const count = world.api.requests.length;
  await tick(world, 5);
  assert.equal(world.api.requests.length, count, 'not before 15 minutes');
  world.api.down = false;
  await tick(world, 10);
  assert.equal(world.api.requests.length, count + 1);
  assert.equal(world.fake.connectionStatus.connected, true);
});

test('a model without data for the waves: the wind is still published, asked again in 6 h', async (t) => {
  const world = await createWorld({ config: { wave_model: 'iconEuWave', refresh_hours: '1' } });
  t.after(() => world.app.stop());
  world.api.noData.add('iconEuWave');
  const device = await create(world, LEUCATE_ID);
  assert.equal(typeof world.fake.lastState(featureId(device, 'wind')), 'number');
  assert.equal(world.fake.lastState(featureId(device, 'wave_height')), undefined);
  const waves = () => world.api.requests.filter((r) => r.body.model === 'iconEuWave').length;
  for (let i = 0; i < 5 * 60; i += 1) {
    await tick(world, 1);
  }
  assert.equal(waves(), 1);
  for (let i = 0; i < 61; i += 1) {
    await tick(world, 1);
  }
  assert.equal(waves(), 2);
  assert.equal(world.fake.connectionStatus.connected, true, 'not an outage');
});

test('a testing key: the status warns that the data is shuffled', async (t) => {
  const world = await createWorld({ config: { api_key: TRIAL_KEY } });
  t.after(() => world.app.stop());
  await create(world, LEUCATE_ID);
  assert.equal(world.fake.connectionStatus.connected, true);
  assert.match(world.fake.connectionStatus.message.fr, /Clé de test/);
});

test('wind windows follow the range and the ideal direction; each event fires once', async (t) => {
  const world = await createWorld({ config: { refresh_hours: '1' } });
  t.after(() => world.app.stop());
  await create(world, LEUCATE_ID);
  await create(world, TORCHE_ID);
  for (let i = 0; i < 3 * 24 * 60; i += 1) {
    await tick(world, 1);
  }
  const windows = world.fake.sceneEvents.filter((e) => e.key === 'wind_window');
  const at = (id, hours) =>
    windows
      .filter((e) => e.data.spot.endsWith(id) && e.data.hours_before === hours)
      .map((e) => e.data.start_datetime);
  // Leucate (north-west): day 1 at 12:00, day 3 at 00:00 (west, within 45°)
  // and 15:00; never the south wind of day 2.
  assert.deepEqual(at(LEUCATE_ID, '0'), [
    '2026-12-03T12:00:00.000Z',
    '2026-12-05T00:00:00.000Z',
    '2026-12-05T15:00:00.000Z',
  ]);
  // La Torche (any direction) also gets the south wind of day 2 at 15:00.
  assert.ok(at(TORCHE_ID, '0').includes('2026-12-04T15:00:00.000Z'));
  // 24 h before: only the windows starting a day after the start of the test.
  assert.deepEqual(at(LEUCATE_ID, '24'), ['2026-12-05T00:00:00.000Z', '2026-12-05T15:00:00.000Z']);
  const keys = windows.map((e) => `${e.data.spot}|${e.data.hours_before}|${e.data.start_datetime}`);
  assert.equal(new Set(keys).size, keys.length, 'no event twice despite hourly forecasts');
  const now = windows.find((e) => e.data.hours_before === '0');
  assert.match(now.data.summary, /^Créneau de vent maintenant à Leucate : \d+ km\/h NO/);
  const gusts = world.fake.sceneEvents.filter((e) => e.key === 'strong_gusts');
  assert.ok(gusts.length > 0);
  assert.ok(gusts.every((e) => e.data.gust >= 60));
});

test('gust alert at 0: no strong gusts event', async (t) => {
  const world = await createWorld({ config: { gust_alert: 0 } });
  t.after(() => world.app.stop());
  await create(world, LEUCATE_ID);
  for (let i = 0; i < 3 * 24 * 12; i += 1) {
    await tick(world, 5);
  }
  assert.equal(world.fake.sceneEvents.filter((e) => e.key === 'strong_gusts').length, 0);
});

test('scene action: the next window, or a red failure', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const device = await create(world, LEUCATE_ID);
  const ok = await world.fake.sceneAction('get_next_window', { spot: device.external_id });
  assert.equal(ok.success, true);
  assert.equal(ok.data.outputs.start_datetime, '2026-12-03T12:00:00.000Z');
  assert.equal(ok.data.outputs.hours_until, 2.5);
  const unknown = await world.fake.sceneAction('get_next_window', { spot: 'ext:nope' });
  assert.equal(unknown.success, false);
  assert.match(unknown.error.fr, /pas suivi/);
  await world.fake.configUpdated({
    api_key: KEY,
    spots: 'Leucate: 42.91, 3.05, NW',
    wind_min: 200,
    wind_max: 0,
  });
  const none = await world.fake.sceneAction('get_next_window', { spot: device.external_id });
  assert.equal(none.success, false);
  assert.match(none.error.fr, /Aucun créneau/);
});

test('"Check the key": green when Windy accepts it, red otherwise', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const ok = await world.fake.action('check_key');
  assert.equal(ok.success, true);
  assert.match(ok.data.message.fr, /Windy accepte la clé/);
  await world.fake.configUpdated({ api_key: TRIAL_KEY, spots: 'Leucate: 42.91, 3.05' });
  const trial = await world.fake.action('check_key');
  assert.equal(trial.success, true);
  assert.match(trial.data.message.fr, /clé de test/);
  await world.fake.configUpdated({ api_key: 'wrong', spots: 'Leucate: 42.91, 3.05' });
  const refused = await world.fake.action('check_key');
  assert.equal(refused.success, false);
  assert.match(refused.error.fr, /refuse cette clé/);
  await world.fake.configUpdated({ api_key: KEY, spots: '' });
  const noSpot = await world.fake.action('check_key');
  assert.equal(noSpot.success, false);
  assert.match(noSpot.error.fr, /Aucun spot/);
  world.api.down = 'network';
  await world.fake.configUpdated({ api_key: KEY, spots: 'Leucate: 42.91, 3.05' });
  const down = await world.fake.action('check_key');
  assert.equal(down.success, false);
  assert.match(down.error.fr, /Windy n’a pas répondu/);
});

test('widget: valid content within the budget, bound to the published features', async (t) => {
  const world = await createWorld({ config: { wave_model: 'gfsWave' } });
  t.after(() => world.app.stop());
  const empty = await world.fake.widgetGet('spot_forecast', { language: 'de' });
  assert.match(empty.data.content.components[0].text, /Noch kein Spot/);
  const device = await create(world, LEUCATE_ID);
  for (const language of ['en', 'fr', 'de', 'es']) {
    for (const settings of [
      {},
      { spot: device.external_id, show_chart: false, show_link: false },
    ]) {
      const ack = await world.fake.widgetGet('spot_forecast', { language, settings });
      const content = ack.data.content;
      assert.deepEqual(validateWidgetContent(content), [], `${language}`);
      const components = content.components;
      assert.ok(components.length <= 8, `${components.length} components`);
      assert.ok(components.filter((c) => c.type === 'text').length <= 2);
      const ids = new Set(device.features.map((f) => f.external_id));
      for (const component of components.filter((c) => c.device_feature)) {
        assert.ok(ids.has(component.device_feature), component.device_feature);
      }
      const types = components.map((c) => c.type);
      assert.equal(types.includes('chart'), settings.show_chart !== false);
      assert.equal(types.includes('button'), settings.show_link !== false);
    }
  }
  // The name given in Gladys.
  await world.fake.deviceUpdated({ ...device, name: 'Kite spot' });
  const renamed = await world.fake.widgetGet('spot_forecast', { language: 'en' });
  assert.equal(renamed.data.content.components[0].text, 'Kite spot');
  const gone = await world.fake.widgetGet('spot_forecast', {
    settings: { spot: 'ext:x:spot:1_1' },
  });
  assert.match(gone.data.content.components[0].text, /no longer followed/);
});

test('every spot is asked separately; only the created ones', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await create(world, TORCHE_ID);
  assert.deepEqual(
    world.api.requests.map((r) => [r.body.lat, r.body.lon]),
    [[47.84, -4.35]],
  );
  assert.equal(weatherRequests(world), 1);
});

test('two windows two hours apart (1-hour model) are two events', async (t) => {
  const api = createApi();
  // An hourly forecast: in range at 12:00 and 13:00, out at 14:00, in at 15:00.
  const ts = Array.from({ length: 12 }, (_, i) => T0 + (10 + i) * HOUR);
  const kmh = [5, 5, 30, 30, 5, 30, 30, 5, 5, 5, 5, 5];
  api.weather = {
    ts,
    units: { 'wind_u-surface': 'm*s-1', 'wind_v-surface': 'm*s-1' },
    'wind_u-surface': kmh.map((v) => v / 3.6),
    'wind_v-surface': kmh.map(() => 0),
  };
  const world = await createWorld({ api, config: { model: 'arome', refresh_hours: '1' } });
  t.after(() => world.app.stop());
  await create(world, TORCHE_ID);
  for (let i = 0; i < 8 * 60; i += 1) {
    await tick(world, 1);
  }
  const starts = world.fake.sceneEvents
    .filter((e) => e.key === 'wind_window' && e.data.hours_before === '0')
    .map((e) => e.data.start_datetime);
  assert.deepEqual(starts, ['2026-12-03T12:00:00.000Z', '2026-12-03T15:00:00.000Z']);
});

test('devices unreadable at the start: read again at the next cycle', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await create(world, LEUCATE_ID);
  // As after a getDevices that failed: no device known, the failure noted.
  const getDevices = t.mock.method(world.gladys, 'getDevices', async () => {
    throw new Error('not ready');
  });
  await world.monitor.loadDevices();
  world.monitor.devices = new Map();
  assert.equal(world.monitor.created().length, 0);
  getDevices.mock.restore();
  await tick(world, 1);
  assert.equal(world.monitor.created().length, 1);
});

test('a model without forecast for a spot is said in the status', async (t) => {
  const world = await createWorld({ config: { model: 'iconD2' } });
  t.after(() => world.app.stop());
  world.api.noData.add('iconD2');
  await create(world, LEUCATE_ID);
  assert.equal(world.fake.connectionStatus.connected, true);
  assert.match(world.fake.connectionStatus.message.fr, /Aucune prévision pour Leucate/);
});

test('a refused key is tried again after any configuration change', async (t) => {
  const world = await createWorld({ config: { api_key: 'wrong' } });
  t.after(() => world.app.stop());
  await create(world, LEUCATE_ID);
  const count = world.api.requests.length;
  await world.fake.configUpdated({ api_key: 'wrong', spots: 'Leucate: 42.91, 3.05, NW' });
  assert.equal(world.api.requests.length, count + 1);
});

test('a ninth spot is reported, not silently dropped', async (t) => {
  const spots = Array.from({ length: 9 }, (_, i) => `S${i}: ${i + 1}, ${i + 1}`).join('; ');
  const world = await createWorld({ config: { spots } });
  t.after(() => world.app.stop());
  assert.equal(world.fake.discoveredDevices.length, 8);
  assert.match(world.fake.connectionStatus.message.en, /S8: 9, 9 \(> 8\)/);
});

test('a restart during the wait for the daily quota keeps saying it', async (t) => {
  const first = await createWorld({ config: { refresh_hours: '1' } });
  const device = await create(first, LEUCATE_ID);
  first.api.down = 429;
  await tick(first, 60);
  await tick(first, 15);
  await first.app.stop();
  const api = createApi();
  const second = await createWorld({
    api,
    devices: [device],
    dataDir: first.dataDir,
    clock: createClock(first.clock.time + HOUR),
    config: { refresh_hours: '1' },
  });
  t.after(() => second.app.stop());
  assert.equal(api.requests.length, 0);
  assert.equal(second.fake.connectionStatus.connected, false);
  assert.match(second.fake.connectionStatus.message.fr, /quota/i);
});
