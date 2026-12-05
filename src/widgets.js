// -----------------------------------------------------------------------------
// Dashboard widget (manifest `widgets`, Gladys 5.1+): `spot_forecast`, for one
// spot (the setting, else the first created one):
//   - heading: the name of the device in Gladys; caption: model, time of the
//     forecast, and a warning for a testing key;
//   - live tiles bound to the device features: wind, gusts, and the wave
//     height with a wave model; a tile for the wind direction;
//   - chart (can be hidden): wind and gusts over the next 24 hours, the start
//     of the wind windows as annotations, a "now" marker;
//   - status: the next wind window, the next strong gusts, the waves now;
//   - a button to the spot on windy.com (can be hidden).
// Budget: 2 texts, 3 tiles (the wave tile replaces the direction tile), 1
// chart, 1 status, 1 button: 8 components.
// -----------------------------------------------------------------------------

import { WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { spotIdOf, spotIds } from './devices.js';
import { HOUR, round, toWindUnit, windOf } from './forecast.js';
import {
  UNIT_LABELS,
  compass,
  formatDayTime,
  formatMetres,
  formatSpeed,
  formatTime,
} from './messages.js';
import { WIDGET_KEY } from './monitor.js';

export const TTL_SECONDS = 600;
const MAX_STATUS_TEXT = 40;
const MAX_ANNOTATIONS = 8;
const CHART_HOURS = 24;

export const TEXT = {
  empty: {
    en: 'No spot yet: enter your key and your spots in the configuration of the Windy integration, then create the devices in the Discover tab.',
    fr: 'Aucun spot pour l’instant : saisissez votre clé et vos spots dans la configuration de l’intégration Windy, puis créez les appareils dans l’onglet Découverte.',
    de: 'Noch kein Spot: Gib deinen Schlüssel und deine Spots in der Konfiguration der Integration Windy ein und lege dann die Geräte im Tab „Entdecken“ an.',
    es: 'Aún no hay ningún spot: introduzca su clave y sus spots en la configuración de la integración Windy y, después, cree los dispositivos en la pestaña Descubrir.',
  },
  gone: {
    en: 'This spot is no longer followed.',
    fr: 'Ce spot n’est plus suivi.',
    de: 'Dieser Spot wird nicht mehr verfolgt.',
    es: 'Este spot ya no se sigue.',
  },
  waiting: {
    en: 'Waiting for the Windy forecast.',
    fr: 'En attente de la prévision Windy.',
    de: 'Warte auf die Windy-Vorhersage.',
    es: 'Esperando la previsión de Windy.',
  },
  wind: { en: 'Wind', fr: 'Vent', de: 'Wind', es: 'Viento' },
  gust: { en: 'Gusts', fr: 'Rafales', de: 'Böen', es: 'Rachas' },
  direction: { en: 'Direction', fr: 'Direction', de: 'Richtung', es: 'Dirección' },
  waves: { en: 'Waves', fr: 'Vagues', de: 'Wellen', es: 'Olas' },
  chart: {
    en: 'Next 24 hours',
    fr: '24 prochaines heures',
    de: 'Nächste 24 Stunden',
    es: 'Próximas 24 horas',
  },
  nextWindow: {
    en: 'Next wind window',
    fr: 'Prochain créneau',
    de: 'Nächstes Windfenster',
    es: 'Próxima ventana',
  },
  noWindow: {
    en: 'None in the forecast',
    fr: 'Aucun dans la prévision',
    de: 'Keins in der Vorhersage',
    es: 'Ninguna en la previsión',
  },
  strongGusts: {
    en: 'Strong gusts',
    fr: 'Fortes rafales',
    de: 'Starke Böen',
    es: 'Rachas fuertes',
  },
  updated: { en: 'at', fr: 'à', de: 'um', es: 'a las' },
  trial: { en: 'testing key', fr: 'clé de test', de: 'Testschlüssel', es: 'clave de prueba' },
  windowStart: { en: 'window', fr: 'créneau', de: 'Fenster', es: 'ventana' },
  site: {
    en: 'Open in Windy',
    fr: 'Ouvrir dans Windy',
    de: 'In Windy öffnen',
    es: 'Abrir en Windy',
  },
};

const t = (entry, language) => entry[language] ?? entry.en;
const clip = (value, max = MAX_STATUS_TEXT) =>
  value.length <= max ? value : `${value.slice(0, max - 1)}…`;

/** The windy.com page of a position. */
export const windyPage = (spot) =>
  `https://www.windy.com/${spot.lat}/${spot.lon}?${spot.lat},${spot.lon},11`;

function spotContent(monitor, id, language, settings) {
  const now = monitor.now();
  const config = monitor.config;
  const unit = config.windUnit;
  const view = monitor.view(id, now);
  const spot = view.spot;
  const ids = spotIds(monitor.gladys, id);
  const created = new Set((monitor.devices.get(id)?.features ?? []).map((f) => f.external_id));
  const components = [{ type: 'text', variant: 'heading', text: clip(monitor.nameOf(spot)) }];
  const weather = view.weather;
  if (!weather) {
    components.push({ type: 'text', variant: 'body', text: t(TEXT.waiting, language) });
    return components;
  }
  const caption = [
    `Windy · ${weather.model}`,
    `${t(TEXT.updated, language)} ${formatTime(weather.at, language)}`,
  ];
  if (weather.trial) {
    caption.push(`⚠ ${t(TEXT.trial, language)}`);
  }
  components.push({ type: 'text', variant: 'caption', text: caption.join(' · ') });

  for (const [key, label] of [
    ['wind', TEXT.wind],
    ['gust', TEXT.gust],
  ]) {
    if (created.has(ids[key])) {
      components.push({ type: 'value', label: t(label, language), device_feature: ids[key] });
    }
  }
  // With the wave tile, the direction tile goes (8 components at most).
  if (view.current.direction !== null && !created.has(ids.wave_height)) {
    components.push({
      type: 'value',
      label: t(TEXT.direction, language),
      value: `${compass(view.current.direction, language)} ${Math.round(view.current.direction) % 360}°`,
      icon: 'navigation',
    });
  }
  if (created.has(ids.wave_height)) {
    components.push({
      type: 'value',
      label: t(TEXT.waves, language),
      device_feature: ids.wave_height,
    });
  }

  if (settings?.show_chart !== false) {
    const from = now - HOUR;
    const to = now + CHART_HOURS * HOUR;
    const steps = weather.steps.filter(
      (step) => step.at >= from - 3 * HOUR && step.at <= to + 3 * HOUR,
    );
    const points = (pick) =>
      steps
        .map((step) => ({ at: step.at, value: pick(windOf(step)) }))
        .filter((point) => point.value !== null)
        .map((point) => ({
          t: new Date(point.at).toISOString(),
          v: round(toWindUnit(point.value, unit), 1),
        }));
    const wind = points((w) => w.speed);
    if (wind.length > 1) {
      const gusts = points((w) => w.gust);
      components.push({
        type: 'chart',
        chart_type: 'line',
        title: t(TEXT.chart, language),
        unit: UNIT_LABELS[language][unit],
        series: [
          { name: t(TEXT.wind, language), points: wind },
          ...(gusts.length > 1 ? [{ name: t(TEXT.gust, language), points: gusts }] : []),
        ],
        annotations: monitor
          .windows(spot, from)
          .filter((window) => window.start >= from && window.start <= to)
          .slice(0, MAX_ANNOTATIONS)
          .map((window) => ({
            t: new Date(window.start).toISOString(),
            value: round(toWindUnit(window.wind, unit), 1),
            label: clip(
              `${t(TEXT.windowStart, language)} ${formatTime(window.start, language)}`,
              16,
            ),
            color: WIDGET_COLORS.SUCCESS,
          })),
        now_marker: true,
      });
    }
  }

  const items = [];
  const window = view.nextWindow;
  items.push({
    label: t(TEXT.nextWindow, language),
    value: window
      ? clip(
          `${window.start <= now ? formatTime(window.start, language) : formatDayTime(window.start, language)} · ${formatSpeed(window.wind, unit, language)} ${compass(window.direction, language)}`,
        )
      : t(TEXT.noWindow, language),
    icon: 'wind',
    color: window ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.NEUTRAL,
  });
  if (view.nextGusts) {
    items.push({
      label: t(TEXT.strongGusts, language),
      value: clip(
        `${formatDayTime(view.nextGusts.start, language)} · ${formatSpeed(view.nextGusts.gust, unit, language)}`,
      ),
      icon: 'alert-triangle',
      color: WIDGET_COLORS.WARNING,
    });
  }
  const wave = view.wave;
  if (wave && wave.waveHeight !== null) {
    const parts = [formatMetres(wave.waveHeight, language)];
    if (wave.wavePeriod !== null) {
      parts.push(`${Math.round(wave.wavePeriod)} s`);
    }
    if (wave.waveDirection !== null) {
      parts.push(compass(wave.waveDirection, language));
    }
    items.push({
      label: t(TEXT.waves, language),
      value: clip(parts.join(' · ')),
      icon: 'activity',
      color: WIDGET_COLORS.INFO,
    });
  }
  components.push({ type: 'status', items });

  if (settings?.show_link !== false) {
    components.push({
      type: 'button',
      label: t(TEXT.site, language),
      icon: 'external-link',
      link: { url: windyPage(spot) },
    });
  }
  return components;
}

export const WIDGETS = {
  [WIDGET_KEY]: {
    async get(monitor, { settings, language = 'en' } = {}) {
      const lang = TEXT.empty[language] ? language : 'en';
      const body = (entry) => [{ type: 'text', variant: 'body', text: t(entry, lang) }];
      const chosen = typeof settings?.spot === 'string' && settings.spot ? settings.spot : null;
      const created = monitor.created();
      let id;
      if (chosen) {
        id = spotIdOf(monitor.gladys, chosen);
        if (!id || !created.some((spot) => spot.id === id)) {
          return { ttl_seconds: TTL_SECONDS, components: body(TEXT.gone) };
        }
      } else if (created.length > 0) {
        id = created[0].id;
      } else {
        return { ttl_seconds: TTL_SECONDS, components: body(TEXT.empty) };
      }
      return { ttl_seconds: TTL_SECONDS, components: spotContent(monitor, id, lang, settings) };
    },
  },
};
