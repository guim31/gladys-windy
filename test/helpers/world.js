// -----------------------------------------------------------------------------
// A complete test world: the SDK's fake Gladys, a fake Windy Point Forecast
// API that follows its documentation (https://api.windy.com/point-forecast/docs),
// a manual clock, a temporary /data, and the integration wired on top through
// registerHandlers. Nothing touches the network.
//
// test/fixtures/windy: gfs.json and gfsWave.json are synthetic forecasts in the
// documented shape (5 days of 3-hour steps from 03/12/2026 00:00 UTC: a north-
// west wind building on day 1, a south wind on day 2, a strong west wind on
// day 3, then calm); errors.json holds the error bodies Windy returned on
// 05/12/2026 (invalid key, invalid model), and an assumed 429 body.
// -----------------------------------------------------------------------------

import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { registerHandlers } from '../../src/app.js';
import { Store } from '../../src/store.js';

process.env.LOG_LEVEL ??= 'silent';
process.env.TZ = 'Europe/Paris';

export const fixture = (name) =>
  JSON.parse(readFileSync(new URL(`../fixtures/windy/${name}`, import.meta.url), 'utf8'));

export const T0 = Date.parse('2026-12-03T00:00:00Z');
// 09:30 UTC on the first day of the fixtures.
export const START = T0 + 9.5 * 3600 * 1000;
export const HOUR = 3600 * 1000;

export const KEY = 'test-key-0123456789';
export const TRIAL_KEY = 'trial-key-0123456789';
// Leucate (public coordinates of the beach), north-west wind spot.
export const LEUCATE = 'Leucate: 42.91, 3.05, NW';
export const LEUCATE_ID = '42.91_3.05';
// La Torche, no ideal direction.
export const TORCHE = 'La Torche: 47.84, -4.35';
export const TORCHE_ID = '47.84_-4.35';
export const SPOTS = `${LEUCATE}; ${TORCHE}`;

export const WEATHER_MODELS = [
  'arome',
  'gfs',
  'iconEu',
  'namConus',
  'namHawaii',
  'namAlaska',
  'icon',
  'iconD2',
  'aromeFrance',
  'hrrrConus',
  'canHrdps',
];
export const WAVE_MODELS = ['gfsWave', 'iconWave', 'iconEuWave', 'canRdwpsWave'];
const errors = fixture('errors.json');
export const TRIAL_WARNING =
  'The trial API version is for development purposes only. This data is randomly shuffled and slightly modified.';

/**
 * Fake Windy. `api.down`: 'network' (connection refused), a status (500, 429)
 * or false. `api.noData`: models answered with a 204.
 */
export function createApi() {
  const api = {
    down: false,
    noData: new Set(),
    requests: [],
    weather: fixture('gfs.json'),
    waves: fixture('gfsWave.json'),

    answer(body) {
      if (!body || !Array.isArray(body.levels) || typeof body.key !== 'string') {
        return {
          status: 400,
          body: { message: ['levels must be an array'], error: 'Bad Request', statusCode: 400 },
        };
      }
      if (![...WEATHER_MODELS, ...WAVE_MODELS].includes(body.model)) {
        return { status: 400, body: errors.invalidModel };
      }
      if (body.key !== KEY && body.key !== TRIAL_KEY) {
        return { status: 400, body: errors.invalidKey };
      }
      const wave = WAVE_MODELS.includes(body.model);
      // A weather model has no wave, a wave model no wind: 204.
      if (api.noData.has(body.model) || wave !== body.parameters.includes('waves')) {
        return { status: 204, body: null };
      }
      const answer = structuredClone(wave ? api.waves : api.weather);
      if (body.key === TRIAL_KEY) {
        answer.warning = TRIAL_WARNING;
      }
      return { status: 200, body: answer };
    },

    async fetch(url, init) {
      const body = JSON.parse(init.body);
      api.requests.push({ url, method: init.method, body });
      if (api.down === 'network') {
        throw new TypeError('fetch failed');
      }
      if (api.down === 429) {
        return { status: 429, text: async () => JSON.stringify(errors.tooManyRequests) };
      }
      if (api.down) {
        return { status: api.down, text: async () => '<html>Internal Server Error</html>' };
      }
      const answer = api.answer(body);
      return {
        status: answer.status,
        text: async () => (answer.body === null ? '' : JSON.stringify(answer.body)),
      };
    },
  };
  return api;
}

/** A manual clock. */
export function createClock(start = START) {
  const clock = {
    time: start,
    now: () => clock.time,
    advance(ms) {
      clock.time += ms;
    },
  };
  return clock;
}

export const BASE_CONFIG = { api_key: KEY, spots: SPOTS };

/**
 * @param {object} [options]
 * @param {object} [options.config] raw integration config (merged over BASE_CONFIG)
 * @param {Array} [options.devices] devices already created in Gladys
 * @param {boolean} [options.timers] true: the monitor's own minute timer runs (mock it)
 */
export async function createWorld({
  config = {},
  devices = [],
  api = createApi(),
  connect = true,
  timers = false,
  clock = createClock(),
  dataDir = mkdtempSync(join(tmpdir(), 'gladys-windy-')),
} = {}) {
  const gladys = createFakeGladys({ config: { ...BASE_CONFIG, ...config }, devices });
  const store = new Store(dataDir);
  const app = registerHandlers(gladys, { store, fetch: api.fetch, timers, now: clock.now });
  if (connect) {
    await gladys.connect();
    await app.ready;
  }
  return { gladys, fake: gladys.fake, app, monitor: app.monitor, api, clock, store, dataDir };
}

/** The device published for a spot id, from the last discovery list. */
export const discovered = (world, id) =>
  world.fake.discoveredDevices.find((device) => device.external_id.endsWith(`:spot:${id}`));

/** Create the device of a spot in Gladys, as the user would. */
export async function create(world, id) {
  const device = discovered(world, id);
  if (!device) {
    throw new Error(`${id} is not in the discovered devices`);
  }
  await world.fake.deviceCreated(device);
  return device;
}

/** External id of one feature of a device. */
export const featureId = (device, key) =>
  device.features.find((feature) => feature.external_id.endsWith(`:${key}`))?.external_id;

/** Run one cycle, `minutes` later. */
export async function tick(world, minutes = 1) {
  world.clock.advance(minutes * 60 * 1000);
  await world.monitor.runCycle();
}

/** Capture the integration's log lines at `level` and above. */
export function captureLogs(t, level = 'info') {
  const previous = process.env.LOG_LEVEL;
  process.env.LOG_LEVEL = level;
  const lines = [];
  const record = (...args) => {
    const text = args.map((arg) => (arg instanceof Error ? arg.message : String(arg))).join(' ');
    const match = /^\[[^\]]+\] \[(\w+)\]/.exec(text);
    lines.push({ level: match ? match[1].toLowerCase() : 'raw', text });
  };
  t.mock.method(console, 'log', record);
  t.mock.method(console, 'error', record);
  t.after(() => {
    process.env.LOG_LEVEL = previous;
  });
  return lines;
}
