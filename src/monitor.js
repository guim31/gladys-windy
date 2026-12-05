// -----------------------------------------------------------------------------
// The heart of the integration: the spots, their Windy forecast, the states
// published to Gladys and the scene triggers.
//
// Requests to Windy: only for the spots whose device exists in Gladys, one
// for the weather (and one for the waves with a wave model) every
// "refresh_hours" (1 to 6 hours), kept in /data so a restart costs nothing.
// The free testing key allows 500 requests a day: 8 spots, weather and waves
// every hour, stay under it. A failure is tried again 15 minutes later; a
// model without data for a spot, 6 hours later; a refused key, never (until
// the configuration changes); the daily quota, after midnight UTC.
//
// Every minute (should_poll: false, the container's own timer): the states of
// the created devices, interpolated between the forecast steps (only the
// changed ones, plus a heartbeat every 12 h), and the scene events whose
// instant fell in the minute.
//
// Calm logs: nothing at info for a normal cycle; a failure that repeats is one
// line, plus one when it is over. Never the key.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { FEATURE_KEYS, buildDevice, deviceName, spotIdOf, spotIds } from './devices.js';
import {
  HOUR,
  MINUTE,
  angleBetween,
  episodes,
  round,
  toFeatureUnit,
  toWindUnit,
  valueAt,
  windOf,
} from './forecast.js';
import {
  ACTION,
  ActionFailure,
  STATUS,
  UNIT_LABELS,
  compass,
  formatDayTime,
  formatSpeed,
  formatTime,
  render,
  sentence,
  windValue,
} from './messages.js';
import {
  WAVE_PARAMETERS,
  WEATHER_PARAMETERS,
  WindyClient,
  parseWaves,
  parseWeather,
} from './windy.js';

const logger = createLogger({ name: 'windy' });

export const TRIGGERS = { WIND_WINDOW: 'wind_window', STRONG_GUSTS: 'strong_gusts' };
// Hours before the start (0 = when it starts), one event per choice: the
// scene filters compare by equality only.
export const WINDOW_OFFSETS = [0, 1, 2, 3, 6, 12, 24];
export const GUST_OFFSETS = [0, 1, 2, 3, 6, 12];
export const WIDGET_KEY = 'spot_forecast';
// Hours of the "Next hours" text.
export const NEXT_HOURS = [3, 6, 9];

export const DEFAULT_TIMINGS = {
  tickMs: MINUTE,
  retryMs: 15 * MINUTE,
  noDataRetryMs: 6 * HOUR,
  heartbeatMs: 12 * HOUR,
  // A tick later than this after the previous one (container stopped) fires
  // nothing for the missed minutes: a stale "window in 1 h" is noise.
  catchUpMs: 15 * MINUTE,
};
// A forecast is asked again a little before its age reaches the interval, so
// the timer minute never pushes it to the next tick.
const EARLY_MS = 2 * MINUTE;
// Steps older than this are dropped from what is kept.
const KEEP_BACK_MS = 6 * HOUR;
// The same event for a window whose start moved less than this between two
// forecasts (or that still overlaps the one sent) is the same window: it is
// not sent twice. Shorter than the 2 hours between two windows of a 1-hour
// model split by one step out of range.
const SAME_EPISODE_MS = 90 * MINUTE;
const MAX_STRING = 1000;

const text = (value) => String(value ?? '').slice(0, MAX_STRING);

/** Next midnight UTC, plus 5 minutes (the quota of a key is daily). */
export const nextQuotaReset = (now) => {
  const date = new Date(now);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1, 0, 5);
};

export class Monitor {
  constructor({ gladys, store, fetch, timers = true, now = Date.now, timings = {} }) {
    this.gladys = gladys;
    // Two files under /data: the forecasts (written when they change) and the
    // few bytes of the trigger memory (every minute).
    this.store = store;
    this.tickStore = store.sibling('windy-tick.json');
    this.dirty = false;
    this.started = false;
    this.api = new WindyClient({ fetch });
    // The "Check the key" action answers before the 30 s of its manifest timeout.
    this.checkApi = new WindyClient({ fetch, timeoutMs: 20000 });
    // Consecutive 429 answers: the second one is the daily quota.
    this.tooMany = 0;
    this.timers = timers;
    this.now = now;
    this.timings = { ...DEFAULT_TIMINGS, ...timings };
    this.config = null;
    this.data = { spots: {}, fired: [], lastTick: null };
    this.nextAttempt = new Map();
    this.failures = new Set();
    this.keyRefused = false;
    this.quotaUntil = 0;
    this.devices = new Map();
    this.timer = null;
    this.cycling = null;
    this.pendingRun = null;
    this.pendingDiscover = false;
    this.stopped = false;
    this.lastStatus = null;
    this.lastWidgetRefresh = 0;
  }

