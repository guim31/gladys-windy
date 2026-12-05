// -----------------------------------------------------------------------------
// Every text the container produces, in the four languages of the Gladys
// interface (German says "du", Spanish "usted"), and the formatting of speeds,
// directions and times. Times are shown in the timezone of Gladys (TZ,
// injected by the supervisor).
// -----------------------------------------------------------------------------

import { round, toWindUnit } from './forecast.js';

export const LANGS = ['en', 'fr', 'de', 'es'];
const LOCALES = { en: 'en-GB', fr: 'fr-FR', de: 'de-DE', es: 'es-ES' };
const localeOf = (language) => LOCALES[language] ?? LOCALES.en;
const pick = (table, language) => table[language] ?? table.en;

/**
 * A failure of a user action or a scene action: Gladys shows the message of a
 * thrown error in red, in the language of the user.
 */
export class ActionFailure extends Error {
  /** @param {Record<string, string>} text */
  constructor(text) {
    super(text.en);
    this.message = text;
  }
}

/** `{name}` placeholders filled from `values`. */
export const fill = (template, values = {}) =>
  template.replace(/\{(\w+)\}/g, (match, key) => (key in values ? String(values[key]) : match));

/** One entry of a `{ en: {...}, fr: {...} }` table, in every language. */
export const render = (table, key, values) =>
  Object.fromEntries(LANGS.map((lang) => [lang, fill(table[lang][key], values)]));

export const sentence = (key, language, values) => fill(pick(SENTENCES, language)[key], values);

export const UNIT_LABELS = {
  en: { kmh: 'km/h', kt: 'kt', ms: 'm/s' },
  fr: { kmh: 'km/h', kt: 'nd', ms: 'm/s' },
  de: { kmh: 'km/h', kt: 'kn', ms: 'm/s' },
  es: { kmh: 'km/h', kt: 'kn', ms: 'm/s' },
};

export const COMPASS = {
  en: ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'],
  fr: ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'],
  de: ['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW'],
  es: ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'],
};

/** "NW" for 315 degrees, in the language. */
export const compass = (degrees, language) =>
  pick(COMPASS, language)[Math.round((((degrees % 360) + 360) % 360) / 45) % 8];

/** A whole number of the wind unit: "18 km/h", "12 nd". */
export const formatSpeed = (ms, unit, language) =>
  `${Math.round(toWindUnit(ms, unit))} ${pick(UNIT_LABELS, language)[unit]}`;

/** A wind speed in the unit of the configuration, one decimal (scene variables). */
export const windValue = (ms, unit) => round(toWindUnit(ms, unit), 1);

/** "15:00" (12 h clock in none of the four locales). */
export const formatTime = (at, language) =>
  new Intl.DateTimeFormat(localeOf(language), { hour: '2-digit', minute: '2-digit' }).format(
    new Date(at),
  );

