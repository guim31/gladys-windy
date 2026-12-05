// -----------------------------------------------------------------------------
// The Windy client against the fake API (documented shapes, recorded error
// bodies), the forecast arithmetic and the parsing of the configuration.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeConfig, parseDirection, parseSpots } from '../src/config.js';
import { directionOf, episodes, speedOf, valueAt, windOf } from '../src/forecast.js';
import { ENDPOINT, WindyClient, WindyError, parseWaves, parseWeather } from '../src/windy.js';
import { KEY, T0, TRIAL_KEY, createApi, fixture } from './helpers/world.js';

const ask = (api, overrides = {}) =>
  new WindyClient({ fetch: api.fetch }).forecast({
    key: KEY,
    lat: 42.91,
    lon: 3.05,
    model: 'gfs',
    parameters: ['wind', 'windGust', 'temp'],
    ...overrides,
  });

test('a forecast is one POST with the key in the body, levels and parameters', async () => {
  const api = createApi();
  const { body, trial } = await ask(api);
  assert.equal(trial, false);
  assert.equal(body.ts.length, 40);
  assert.equal(api.requests.length, 1);
  const request = api.requests[0];
  assert.equal(request.url, ENDPOINT);
  assert.equal(request.method, 'POST');
  assert.deepEqual(request.body, {
    lat: 42.91,
    lon: 3.05,
    model: 'gfs',
    parameters: ['wind', 'windGust', 'temp'],
    levels: ['surface'],
    key: KEY,
  });
});

test('a testing key is recognized by the warning of the answer', async () => {
  const { trial } = await ask(createApi(), { key: TRIAL_KEY });
  assert.equal(trial, true);
});

test('the errors are classified: key, quota, no data, request, outage', async () => {
  const api = createApi();
  const kind = async (overrides) => {
    try {
      await ask(api, overrides);
      return 'ok';
    } catch (err) {
      assert.ok(err instanceof WindyError);
      assert.doesNotMatch(err.message, new RegExp(KEY), 'never the key in a message');
      return err.kind;
    }
  };
  assert.equal(await kind({ key: 'wrong-key' }), 'key');
  assert.equal(await kind({ model: 'gfsWave' }), 'nodata', 'wind asked to a wave model: 204');
  assert.equal(await kind({ model: 'ecmwf9' }), 'request');
  api.down = 429;
  assert.equal(await kind({}), 'quota');
  api.down = 500;
  assert.equal(await kind({}), 'outage');
  api.down = 'network';
  assert.equal(await kind({}), 'outage');
});

test('units: m*s-1 and kelvin converted, an unknown unit refused', () => {
  const steps = parseWeather(fixture('gfs.json'));
  assert.equal(steps.length, 40);
  const first = windOf(steps[0]);
  assert.ok(Math.abs(first.speed * 3.6 - 8) < 0.01, `${first.speed * 3.6} km/h`);
  assert.ok(Math.abs(first.direction - 315) < 0.1);
  assert.ok(first.temperature > 5 && first.temperature < 20);
  assert.equal(steps.at(-1).gust, null, 'a null of the model stays unknown');
  const body = fixture('gfs.json');
  body.units['temp-surface'] = 'unknown';
  assert.throws(() => parseWeather(body), /unknown unit/);
  const waves = parseWaves(fixture('gfsWave.json'));
  assert.equal(waves[0].waveHeight, 0.5);
});

test('wind direction is where the wind comes from', () => {
  // A north wind blows towards the south: v < 0.
  assert.equal(Math.round(directionOf(0, -5)), 0);
  assert.equal(Math.round(directionOf(5, 0)), 270, 'blowing east: west wind');
  assert.equal(Math.round(directionOf(0, 5)), 180);
  assert.equal(Math.round(directionOf(-5, 0)), 90);
  assert.equal(speedOf(3, 4), 5);
});

test('values between two steps are interpolated, none after the last one', () => {
  const steps = [
    { at: T0, u: 0, v: -10, gust: 10, temperature: 10 },
    { at: T0 + 3 * 3600e3, u: 0, v: -20, gust: 20, temperature: 16 },
  ];
  const middle = valueAt(steps, T0 + 1.5 * 3600e3);
  assert.equal(middle.v, -15);
  assert.equal(middle.temperature, 13);
  assert.equal(valueAt(steps, T0 + 4 * 3600e3), null);
  assert.equal(valueAt(steps, T0 - 4 * 3600e3), null);
  assert.equal(valueAt(steps, T0 - 3600e3).v, -10);
});

test('episodes are the runs of steps meeting a condition', () => {
  const steps = [1, 5, 6, 1, 7, 1].map((value, i) => ({ at: i, value }));
  const found = episodes(steps, (step) => step.value > 4);
  assert.deepEqual(
    found.map(({ start, end, ongoing }) => [start, end, ongoing]),
    [
      [1, 3, false],
      [4, 5, false],
    ],
  );
  assert.equal(episodes(steps, (step) => step.value > 0)[0].ongoing, true);
  assert.equal(episodes(steps, (step) => step.value > 4, 3).length, 1, 'ended before 3');
});

test('spots: name, coordinates, optional direction; ids are the rounded position', () => {
  const { spots, invalid } = parseSpots(
    'Leucate: 42.91, 3.05, NW; La Torche = 47.8432, -4.3501\nGruissan: 43.1, 3.1, ONO; Bad: 100, 3; Dir: 1, 2, XYZ; Leucate bis: 42.912, 3.049',
  );
  assert.deepEqual(
    spots.map((spot) => [spot.id, spot.name, spot.direction]),
    [
      ['42.91_3.05', 'Leucate', 315],
      ['47.84_-4.35', 'La Torche', null],
      ['43.10_3.10', 'Gruissan', 292.5],
    ],
  );
  assert.deepEqual(invalid, ['Bad: 100, 3', 'Dir: 1, 2, XYZ']);
  assert.equal(parseDirection('270'), 270);
  assert.equal(parseDirection('SO'), 225);
  assert.equal(parseDirection('400'), null);
  const many = Array.from({ length: 10 }, (_, i) => `S${i}: ${i}, ${i}`).join(';');
  assert.equal(parseSpots(many).spots.length, 8);
});

test('the configuration is normalized; a maximum of 0 means none', () => {
  const config = normalizeConfig({
    api_key: ` ${KEY} `,
    wind_max: 0,
    model: 'nope',
    refresh_hours: 6,
  });
  assert.equal(config.apiKey, KEY);
  assert.equal(config.windMax, Infinity);
  assert.equal(config.model, 'gfs');
  assert.equal(config.refreshHours, 6);
  assert.equal(config.language, 'fr');
  assert.equal(normalizeConfig({ wind_min: 30, wind_max: 10 }).windMax, 30);
});
