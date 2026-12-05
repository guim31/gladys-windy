// -----------------------------------------------------------------------------
// The Gladys devices: one per spot, named "Windy <spot>".
//
// Features (couples checked against the Gladys front, see
// test/gladys-rules.test.js):
//   - wind            speed-sensor/decimal: mean wind now
//   - gust            speed-sensor/decimal: gusts now
//   - wind_direction  angle-sensor/integer, degrees the wind comes from
//   - temperature     temperature-sensor/decimal, °C
//   - next_hours      text: the wind in 3, 6 and 9 hours
//   with a wave model:
//   - wave_height     level-sensor/liquid-depth, m (significant height)
//   - wave_period     duration/decimal, s
//   - wave_direction  angle-sensor/integer, degrees the waves come from
// Speeds are in km/h, or m/s when the wind unit is m/s (Gladys has no knot
// unit). "Now" is interpolated between the forecast steps.
//
// Published with should_poll: false: the container refreshes the states every
// minute itself (src/monitor.js). The platform id is the position rounded to
// 2 decimals, as Windy rounds it ("43.48_-1.56"): never the name.
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES as C,
  DEVICE_FEATURE_TYPES as TYPES,
  DEVICE_FEATURE_UNITS as UNITS,
} from '@gladysassistant/integration-sdk';
import { sentence } from './messages.js';

export const DEVICE_TYPE = 'spot';
export const FEATURE_KEYS = {
  WIND: 'wind',
  GUST: 'gust',
  WIND_DIRECTION: 'wind_direction',
  TEMPERATURE: 'temperature',
  NEXT_HOURS: 'next_hours',
  WAVE_HEIGHT: 'wave_height',
  WAVE_PERIOD: 'wave_period',
  WAVE_DIRECTION: 'wave_direction',
};

export const NAMES = {
  en: {
    wind: 'Wind',
    gust: 'Gusts',
    wind_direction: 'Wind direction',
    temperature: 'Temperature',
    next_hours: 'Next hours',
    wave_height: 'Wave height',
    wave_period: 'Wave period',
    wave_direction: 'Wave direction',
  },
  fr: {
    wind: 'Vent',
    gust: 'Rafales',
    wind_direction: 'Direction du vent',
    temperature: 'Température',
    next_hours: 'Prochaines heures',
    wave_height: 'Hauteur des vagues',
    wave_period: 'Période des vagues',
    wave_direction: 'Direction des vagues',
  },
  de: {
    wind: 'Wind',
    gust: 'Böen',
    wind_direction: 'Windrichtung',
    temperature: 'Temperatur',
    next_hours: 'Nächste Stunden',
    wave_height: 'Wellenhöhe',
    wave_period: 'Wellenperiode',
    wave_direction: 'Wellenrichtung',
  },
  es: {
    wind: 'Viento',
    gust: 'Rachas',
    wind_direction: 'Dirección del viento',
    temperature: 'Temperatura',
    next_hours: 'Próximas horas',
    wave_height: 'Altura de las olas',
    wave_period: 'Periodo de las olas',
    wave_direction: 'Dirección de las olas',
  },
};

/** External ids of a spot device and of its features. */
export function spotIds(gladys, id) {
  const ids = gladys.externalIds(DEVICE_TYPE, id);
  return {
    device: ids.device,
    ...Object.fromEntries(Object.values(FEATURE_KEYS).map((key) => [key, ids.feature(key)])),
  };
}

/** The spot id of a device or feature external id (null if not a spot). */
export function spotIdOf(gladys, externalId) {
  const prefix = gladys.externalIds(DEVICE_TYPE, '').device;
  if (typeof externalId !== 'string' || !externalId.startsWith(prefix)) {
    return null;
  }
  return externalId.slice(prefix.length).split(':')[0] || null;
}

/** "Windy Biarritz". */
export const deviceName = (spot, language) => sentence('deviceName', language, { spot: spot.name });

const sensor = (name, externalId, category, type, extra) => ({
  name,
  external_id: externalId,
  category,
  type,
  read_only: true,
  has_feedback: false,
  ...extra,
});

/**
 * The discovery payload of a spot.
 * @param {object} gladys
 * @param {{ id, name, lat, lon, direction }} spot see src/config.js parseSpots
 * @param {{ language: string, windUnit: string, model: string, waveModel: string }} options
 */
export function buildDevice(
  gladys,
  spot,
  { language = 'fr', windUnit = 'kmh', model = 'gfs', waveModel = 'none' } = {},
) {
  const ids = spotIds(gladys, spot.id);
  const names = NAMES[language] ?? NAMES.fr;
  const ms = windUnit === 'ms';
  const speed = (key, keepHistory) =>
    sensor(names[key], ids[key], C.SPEED_SENSOR, TYPES.SPEED_SENSOR.DECIMAL, {
      unit: ms ? UNITS.METER_PER_SECOND : UNITS.KILOMETER_PER_HOUR,
      keep_history: keepHistory,
      min: 0,
      // About 70 m/s: beyond the strongest gusts a model forecasts.
      max: ms ? 70 : 250,
    });
  const angle = (key) =>
    sensor(names[key], ids[key], C.ANGLE_SENSOR, TYPES.SENSOR.INTEGER, {
      unit: UNITS.DEGREE,
      keep_history: true,
      min: 0,
      max: 360,
    });
  const features = [
    speed(FEATURE_KEYS.WIND, true),
    speed(FEATURE_KEYS.GUST, true),
    angle(FEATURE_KEYS.WIND_DIRECTION),
    sensor(names.temperature, ids.temperature, C.TEMPERATURE_SENSOR, TYPES.SENSOR.DECIMAL, {
      unit: UNITS.CELSIUS,
      keep_history: true,
      min: -60,
      max: 60,
    }),
    sensor(names.next_hours, ids.next_hours, C.TEXT, TYPES.TEXT.TEXT, {
      keep_history: false,
      min: 0,
      max: 0,
    }),
  ];
  if (waveModel !== 'none') {
    features.push(
      sensor(names.wave_height, ids.wave_height, C.LEVEL_SENSOR, TYPES.LEVEL_SENSOR.LIQUID_DEPTH, {
        unit: UNITS.M,
        keep_history: true,
        min: 0,
        max: 30,
      }),
      sensor(names.wave_period, ids.wave_period, C.DURATION, TYPES.DURATION.DECIMAL, {
        unit: UNITS.SECONDS,
        keep_history: true,
        min: 0,
        max: 30,
      }),
      angle(FEATURE_KEYS.WAVE_DIRECTION),
    );
  }
  const params = [
    { name: 'LATITUDE', value: String(spot.lat) },
    { name: 'LONGITUDE', value: String(spot.lon) },
    { name: 'MODEL', value: model },
  ];
  if (waveModel !== 'none') {
    params.push({ name: 'WAVE_MODEL', value: waveModel });
  }
  if (spot.direction !== null) {
    params.push({ name: 'IDEAL_DIRECTION', value: String(spot.direction) });
  }
  return {
    name: deviceName(spot, language),
    external_id: ids.device,
    model: `Windy Point Forecast · ${model}`,
    should_poll: false,
    params,
    features,
  };
}