/** "Sat 15:00", "sam. 15:00". */
export const formatDayTime = (at, language) =>
  new Intl.DateTimeFormat(localeOf(language), {
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(at));

/** Metres with one decimal: "1.5 m", "1,5 m". */
export const formatMetres = (value, language) =>
  `${new Intl.NumberFormat(localeOf(language), { maximumFractionDigits: 1 }).format(value)} m`;

// Sentences; `{name}` placeholders are filled by fill().
export const SENTENCES = {
  en: {
    deviceName: 'Windy {spot}',
    hourly: '{time} {wind} {direction}',
    windowIn:
      'Wind window at {spot} in {hours} h ({time}): {wind} {direction}, gusts {gust}, until {end}',
    windowNow: 'Wind window now at {spot}: {wind} {direction}, gusts {gust}, until {end}',
    gustsIn: 'Gusts up to {gust} at {spot} in {hours} h ({time})',
    gustsNow: 'Gusts up to {gust} now at {spot}',
    nextWindow: 'Next wind window at {spot}: {day}, {wind} {direction}, gusts {gust}, until {end}',
  },
  fr: {
    deviceName: 'Windy {spot}',
    hourly: '{time} {wind} {direction}',
    windowIn:
      'Créneau de vent à {spot} dans {hours} h ({time}) : {wind} {direction}, rafales {gust}, jusqu’à {end}',
    windowNow:
      'Créneau de vent maintenant à {spot} : {wind} {direction}, rafales {gust}, jusqu’à {end}',
    gustsIn: 'Rafales jusqu’à {gust} à {spot} dans {hours} h ({time})',
    gustsNow: 'Rafales jusqu’à {gust} maintenant à {spot}',
    nextWindow:
      'Prochain créneau de vent à {spot} : {day}, {wind} {direction}, rafales {gust}, jusqu’à {end}',
  },
  de: {
    deviceName: 'Windy {spot}',
    hourly: '{time} {wind} {direction}',
    windowIn:
      'Windfenster in {spot} in {hours} Std. ({time}): {wind} {direction}, Böen {gust}, bis {end}',
    windowNow: 'Windfenster jetzt in {spot}: {wind} {direction}, Böen {gust}, bis {end}',
    gustsIn: 'Böen bis {gust} in {spot} in {hours} Std. ({time})',
    gustsNow: 'Böen bis {gust} jetzt in {spot}',
    nextWindow: 'Nächstes Windfenster in {spot}: {day}, {wind} {direction}, Böen {gust}, bis {end}',
  },
  es: {
    deviceName: 'Windy {spot}',
    hourly: '{time} {wind} {direction}',
    windowIn:
      'Ventana de viento en {spot} dentro de {hours} h ({time}): {wind} {direction}, rachas {gust}, hasta las {end}',
    windowNow:
      'Ventana de viento ahora en {spot}: {wind} {direction}, rachas {gust}, hasta las {end}',
    gustsIn: 'Rachas de hasta {gust} en {spot} dentro de {hours} h ({time})',
    gustsNow: 'Rachas de hasta {gust} ahora en {spot}',
    nextWindow:
      'Próxima ventana de viento en {spot}: {day}, {wind} {direction}, rachas {gust}, hasta las {end}',
  },
};

// Connection status shown on the Configuration screen.
export const STATUS = {
  en: {
    initFailed: 'Initialization failed, check the integration logs.',
    noKey: 'Enter your Windy Point Forecast API key (api.windy.com/keys).',
    noSpots: 'Add at least one spot: Name: latitude, longitude.',
    invalidSpots: 'Unreadable spot: {names}. Format: Name: latitude, longitude[, direction].',
    badKey: 'Windy refuses the API key: check it in the configuration.',
    quota: 'Daily quota of the Windy key reached: the forecasts resume after midnight (UTC).',
    unreachable: 'Windy does not answer: the forecasts will be updated when it is back.',
    noData:
      'No forecast for {names} with this model: pick another model (a regional model only covers its area).',
    trial:
      'Testing key: Windy shuffles its data, the values are not the real forecast. A Professional key gives the real one.',
  },
  fr: {
    noKey: 'Saisissez votre clé d’API Windy Point Forecast (api.windy.com/keys).',
    initFailed: 'L’initialisation a échoué, consultez les journaux de l’intégration.',
    noSpots: 'Ajoutez au moins un spot : Nom: latitude, longitude.',
    invalidSpots: 'Spot illisible : {names}. Format : Nom: latitude, longitude[, direction].',
    badKey: 'Windy refuse la clé d’API : vérifiez-la dans la configuration.',
    quota:
      'Quota quotidien de la clé Windy atteint : les prévisions reprennent après minuit (UTC).',
    unreachable: 'Windy ne répond pas : les prévisions seront mises à jour à son retour.',
    noData:
      'Aucune prévision pour {names} avec ce modèle : choisissez-en un autre (un modèle régional ne couvre que sa zone).',
    trial:
      'Clé de test : Windy mélange ses données, les valeurs ne sont pas la vraie prévision. Une clé Professional donne la vraie.',
  },
  de: {
    initFailed:
      'Die Initialisierung ist fehlgeschlagen, sieh in den Protokollen der Integration nach.',
    noKey: 'Gib deinen API-Schlüssel für Windy Point Forecast ein (api.windy.com/keys).',
    noSpots: 'Füge mindestens einen Spot hinzu: Name: Breitengrad, Längengrad.',
    invalidSpots: 'Unlesbarer Spot: {names}. Format: Name: Breitengrad, Längengrad[, Richtung].',
    badKey: 'Windy lehnt den API-Schlüssel ab: Prüfe ihn in der Konfiguration.',
    quota:
      'Tageskontingent des Windy-Schlüssels erreicht: Die Vorhersagen gehen nach Mitternacht (UTC) weiter.',
    unreachable:
      'Windy antwortet nicht: Die Vorhersagen werden aktualisiert, sobald es zurück ist.',
    noData:
      'Keine Vorhersage für {names} mit diesem Modell: Wähle ein anderes (ein Regionalmodell deckt nur sein Gebiet ab).',
    trial:
      'Testschlüssel: Windy mischt seine Daten, die Werte sind nicht die echte Vorhersage. Ein Professional-Schlüssel liefert die echte.',
  },
  es: {
    initFailed: 'La inicialización ha fallado, consulte los registros de la integración.',
    noKey: 'Introduzca su clave de API de Windy Point Forecast (api.windy.com/keys).',
    noSpots: 'Añada al menos un spot: Nombre: latitud, longitud.',
    invalidSpots: 'Spot ilegible: {names}. Formato: Nombre: latitud, longitud[, dirección].',
    badKey: 'Windy rechaza la clave de API: compruébela en la configuración.',
    quota:
      'Cuota diaria de la clave Windy alcanzada: las previsiones se reanudan después de medianoche (UTC).',
    unreachable: 'Windy no responde: las previsiones se actualizarán cuando vuelva.',
    noData:
      'No hay previsión para {names} con este modelo: elija otro (un modelo regional solo cubre su zona).',
    trial:
      'Clave de prueba: Windy mezcla sus datos, los valores no son la previsión real. Una clave Professional da la real.',
  },
};

// Results of the "Check the key" action and of the scene action.
export const ACTION = {
  en: {
    keyOk: 'Windy accepts the key: forecast of {spot} received ({model}).',
    keyOkTrial:
      'Windy accepts the key ({model}), but it is a testing key: the data is shuffled, not the real forecast.',
    noKey: 'No API key in the configuration: enter it and save first.',
    noSpots: 'No spot in the configuration: add one and save first.',
    badKey: 'Windy refuses this API key. Copy it again from api.windy.com/keys.',
    quota: 'The daily quota of this key is reached: try again tomorrow.',
    nodata: 'The model {model} has no forecast for {spot}: pick another model.',
    failed: 'Windy did not answer: {error}',
    unknownSpot: 'This spot is not followed by the Windy integration.',
    noForecast: 'No forecast known yet for {spot}.',
    noWindow: 'No wind window in the forecast of {spot}.',
  },
  fr: {
    keyOk: 'Windy accepte la clé : prévision de {spot} reçue ({model}).',
    keyOkTrial:
      'Windy accepte la clé ({model}), mais c’est une clé de test : les données sont mélangées, pas la vraie prévision.',
    noKey: 'Aucune clé d’API dans la configuration : saisissez-la et enregistrez d’abord.',
    noSpots: 'Aucun spot dans la configuration : ajoutez-en un et enregistrez d’abord.',
    badKey: 'Windy refuse cette clé d’API. Copiez-la à nouveau depuis api.windy.com/keys.',
    quota: 'Le quota quotidien de cette clé est atteint : réessayez demain.',
    nodata: 'Le modèle {model} n’a pas de prévision pour {spot} : choisissez un autre modèle.',
    failed: 'Windy n’a pas répondu : {error}',
    unknownSpot: 'Ce spot n’est pas suivi par l’intégration Windy.',
    noForecast: 'Aucune prévision connue pour {spot} pour l’instant.',
    noWindow: 'Aucun créneau de vent dans la prévision de {spot}.',
  },
  de: {
    keyOk: 'Windy akzeptiert den Schlüssel: Vorhersage für {spot} erhalten ({model}).',
    keyOkTrial:
      'Windy akzeptiert den Schlüssel ({model}), aber es ist ein Testschlüssel: Die Daten sind gemischt, nicht die echte Vorhersage.',
    noKey: 'Kein API-Schlüssel in der Konfiguration: Gib ihn ein und speichere zuerst.',
    noSpots: 'Kein Spot in der Konfiguration: Füge einen hinzu und speichere zuerst.',
    badKey: 'Windy lehnt diesen API-Schlüssel ab. Kopiere ihn erneut von api.windy.com/keys.',
    quota: 'Das Tageskontingent dieses Schlüssels ist erreicht: Versuche es morgen erneut.',
    nodata: 'Das Modell {model} hat keine Vorhersage für {spot}: Wähle ein anderes Modell.',
    failed: 'Windy hat nicht geantwortet: {error}',
    unknownSpot: 'Dieser Spot wird von der Windy-Integration nicht verfolgt.',
    noForecast: 'Noch keine Vorhersage für {spot} bekannt.',
    noWindow: 'Kein Windfenster in der Vorhersage für {spot}.',
  },
  es: {
    keyOk: 'Windy acepta la clave: previsión de {spot} recibida ({model}).',
    keyOkTrial:
      'Windy acepta la clave ({model}), pero es una clave de prueba: los datos están mezclados, no son la previsión real.',
    noKey: 'No hay clave de API en la configuración: introdúzcala y guarde primero.',
    noSpots: 'No hay ningún spot en la configuración: añada uno y guarde primero.',
    badKey: 'Windy rechaza esta clave de API. Cópiela de nuevo desde api.windy.com/keys.',
    quota: 'Se ha alcanzado la cuota diaria de esta clave: inténtelo de nuevo mañana.',
    nodata: 'El modelo {model} no tiene previsión para {spot}: elija otro modelo.',
    failed: 'Windy no ha respondido: {error}',
    unknownSpot: 'La integración Windy no sigue este spot.',
    noForecast: 'Todavía no se conoce ninguna previsión para {spot}.',
    noWindow: 'No hay ninguna ventana de viento en la previsión de {spot}.',
  },
};
