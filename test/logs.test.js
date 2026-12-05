// -----------------------------------------------------------------------------
// What the integration writes to `docker logs`: at info, only the lifecycle (the
// start, a configuration change, Windy lost and back, a user action), never one
// line per cycle; a failure that repeats is logged once, plus one line when it
// is over. Never the API key.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KEY, LEUCATE_ID, captureLogs, create, createWorld, tick } from './helpers/world.js';

const strip = (line) => line.text.replace(/^\[[^\]]+\] /, '');

test('the start is one info line', async (t) => {
  const lines = captureLogs(t, 'info');
  const world = await createWorld();
  t.after(() => world.app.stop());
  assert.deepEqual(lines.map(strip), ['[INFO] [windy] Started: 2 spot(s), model gfs, every 3 h']);
});

test('three days of forecasts and events write nothing at info', async (t) => {
  const world = await createWorld({ config: { refresh_hours: '1', wave_model: 'gfsWave' } });
  t.after(() => world.app.stop());
  await create(world, LEUCATE_ID);
  const lines = captureLogs(t, 'info');
  for (let i = 0; i < 3 * 24 * 12; i += 1) {
    await tick(world, 5);
  }
  assert.ok(world.fake.sceneEvents.length > 5, 'the triggers fired');
  assert.deepEqual(lines, []);
});

test('LOG_LEVEL=debug shows the cycles, never the key', async (t) => {
  const lines = captureLogs(t, 'debug');
  const world = await createWorld();
  t.after(() => world.app.stop());
  await create(world, LEUCATE_ID);
  await world.fake.action('check_key');
  world.api.down = 'network';
  await tick(world, 200);
  await world.fake.configUpdated({ api_key: 'wrong', spots: 'Leucate: 42.91, 3.05' });
  assert.ok(lines.some((line) => /Refresh cycle: 1 spot/.test(line.text)));
  const all = lines.map((line) => line.text).join('\n');
  assert.doesNotMatch(all, new RegExp(KEY));
  assert.doesNotMatch(all, /wrong/);
});

test('Windy down for hours: one warning, then one line at recovery', async (t) => {
  const world = await createWorld({ config: { refresh_hours: '1' } });
  t.after(() => world.app.stop());
  await create(world, LEUCATE_ID);
  const lines = captureLogs(t, 'info');
  world.api.down = 'network';
  for (let i = 0; i < 40; i += 1) {
    await tick(world, 15);
  }
  assert.deepEqual(lines.map(strip), [
    '[WARN] [windy] Windy unreachable: api.windy.com: fetch failed',
  ]);
  world.api.down = false;
  await tick(world, 15);
  assert.deepEqual(lines.slice(1).map(strip), ['[INFO] [windy] Windy answers again']);
});

test('a refused key is one warning, not one per cycle', async (t) => {
  const lines = captureLogs(t, 'info');
  const world = await createWorld({ config: { api_key: 'wrong' } });
  t.after(() => world.app.stop());
  await create(world, LEUCATE_ID);
  for (let i = 0; i < 6; i += 1) {
    await tick(world, 60);
  }
  assert.equal(lines.filter((line) => /refuses the API key/.test(line.text)).length, 1);
});

test('states refused at every cycle: one warning, then one line at recovery', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await create(world, LEUCATE_ID);
  const lines = captureLogs(t, 'info');
  const publish = t.mock.method(world.gladys, 'publishChangedStates', async () => {
    throw new Error('Gladys unreachable');
  });
  for (let i = 0; i < 3; i += 1) {
    await tick(world, 1);
  }
  assert.ok(publish.mock.callCount() >= 3);
  assert.deepEqual(lines.map(strip), [
    '[WARN] [windy] Publishing the states failed: Gladys unreachable',
  ]);
  publish.mock.restore();
  await tick(world, 1);
  assert.match(lines.at(-1).text, /\[INFO\].*Publishing the states works again/);
});