  // --- Lifecycle -----------------------------------------------------------------

  async start(config) {
    this.config = config;
    const [saved, tick] = await Promise.all([this.store.load(), this.tickStore.load()]);
    if (saved.spots && typeof saved.spots === 'object') {
      this.data.spots = saved.spots;
    }
    this.quotaUntil = Number(saved.quotaUntil) || 0;
    if (saved.quotaDaily && this.quotaUntil > this.now()) {
      // Restarted while waiting for the daily quota: the status says it again.
      this.failed('quota', 'Windy: daily quota of the key reached, waiting for midnight UTC');
    }
    if (Array.isArray(tick.fired)) {
      this.data.fired = tick.fired;
    }
    this.data.lastTick = Number(tick.lastTick) || null;
    this.started = true;
    await this.loadDevices();
    await this.runCycle({ discover: true });
    logger.info(
      `Started: ${config.spots.length} spot(s), model ${config.model}` +
        (config.waveModel === 'none' ? '' : ` and ${config.waveModel}`) +
        `, every ${config.refreshHours} h`,
    );
    if (this.timers) {
      this.timer = setInterval(() => {
        this.runCycle().catch((err) => logger.error('Refresh cycle failed', err));
      }, this.timings.tickMs);
      this.timer.unref?.();
    }
  }

  stop() {
    this.stopped = true;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    return (this.cycling ?? Promise.resolve()).then(() =>
      Promise.all([this.store.flush(), this.tickStore.flush()]),
    );
  }

  /** New configuration: the key, the spots, the models or the thresholds may have changed. */
  async reconfigure(config) {
    if (!this.started) {
      await this.start(config);
      return;
    }
    // Any new configuration tries a refused key again (fixed on the Windy side);
    // another key is not out of quota either.
    this.keyRefused = false;
    this.tooMany = 0;
    this.failures.delete('key');
    if (config.apiKey !== this.config.apiKey) {
      this.quotaUntil = 0;
      this.dirty = true;
      this.failures.delete('key');
      this.failures.delete('quota');
    }
    this.config = config;
    this.nextAttempt.clear();
    await this.runCycle({ discover: true });
    this.refreshWidget(true);
    logger.info(`Configuration updated: ${config.spots.length} spot(s)`);
  }

  /** Gladys reconnected (restarted): publish everything again. */
  async resync(config) {
    if (!this.started) {
      await this.start(config);
      return;
    }
    this.config = config;
    await this.loadDevices();
    this.gladys.forgetPublishedStates?.();
    this.lastStatus = null;
    await this.runCycle({ discover: true });
    this.refreshWidget(true);
  }

  async loadDevices() {
    try {
      const devices = await this.gladys.getDevices();
      this.devices = new Map();
      for (const device of devices ?? []) {
        const id = spotIdOf(this.gladys, device.external_id);
        if (id) {
          this.devices.set(id, device);
        }
      }
      this.recovered('devices', 'The devices of Gladys are read again');
    } catch (err) {
      this.failed('devices', `Cannot read the devices of Gladys: ${err.message}`);
    }
  }

  async onDeviceCreated() {
    await this.loadDevices();
    // "Update" in Discovery: the SDK forgets nothing by itself, publish everything.
    this.gladys.forgetPublishedStates?.();
    await this.runCycle();
    this.refreshWidget(true);
  }

  async onDeviceDeleted() {
    await this.loadDevices();
    this.refreshWidget(true);
  }

  /** onPoll fallback (devices are published with should_poll: false). */
  async poll() {
    await this.runCycle();
  }

  // --- Spots ---------------------------------------------------------------------------

  spot(id) {
    return this.config?.spots.find((spot) => spot.id === id) ?? null;
  }

  /** The spots whose device exists in Gladys, in configuration order. */
  created() {
    return (this.config?.spots ?? []).filter((spot) => this.devices.has(spot.id));
  }

