// -----------------------------------------------------------------------------
// Integration configuration: defaults (they mirror the `default` values of the
// manifest `config_schema`, see test/manifest.test.js) and normalization, so
// the rest of the code never deals with strings, blanks or `undefined`.
// -----------------------------------------------------------------------------

export const LANGUAGES = ['en', 'fr', 'de', 'es'];

// Weather models of the Point Forecast API. The free "testing" key only
// serves gfs, iconEu, arome and the NAM models (api.windy.com/point-forecast/pricing).
export const MODELS = [
  'gfs',
  'iconEu',
  'arome',
  'namConus',
  'namHawaii',
  'namAlaska',
  'icon',
  'iconD2',
  'aromeFrance',
  'hrrrConus',
  'canHrdps',
];
// Wave models; `none` asks nothing (a lake, or to save the quota). The free key
// only serves gfsWave.
export const WAVE_MODELS = ['none', 'gfsWave', 'iconWave', 'iconEuWave', 'canRdwpsWave'];

// Unit of the wind in the texts, the widget and the thresholds. Gladys has no
// knot unit: in knots, the speed features are in km/h.
export const WIND_UNITS = ['kmh', 'kt', 'ms'];

// Hours between two forecasts of a spot: one request per spot (plus one for the
// waves) per refresh. The models are computed every 1 to 6 hours.
export const REFRESH_HOURS = ['1', '2', '3', '6'];

// Half-width of the wind sector around the ideal direction of a spot, degrees.
export const TOLERANCES = ['30', '45', '60', '90'];

// Upper bound of the spots: 8 spots, weather and waves every hour, is 384
// requests a day, under the 500 of the free key.
export const MAX_SPOTS = 8;

export const DEFAULT_CONFIG = {
  api_key: '',
  spots: '',
  model: 'gfs',
  wave_model: 'none',
  refresh_hours: '3',
  wind_unit: 'kmh',
  wind_min: 20,
  wind_max: 45,
  direction_tolerance: '45',
  gust_alert: 60,
  language: 'fr',
};

// Compass points, the English and the French letters (O = ouest).
const POINTS = [
  'N',
  'NNE',
  'NE',
  'ENE',
  'E',
  'ESE',
  'SE',
  'SSE',
  'S',
  'SSW',
  'SW',
  'WSW',
  'W',
  'WNW',
  'NW',
  'NNW',
];

/** A direction typed by a user: degrees ("270") or a compass point ("WSW", "OSO"). */
export function parseDirection(text) {
  const value = String(text ?? '')
    .trim()
    .toUpperCase();
  if (value === '') {
    return null;
  }
  if (/^\d{1,3}(\.\d+)?°?$/.test(value)) {
    const degrees = Number(value.replace('°', ''));
    return degrees <= 360 ? degrees % 360 : null;
  }
  const index = POINTS.indexOf(value.replace(/O/g, 'W'));
  return index === -1 ? null : index * 22.5;
}

/** A decimal typed by a user: "43.48", "-1,56". Null when not a number. */
export function parseDecimal(text) {
  const raw = String(text ?? '').trim();
  const value = Number(raw.replace(',', '.'));
  return raw !== '' && Number.isFinite(value) ? value : null;
}

/**
 * The "Spots" field: `Name: latitude, longitude[, direction]`, spots
 * separated by ";" or new lines. Coordinates use a dot as decimal separator.
 * @returns {{ spots: Array<{ id, name, lat, lon, direction }>, invalid: string[] }}
 */
export function parseSpots(text) {
  const spots = [];
  const invalid = [];
  const seen = new Set();
  for (const raw of String(text ?? '').split(/[;\n]+/)) {
    const entry = raw.trim();
    if (!entry) {
      continue;
    }
    const match = /^(.+?)\s*[:=]\s*([^,]+),([^,]+)(?:,(.+))?$/.exec(entry);
    const lat = match ? parseDecimal(match[2]) : null;
    const lon = match ? parseDecimal(match[3]) : null;
    const direction = match?.[4] === undefined ? null : parseDirection(match[4]);
    if (
      !match ||
      lat === null ||
      lon === null ||
      Math.abs(lat) > 90 ||
      Math.abs(lon) > 180 ||
      (match[4] !== undefined && direction === null)
    ) {
      invalid.push(entry);
      continue;
    }
    // Windy rounds the coordinates to 2 decimals (about 1 km): the rounded
    // position is the identity of the spot, never its name.
    const id = `${lat.toFixed(2)}_${lon.toFixed(2)}`;
    if (seen.has(id)) {
      continue;
    }
    seen.add(id);
    if (spots.length >= MAX_SPOTS) {
      // Beyond the limit: said in the status, never silently dropped.
      invalid.push(`${entry} (> ${MAX_SPOTS})`);
    } else {
      spots.push({
        id,
        name: match[1].slice(0, 40),
        lat: Number(lat.toFixed(2)),
        lon: Number(lon.toFixed(2)),
        direction,
      });
    }
  }
  return { spots, invalid };
}

const integer = (value, fallback) => {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : fallback;
};
const oneOf = (list, value, fallback) => (list.includes(value) ? value : fallback);

/**
 * @param {Record<string, unknown>} raw the configuration returned by the SDK
 */
export function normalizeConfig(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const { spots, invalid } = parseSpots(source.spots);
  const windMin = integer(source.wind_min, DEFAULT_CONFIG.wind_min);
  const windMax = integer(source.wind_max, DEFAULT_CONFIG.wind_max);
  return {
    apiKey: String(source.api_key ?? '').trim(),
    spots,
    invalidSpots: invalid,
    model: oneOf(MODELS, source.model, DEFAULT_CONFIG.model),
    waveModel: oneOf(WAVE_MODELS, source.wave_model, DEFAULT_CONFIG.wave_model),
    refreshHours: Number(
      oneOf(REFRESH_HOURS, String(source.refresh_hours), DEFAULT_CONFIG.refresh_hours),
    ),
    windUnit: oneOf(WIND_UNITS, source.wind_unit, DEFAULT_CONFIG.wind_unit),
    // A maximum of 0 means "no maximum".
    windMin,
    windMax: windMax === 0 ? Infinity : Math.max(windMax, windMin),
    tolerance: Number(
      oneOf(TOLERANCES, String(source.direction_tolerance), DEFAULT_CONFIG.direction_tolerance),
    ),
    // 0 turns the gust trigger off.
    gustAlert: integer(source.gust_alert, DEFAULT_CONFIG.gust_alert),
    language: oneOf(LANGUAGES, source.language, DEFAULT_CONFIG.language),
  };
}
