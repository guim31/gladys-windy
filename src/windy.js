// -----------------------------------------------------------------------------
// The Windy Point Forecast API v2 (https://api.windy.com/point-forecast/docs):
// one POST per spot and model, the key in the JSON body (never in a URL, never
// logged). The answer holds parallel arrays: `ts` (UTC milliseconds) and one
// array per "parameter-level" (`wind_u-surface`...), with their `units`.
//
// Answers met (the error ones recorded on 05/12/2026, test/fixtures/windy):
//   200  the forecast; a testing key adds `warning` (randomly shuffled data)
//   204  the model has none of the parameters asked (waves of a weather model)
//   400  `{ message: "Invalid API key" }`, or the validation messages
//   429  too many requests (the daily quota of the key)
//   500  "unexpected error" of their back ends
// -----------------------------------------------------------------------------

export const ENDPOINT = 'https://api.windy.com/api/point-forecast/v2';
export const USER_AGENT =
  'gladys-windy (Gladys Assistant integration; +https://github.com/guim31/gladys-windy)';

export const WEATHER_PARAMETERS = ['wind', 'windGust', 'temp'];
export const WAVE_PARAMETERS = ['waves'];

/** What went wrong, for the caller: `kind` decides the retry. */
export class WindyError extends Error {
  /**
   * @param {'key'|'quota'|'nodata'|'request'|'outage'} kind
   * @param {string} message never holds the key
   * @param {number|null} status
   */
  constructor(kind, message, status = null) {
    super(message);
    this.name = 'WindyError';
    this.kind = kind;
    this.status = status;
  }
}

const QUOTA = /quota|limit|too many/i;

/** The message of an error body: a string, or the list of validation messages. */
function apiMessage(text) {
  try {
    const message = JSON.parse(text)?.message;
    return Array.isArray(message) ? message.join('; ') : typeof message === 'string' ? message : '';
  } catch {
    return '';
  }
}

// Units of the answer, in the documented notation ("m*s-1", "K"...). An unknown
// unit is refused rather than published wrong.
const SPEED = { 'm*s-1': 1, 'm/s': 1, 'km*h-1': 1 / 3.6, 'km/h': 1 / 3.6, kt: 1 / 1.943844 };
const TEMPERATURE = {
  K: (v) => v - 273.15,
  C: (v) => v,
  '°C': (v) => v,
  F: (v) => ((v - 32) * 5) / 9,
};
const LENGTH = { m: 1, ft: 0.3048 };
const TIME = { s: 1 };

function converter(table, unit, fallback, name) {
  const key = unit ?? fallback;
  const entry = table[key];
  if (entry === undefined) {
    throw new WindyError('request', `unknown unit "${key}" for ${name}`);
  }
  return typeof entry === 'function' ? entry : (value) => value * entry;
}

function series(body, key, convert, length) {
  const values = body[key];
  if (!Array.isArray(values)) {
    return new Array(length).fill(null);
  }
  return Array.from({ length }, (_, i) => (Number.isFinite(values[i]) ? convert(values[i]) : null));
}

/** The weather steps of an answer: `{ at, u, v, gust, temperature }` in m/s and °C. */
export function parseWeather(body) {
  const ts = Array.isArray(body?.ts) ? body.ts : [];
  const units = body?.units ?? {};
  const speed = converter(SPEED, units['wind_u-surface'], 'm*s-1', 'wind');
  const gust = converter(SPEED, units['gust-surface'], 'm*s-1', 'gusts');
  const temp = converter(TEMPERATURE, units['temp-surface'], 'K', 'temperature');
  const u = series(body, 'wind_u-surface', speed, ts.length);
  const v = series(body, 'wind_v-surface', speed, ts.length);
  const g = series(body, 'gust-surface', gust, ts.length);
  const t = series(body, 'temp-surface', temp, ts.length);
  return ts
    .map((at, i) => ({ at, u: u[i], v: v[i], gust: g[i], temperature: t[i] }))
    .filter((step) => Number.isFinite(step.at));
}

/** The wave steps of an answer: `{ at, waveHeight, wavePeriod, waveDirection }` (m, s, degrees). */
export function parseWaves(body) {
  const ts = Array.isArray(body?.ts) ? body.ts : [];
  const units = body?.units ?? {};
  const height = converter(LENGTH, units['waves_height-surface'], 'm', 'wave height');
  const period = converter(TIME, units['waves_period-surface'], 's', 'wave period');
  const h = series(body, 'waves_height-surface', height, ts.length);
  const p = series(body, 'waves_period-surface', period, ts.length);
  const d = series(
    body,
    'waves_direction-surface',
    (value) => ((value % 360) + 360) % 360,
    ts.length,
  );
  return ts
    .map((at, i) => ({ at, waveHeight: h[i], wavePeriod: p[i], waveDirection: d[i] }))
    .filter((step) => Number.isFinite(step.at));
}

export class WindyClient {
  /**
   * @param {object} options
   * @param {Function} [options.fetch]
   * @param {number} [options.timeoutMs]
   */
  constructor({ fetch: fetchImpl = globalThis.fetch, timeoutMs = 30000 } = {}) {
    this.fetch = fetchImpl;
    this.timeoutMs = timeoutMs;
  }

  /**
   * One forecast.
   * @returns {Promise<{ body: object, trial: boolean }>}
   */
  async forecast({ key, lat, lon, model, parameters }) {
    let response;
    try {
      response = await this.fetch(ENDPOINT, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'User-Agent': USER_AGENT,
        },
        body: JSON.stringify({ lat, lon, model, parameters, levels: ['surface'], key }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      const reason =
        err?.name === 'TimeoutError' ? `no answer in ${this.timeoutMs / 1000} s` : err.message;
      throw new WindyError('outage', `api.windy.com: ${reason}`);
    }
    const text = await response.text();
    const status = response.status;
    if (status === 204 || (status === 200 && text.trim() === '')) {
      throw new WindyError(
        'nodata',
        `${model} has no forecast of ${parameters.join(', ')} here`,
        204,
      );
    }
    if (status !== 200) {
      const message = apiMessage(text);
      if (/invalid api key/i.test(message) || status === 401 || status === 403) {
        throw new WindyError('key', 'the API key is refused', status);
      }
      if (status === 429 || QUOTA.test(message)) {
        const error = new WindyError('quota', `too many requests (HTTP ${status})`, status);
        // The daily quota, or only a burst limit: told apart by the message.
        error.daily = /day|daily|quota/i.test(message);
        throw error;
      }
      if (status === 400) {
        throw new WindyError(
          'request',
          `HTTP 400: ${message || 'bad request'}`.slice(0, 300),
          status,
        );
      }
      throw new WindyError('outage', `api.windy.com: HTTP ${status}`, status);
    }
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      throw new WindyError('outage', 'api.windy.com: the answer is not JSON', status);
    }
    if (!Array.isArray(body?.ts)) {
      throw new WindyError('outage', 'api.windy.com: the answer has no timestamps', status);
    }
    return { body, trial: typeof body.warning === 'string' && body.warning.length > 0 };
  }
}