  /** The name of a spot as the user named its device in Gladys. */
  nameOf(spot) {
    const device = this.devices.get(spot.id);
    return device?.name || deviceName(spot, this.config.language);
  }

  // --- Requests to Windy -------------------------------------------------------------

  kinds() {
    const kinds = [{ kind: 'weather', model: this.config.model, parameters: WEATHER_PARAMETERS }];
    if (this.config.waveModel !== 'none') {
      kinds.push({ kind: 'waves', model: this.config.waveModel, parameters: WAVE_PARAMETERS });
    }
    return kinds;
  }

  blocked(now) {
    return !this.config.apiKey || this.keyRefused || this.quotaUntil > now;
  }

  async refreshSpot(spot, now) {
    const entry = (this.data.spots[spot.id] ??= {});
    const maxAge = this.config.refreshHours * HOUR - EARLY_MS;
    for (const { kind, model, parameters } of this.kinds()) {
      const known = entry[kind];
      const key = `${kind}:${spot.id}`;
      const due =
        !known ||
        known.model !== model ||
        known.lat !== spot.lat ||
        known.lon !== spot.lon ||
        now - known.at >= maxAge;
      if (!due || (this.nextAttempt.get(key) ?? 0) > now || this.outage || this.blocked(now)) {
        continue;
      }
      this.attempts += 1;
      try {
        const { body, trial } = await this.api.forecast({
          key: this.config.apiKey,
          lat: spot.lat,
          lon: spot.lon,
          model,
          parameters,
        });
        const steps = (kind === 'weather' ? parseWeather(body) : parseWaves(body)).filter(
          (step) => step.at >= now - KEEP_BACK_MS,
        );
        entry[kind] = { at: now, model, lat: spot.lat, lon: spot.lon, trial, steps };
        this.dirty = true;
        this.nextAttempt.delete(key);
        this.recovered(`nodata:${key}`, `${spot.name}: ${model} has a forecast again`);
        this.recovered('quota', 'The quota of the Windy key is available again');
        this.tooMany = 0;
        this.refreshWidget();
      } catch (err) {
        this.handleError(err, key, spot, model, now);
      }
    }
  }

  handleError(err, key, spot, model, now) {
    switch (err.kind) {
      case 'key':
        this.keyRefused = true;
        this.failed('key', 'Windy refuses the API key: check it in the configuration');
        break;
      case 'quota':
        this.tooMany += 1;
        if (err.daily || this.tooMany >= 2) {
          // The daily quota of the key: nothing until it is renewed.
          this.quotaUntil = nextQuotaReset(now);
          this.dirty = true;
          this.failed('quota', `Windy: ${err.message}, waiting for midnight UTC`);
        } else {
          // Perhaps a burst limit: one more try 15 minutes later.
          this.quotaUntil = now + this.timings.retryMs;
          logger.debug(`Windy: ${err.message}, trying again in 15 minutes`);
        }
        break;
      case 'nodata':
      case 'request':
        this.nextAttempt.set(key, now + this.timings.noDataRetryMs);
        this.failed(`nodata:${key}`, `${spot.name}: ${err.message} (model ${model})`);
        break;
      default:
        this.nextAttempt.set(key, now + this.timings.retryMs);
        this.outage = err;
    }
  }

  // --- The cycle ------------------------------------------------------------------------

  /** One refresh: forecasts due, states, scene events. Cycles never overlap. */
  runCycle(options = {}) {
    if (this.cycling) {
      if (options.discover) {
        this.pendingDiscover = true;
      }
      this.pendingRun ??= this.cycling.then(() => {
        this.pendingRun = null;
        return this.runCycle();
      });
      return this.pendingRun;
    }
    this.cycling = this.cycle(options).finally(() => {
      this.cycling = null;
    });
    return this.cycling;
  }

  async cycle({ discover = false } = {}) {
    if (this.stopped || !this.config) {
      return;
    }
    const now = this.now();
    // The events of the minute come from the forecasts already known: a slow
    // Windy never delays them.
    await this.fireEvents(now);
    this.outage = null;
    this.attempts = 0;
    if (this.failures.has('devices')) {
      // getDevices failed at the start: without the devices, nothing is asked.
      await this.loadDevices();
    }
    for (const spot of this.created()) {
      await this.refreshSpot(spot, now);
    }
    if (this.outage) {
      this.failed('windy', `Windy unreachable: ${this.outage.message}`);
    } else if (this.attempts > 0) {
      this.recovered('windy', 'Windy answers again');
    }
    if (discover || this.pendingDiscover) {
      this.pendingDiscover = false;
      await this.publishDiscovered();
    }
    await this.publishStates(now);
    await this.status(now);
    logger.debug(`Refresh cycle: ${this.created().length} spot(s) created`);
    await this.save();
  }

