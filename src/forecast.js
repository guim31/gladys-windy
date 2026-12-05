// -----------------------------------------------------------------------------
// Pure forecast arithmetic: wind speed and direction from the u/v vector that
// Windy returns, the value at a given instant between two forecast steps, the
// unit conversions, and the "episodes" (runs of steps that meet a condition:
// a wind window, strong gusts) the scene triggers fire on.
// -----------------------------------------------------------------------------

export const MINUTE = 60 * 1000;
export const HOUR = 60 * MINUTE;

const KMH_PER_MS = 3.6;
const KT_PER_MS = 1.943844;

/** Wind speed, m/s, from the u (towards east) and v (towards north) components. */
export const speedOf = (u, v) => Math.hypot(u, v);

/**
 * The direction the wind comes FROM, degrees clockwise from north (0 = north,
 * 270 = west): the opposite of the u/v vector.
 */
export function directionOf(u, v) {
  if (u === 0 && v === 0) {
    return 0;
  }
  return ((((Math.atan2(-u, -v) * 180) / Math.PI) % 360) + 360) % 360;
}

/** A speed in m/s, in the unit of the configuration (kmh, kt, ms). */
export function toWindUnit(ms, unit) {
  if (unit === 'kt') {
    return ms * KT_PER_MS;
  }
  return unit === 'ms' ? ms : ms * KMH_PER_MS;
}

/** A speed in m/s, in the unit of a Gladys feature (km/h, or m/s). */
export const toFeatureUnit = (ms, featureUnit) =>
  featureUnit === 'meter-per-second' ? ms : ms * KMH_PER_MS;

/** Smallest angle between two directions, degrees (0 to 180). */
export function angleBetween(a, b) {
  const diff = Math.abs(a - b) % 360;
  return diff > 180 ? 360 - diff : diff;
}

export const round = (value, decimals = 1) => {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
};

const lerp = (a, b, ratio) =>
  a === null || b === null ? (ratio < 0.5 ? a : b) : a + (b - a) * ratio;

/**
 * The value of every numeric field of the steps at `at`: linear between the
 * two steps around it (directions are rebuilt from the interpolated u/v,
 * wave directions taken from the nearest step). Before the first step: the
 * first, if less than one step away; after the last one: null.
 * @param {Array<object>} steps sorted by `at`
 */
export function valueAt(steps, at) {
  if (!steps || steps.length === 0) {
    return null;
  }
  const first = steps[0];
  if (at < first.at) {
    const gap = steps.length > 1 ? steps[1].at - first.at : 3 * HOUR;
    return at >= first.at - gap ? { ...first, at } : null;
  }
  for (let i = 0; i < steps.length - 1; i += 1) {
    const a = steps[i];
    const b = steps[i + 1];
    if (at >= a.at && at < b.at) {
      const ratio = (at - a.at) / (b.at - a.at);
      const result = { at };
      for (const key of Object.keys(a)) {
        if (key === 'at') {
          continue;
        }
        result[key] = key.endsWith('Direction')
          ? ratio < 0.5
            ? a[key]
            : b[key]
          : lerp(a[key], b[key], ratio);
      }
      return result;
    }
  }
  const last = steps.at(-1);
  return at === last.at ? { ...last } : null;
}

/** Wind of one step: speed (m/s), gust (m/s), direction (degrees). Null fields when unknown. */
export function windOf(step) {
  if (!step) {
    return { speed: null, gust: null, direction: null, temperature: null };
  }
  const known = Number.isFinite(step.u) && Number.isFinite(step.v);
  return {
    speed: known ? speedOf(step.u, step.v) : null,
    gust: Number.isFinite(step.gust) ? step.gust : null,
    direction: known ? directionOf(step.u, step.v) : null,
    temperature: Number.isFinite(step.temperature) ? step.temperature : null,
  };
}

/**
 * The runs of consecutive steps meeting `test`, from `from` on: `{ start, end,
 * steps }`, `end` being the instant of the first step that no longer meets it
 * (or the last step). A run already going on at the first step is `ongoing`:
 * its real start is unknown.
 */
export function episodes(steps, test, from = -Infinity) {
  const found = [];
  let current = null;
  steps.forEach((step, index) => {
    if (test(step)) {
      if (!current) {
        current = { start: step.at, end: step.at, steps: [], ongoing: index === 0 };
        found.push(current);
      }
      current.steps.push(step);
      current.end = steps[index + 1]?.at ?? step.at;
    } else {
      current = null;
    }
  });
  return found.filter((episode) => episode.end > from);
}