  /** The connection status, sent only when it changes. */
  async status(now) {
    const config = this.config;
    let connected = true;
    let key = null;
    let values;
    if (!config.apiKey) {
      [connected, key] = [false, 'noKey'];
    } else if (this.keyRefused) {
      [connected, key] = [false, 'badKey'];
    } else if (this.quotaUntil > now && this.failures.has('quota')) {
      [connected, key] = [false, 'quota'];
    } else if (this.failures.has('windy')) {
      [connected, key] = [false, 'unreachable'];
    } else if (config.invalidSpots.length > 0) {
      key = 'invalidSpots';
      values = { names: config.invalidSpots.join('; ').slice(0, 80) };
    } else if (config.spots.length === 0) {
      key = 'noSpots';
    } else if (this.noDataSpots().length > 0) {
      key = 'noData';
      values = { names: this.noDataSpots().join(', ').slice(0, 80) };
    } else if (this.trialKnown()) {
      key = 'trial';
    }
    const signature = JSON.stringify([connected, key, values]);
    if (signature === this.lastStatus) {
      return;
    }
    this.lastStatus = signature;
    try {
      await this.gladys.setConnectionStatus(
        connected,
        key ? render(STATUS, key, values) : undefined,
      );
    } catch (err) {
      this.lastStatus = null;
      logger.debug(`Cannot set the connection status: ${err.message}`);
    }
  }

  /** The created spots a model has no forecast for (or refuses). */
  noDataSpots() {
    return this.created()
      .filter((spot) =>
        this.kinds().some(({ kind }) => this.failures.has(`nodata:${kind}:${spot.id}`)),
      )
      .map((spot) => spot.name);
  }

  /** Whether the forecasts known come from a testing key. */
  trialKnown() {
    return this.created().some((spot) => this.data.spots[spot.id]?.weather?.trial);
  }

  save() {
    const writes = [this.tickStore.save({ lastTick: this.data.lastTick, fired: this.data.fired })];
    if (this.dirty) {
      this.dirty = false;
      writes.push(
        this.store.save({
          spots: this.data.spots,
          quotaUntil: this.quotaUntil,
          quotaDaily: this.failures.has('quota'),
        }),
      );
    }
    return Promise.all(writes);
  }

  /** The discovery list: one device per spot. */
  async publishDiscovered() {
    const devices = this.config.spots.map((spot) =>
      buildDevice(this.gladys, spot, {
        language: this.config.language,
        windUnit: this.config.windUnit,
        model: this.config.model,
        waveModel: this.config.waveModel,
      }),
    );
    try {
      await this.gladys.publishDiscoveredDevices(devices);
    } catch (err) {
      logger.warn(`Cannot publish the discovered devices: ${err.message}`);
    }
  }

  // --- What is known of a spot --------------------------------------------------------

  /** The forecast of a spot (only the kinds of the current models). */
  forecastOf(id) {
    const entry = this.data.spots[id] ?? {};
    const weather = entry.weather?.model === this.config.model ? entry.weather : null;
    const waves =
      this.config.waveModel !== 'none' && entry.waves?.model === this.config.waveModel
        ? entry.waves
        : null;
    return { weather, waves };
  }

  /** Whether a step meets the wind window of a spot. */
  inWindow(spot, step) {
    const wind = windOf(step);
    if (wind.speed === null) {
      return false;
    }
    const speed = toWindUnit(wind.speed, this.config.windUnit);
    if (speed < this.config.windMin || speed > this.config.windMax) {
      return false;
    }
    return (
      spot.direction === null ||
      angleBetween(wind.direction, spot.direction) <= this.config.tolerance
    );
  }

  /** Whether the gusts of a step reach the alert level (0 = off). */
  gusty(step) {
    const gust = windOf(step).gust;
    return (
      this.config.gustAlert > 0 &&
      gust !== null &&
      toWindUnit(gust, this.config.windUnit) >= this.config.gustAlert
    );
  }

  /** Wind windows of a spot, with their summary: mean wind, strongest gust, first direction. */
  windows(spot, from) {
    const steps = this.forecastOf(spot.id).weather?.steps ?? [];
    return episodes(steps, (step) => this.inWindow(spot, step), from).map((episode) => {
      const winds = episode.steps.map(windOf);
      const gusts = winds.map((w) => w.gust).filter((g) => g !== null);
      return {
        ...episode,
        wind: winds.reduce((sum, w) => sum + w.speed, 0) / winds.length,
        gust: gusts.length > 0 ? Math.max(...gusts) : null,
        direction: winds[0].direction,
      };
    });
  }

  gustEpisodes(spot, from) {
    const steps = this.forecastOf(spot.id).weather?.steps ?? [];
    return episodes(steps, (step) => this.gusty(step), from).map((episode) => ({
      ...episode,
      gust: Math.max(...episode.steps.map((step) => windOf(step).gust)),
    }));
  }

  view(id, now = this.now()) {
    const spot = this.spot(id);
    const { weather, waves } = this.forecastOf(id);
    const current = windOf(valueAt(weather?.steps, now));
    const wave = valueAt(waves?.steps, now);
    return {
      spot,
      weather,
      waves,
      current,
      wave,
      nextWindow: spot ? (this.windows(spot, now)[0] ?? null) : null,
      nextGusts: spot ? (this.gustEpisodes(spot, now)[0] ?? null) : null,
    };
  }

  /** "15:00 18 km/h NW · 18:00 22 km/h W · 21:00 12 km/h NW", or null. */
  nextHours(steps, now) {
    const language = this.config.language;
    const hour = Math.floor(now / HOUR) * HOUR;
    const parts = [];
    for (const ahead of NEXT_HOURS) {
      const at = hour + ahead * HOUR;
      const wind = windOf(valueAt(steps, at));
      if (wind.speed === null) {
        return null;
      }
      parts.push(
        sentence('hourly', language, {
          time: formatTime(at, language),
          wind: formatSpeed(wind.speed, this.config.windUnit, language),
          direction: compass(wind.direction, language),
        }),
      );
    }
    return parts.join(' · ');
  }

  // --- States ------------------------------------------------------------------------------

  /** The states of a created spot, in the units of its features as created. */
  statesOf(spot, now) {
    const device = this.devices.get(spot.id);
    const ids = spotIds(this.gladys, spot.id);
    const units = new Map((device?.features ?? []).map((f) => [f.external_id, f.unit]));
    const { weather, waves } = this.forecastOf(spot.id);
    const wind = windOf(valueAt(weather?.steps, now));
    const wave = valueAt(waves?.steps, now);
    const states = [];
    const number = (key, value) => {
      if (units.has(ids[key]) && value !== null && value !== undefined && Number.isFinite(value)) {
        states.push({ device_feature_external_id: ids[key], state: value });
      }
    };
    const speed = (key, ms) =>
      number(key, ms === null ? null : round(toFeatureUnit(ms, units.get(ids[key])), 1));
    speed(FEATURE_KEYS.WIND, wind.speed);
    speed(FEATURE_KEYS.GUST, wind.gust);
    number(
      FEATURE_KEYS.WIND_DIRECTION,
      wind.direction === null ? null : Math.round(wind.direction) % 360,
    );
    number(FEATURE_KEYS.TEMPERATURE, wind.temperature === null ? null : round(wind.temperature, 1));
    const next = weather ? this.nextHours(weather.steps, now) : null;
    if (units.has(ids.next_hours) && next) {
      states.push({ device_feature_external_id: ids.next_hours, text: next });
    }
    if (wave) {
      number(FEATURE_KEYS.WAVE_HEIGHT, wave.waveHeight === null ? null : round(wave.waveHeight, 1));
      number(FEATURE_KEYS.WAVE_PERIOD, wave.wavePeriod === null ? null : round(wave.wavePeriod, 1));
      number(
        FEATURE_KEYS.WAVE_DIRECTION,
        wave.waveDirection === null ? null : Math.round(wave.waveDirection) % 360,
      );
    }
    return states;
  }

  async publishStates(now) {
    const states = this.created().flatMap((spot) => this.statesOf(spot, now));
    if (states.length === 0) {
      return;
    }
    try {
      await this.gladys.publishChangedStates(states, { heartbeat: this.timings.heartbeatMs });
      this.recovered('publish', 'Publishing the states works again');
    } catch (err) {
      this.failed('publish', `Publishing the states failed: ${err.message}`);
    }
  }

  // --- Scene events ---------------------------------------------------------------------------

  /** The variables shared by the window events and the scene action. */
  windowData(spot, window, language) {
    const unit = this.config.windUnit;
    return {
      spot: spotIds(this.gladys, spot.id).device,
      spot_name: text(spot.name),
      start_time: formatTime(window.start, language),
      start_datetime: new Date(window.start).toISOString(),
      end_time: formatTime(window.end, language),
      wind: windValue(window.wind, unit),
      gust: window.gust === null ? -1 : windValue(window.gust, unit),
      direction: Math.round(window.direction) % 360,
      direction_name: compass(window.direction, language),
      unit: UNIT_LABELS[language][unit],
    };
  }

  windowValues(spot, window, language, offset) {
    const unit = this.config.windUnit;
    return {
      spot: spot.name,
      hours: offset,
      time: formatTime(window.start, language),
      day: formatDayTime(window.start, language),
      end: formatTime(window.end, language),
      wind: formatSpeed(window.wind, unit, language),
      gust: window.gust === null ? '?' : formatSpeed(window.gust, unit, language),
      direction: compass(window.direction, language),
    };
  }

  /** Every scene event of a spot whose instant is in (from, to]. */
  eventsBetween(spot, from, to) {
    const language = this.config.language;
    const unit = this.config.windUnit;
    const events = [];
    const inWindow = (at) => at > from && at <= to;
    for (const window of this.windows(spot, from - 25 * HOUR)) {
      if (window.ongoing) {
        continue;
      }
      for (const offset of WINDOW_OFFSETS) {
        const at = window.start - offset * HOUR;
        if (inWindow(at)) {
          const values = this.windowValues(spot, window, language, offset);
          events.push({
            key: TRIGGERS.WIND_WINDOW,
            at,
            start: window.start,
            end: window.end,
            offset,
            spotId: spot.id,
            data: {
              ...this.windowData(spot, window, language),
              hours_before: String(offset),
              summary: text(sentence(offset === 0 ? 'windowNow' : 'windowIn', language, values)),
            },
          });
        }
      }
    }
    for (const episode of this.gustEpisodes(spot, from - 13 * HOUR)) {
      if (episode.ongoing) {
        continue;
      }
      for (const offset of GUST_OFFSETS) {
        const at = episode.start - offset * HOUR;
        if (inWindow(at)) {
          const values = {
            spot: spot.name,
            hours: offset,
            time: formatTime(episode.start, language),
            gust: formatSpeed(episode.gust, unit, language),
          };
          events.push({
            key: TRIGGERS.STRONG_GUSTS,
            at,
            start: episode.start,
            end: episode.end,
            offset,
            spotId: spot.id,
            data: {
              spot: spotIds(this.gladys, spot.id).device,
              spot_name: text(spot.name),
              hours_before: String(offset),
              start_time: formatTime(episode.start, language),
              start_datetime: new Date(episode.start).toISOString(),
              gust: windValue(episode.gust, unit),
              unit: UNIT_LABELS[language][unit],
              summary: text(sentence(offset === 0 ? 'gustsNow' : 'gustsIn', language, values)),
            },
          });
        }
      }
    }
    return events;
  }

  /** Whether the same event was sent for this episode (its start may move a little). */
  alreadyFired(event) {
    return this.data.fired.some(
      (fired) =>
        fired.key === event.key &&
        fired.spot === event.spotId &&
        fired.offset === event.offset &&
        // The same episode moved by the next forecast: it overlaps the one
        // sent, or starts close to it. Two windows apart are two episodes.
        ((event.start < (fired.end ?? fired.start) && event.end > fired.start) ||
          Math.abs(fired.start - event.start) < SAME_EPISODE_MS),
    );
  }

  async fireEvents(now) {
    const last = this.data.lastTick;
    const from = last !== null && now - last <= this.timings.catchUpMs && last < now ? last : now;
    if (from < now) {
      const events = this.created()
        .flatMap((spot) => this.eventsBetween(spot, from, now))
        .sort((a, b) => a.at - b.at);
      for (const event of events) {
        if (this.alreadyFired(event)) {
          continue;
        }
        this.data.fired.push({
          key: event.key,
          spot: event.spotId,
          offset: event.offset,
          start: event.start,
          end: event.end,
        });
        try {
          await this.gladys.publishSceneEvent(event.key, event.data);
          logger.debug(`Scene event ${event.key}: ${event.data.summary}`);
        } catch (err) {
          logger.warn(`Cannot send the scene event ${event.key}: ${err.message}`);
        }
      }
      // Two days of memory are enough: a window is at most 24 h ahead.
      this.data.fired = this.data.fired.filter((fired) => fired.start > now - 2 * 24 * HOUR);
    }
    if (last === null || now > last) {
      this.data.lastTick = now;
    }
  }

  // --- Scene action and user action ---------------------------------------------------------

  /** Outputs of the `get_next_window` scene action. */
  nextWindowOutputs(externalId) {
    const language = this.config.language;
    const id = spotIdOf(this.gladys, externalId);
    const spot = id && this.devices.has(id) ? this.spot(id) : null;
    if (!spot) {
      throw new ActionFailure(render(ACTION, 'unknownSpot'));
    }
    const now = this.now();
    const name = { spot: this.nameOf(spot) };
    if (!this.forecastOf(id).weather) {
      throw new ActionFailure(render(ACTION, 'noForecast', name));
    }
    const window = this.windows(spot, now)[0];
    if (!window) {
      throw new ActionFailure(render(ACTION, 'noWindow', name));
    }
    const data = this.windowData(spot, window, language);
    return {
      spot_name: data.spot_name,
      start_time: data.start_time,
      start_datetime: data.start_datetime,
      end_time: data.end_time,
      hours_until: Math.max(0, round((window.start - now) / HOUR, 1)),
      wind: data.wind,
      gust: data.gust,
      direction: data.direction,
      direction_name: data.direction_name,
      unit: data.unit,
      // A window going on: its start is only the first known step.
      summary: text(
        sentence(
          window.start <= now ? 'windowNow' : 'nextWindow',
          language,
          this.windowValues(spot, window, language, 0),
        ),
      ),
    };
  }

  /** The "Check the key" action: one weather request for the first spot. */
  async checkKey() {
    const config = this.config;
    if (!config?.apiKey) {
      throw new ActionFailure(render(ACTION, 'noKey'));
    }
    const spot = config.spots[0];
    if (!spot) {
      throw new ActionFailure(render(ACTION, 'noSpots'));
    }
    const values = { spot: spot.name, model: config.model };
    try {
      const { trial } = await this.checkApi.forecast({
        key: config.apiKey,
        lat: spot.lat,
        lon: spot.lon,
        model: config.model,
        parameters: WEATHER_PARAMETERS,
      });
      this.keyRefused = false;
      this.tooMany = 0;
      this.failures.delete('key');
      if (this.quotaUntil) {
        this.quotaUntil = 0;
        this.dirty = true;
        this.recovered('quota', 'The quota of the Windy key is available again');
      }
      this.runCycle().catch((err) => logger.error('Refresh cycle failed', err));
      return render(ACTION, trial ? 'keyOkTrial' : 'keyOk', values);
    } catch (err) {
      if (err.kind === 'key') {
        this.keyRefused = true;
        throw new ActionFailure(render(ACTION, 'badKey'));
      }
      if (err.kind === 'quota') {
        throw new ActionFailure(render(ACTION, 'quota'));
      }
      if (err.kind === 'nodata' || err.kind === 'request') {
        throw new ActionFailure(render(ACTION, 'nodata', values));
      }
      throw new ActionFailure(render(ACTION, 'failed', { error: err.message }));
    }
  }

  // --- Widget, logs ----------------------------------------------------------------------------

  /** Nudges the dashboards; at most every 10 s (the core drops the others). */
  refreshWidget(force = false) {
    const now = this.now();
    if (this.stopped || (!force && now - this.lastWidgetRefresh < 10000)) {
      return;
    }
    this.lastWidgetRefresh = now;
    try {
      this.gladys.requestWidgetRefresh(WIDGET_KEY);
    } catch (err) {
      logger.debug(`Widget refresh: ${err.message}`);
    }
  }

  /** Logs a failure once; true the first time. */
  failed(key, message) {
    if (this.failures.has(key)) {
      logger.debug(message);
      return false;
    }
    this.failures.add(key);
    logger.warn(message);
    return true;
  }

  /** Logs the end of a failure; true when there was one. */
  recovered(key, message) {
    if (!this.failures.delete(key)) {
      return false;
    }
    logger.info(message);
    return true;
  }
}
