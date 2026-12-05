# Windy for Gladys Assistant

A [Gladys Assistant](https://gladysassistant.com) external integration that
brings the **wind, gusts, waves and temperature forecast** of your kite,
windsurf, wing or surf spots, from the official
[Windy Point Forecast API](https://api.windy.com/point-forecast/docs): a device
per spot, a dashboard widget, and scene triggers to plan a session or to bring
the parasol in before the gusts.

> **Developed without a Professional key: feedback welcome.** The integration
> was tested against a fake Windy server that follows the official
> documentation, and against the real error answers of the API (invalid key,
> invalid request). With the free testing key, **Windy randomly shuffles its
> data**: the values are not the real forecast.

Surfline, the other name of the Home Assistant list, has no official API: only
Windy is used.

## Features

- One device per spot: wind, gusts, wind direction, temperature, and the wind
  of the next hours as text; wave height, period and direction with a wave
  model (GFS Wave, ICON Wave…).
- "Now" interpolated between the forecast steps, refreshed every minute by the
  container itself (no Gladys polling).
- Scene triggers: **wind window** (mean wind in your range and from the ideal
  direction of the spot) and **strong gusts**, when they start or up to 24 h
  before; each one sent once per window.
- Scene action: the next wind window of a spot (start, wind, gusts, sentence).
- Dashboard widget: the spot now, 24-hour wind and gusts chart, next window,
  next strong gusts, waves, link to windy.com.
- A "Check the key" button that tells a testing key from a Professional one.
- Texts in English, French, German and Spanish.

## Requirements

- Gladys Assistant **5.1** or later, with internet access.
- A Windy **Point Forecast** API key ([api.windy.com/keys](https://api.windy.com/keys)):
  testing (free, 500 requests a day, shuffled data, GFS/ICON-EU/AROME/NAM/GFS
  Wave) or Professional (paid, real data, every model, 10,000 requests a day).

## Installation

1. In Gladys, open **Integrations → Install from GitHub** and enter
   `https://github.com/guim31/gladys-windy`.
2. Enter the API key and the spots (`Leucate: 42.91, 3.05, NW; La Torche:
47.84, -4.35`), save.
3. Create the devices in the **Discover** tab, then add the widget to a
   dashboard.

The documentation in [English](docs/en.md), [French](docs/fr.md),
[German](docs/de.md) and [Spanish](docs/es.md) details every setting.

## How it works

- One `POST https://api.windy.com/api/point-forecast/v2` per created spot and
  per refresh (every 1 to 6 hours, 3 by default), plus one with a wave model.
  The key travels in the request body only and is never logged. 8 spots with
  waves every hour make 384 requests a day, under the 500 of the testing key.
- The forecasts are kept in `/data`: a restart asks nothing. A failure is tried
  again 15 minutes later, a model without data for a spot 6 hours later, the
  daily quota (HTTP 429) after midnight UTC, a refused key never until the
  configuration changes.
- Devices are published with `should_poll: false`; a minute timer of the
  container publishes the changed states (and a heartbeat every 12 hours) and
  sends the scene events.

## Limitations

- A forecast, not a measure; "now" and the start of a window have the precision
  of the model steps (1 to 3 hours).
- Gladys has no knot unit: in knots, the devices stay in km/h (texts, widget
  and thresholds are in knots).
- 8 spots at most. Not for navigation or safety at sea.

## Development

Node.js 22+, ESM, no build step. The only runtime dependency is
[`@gladysassistant/integration-sdk`](https://github.com/GladysAssistant/integration-sdk-js).

```bash
npm install
npm test              # node --test, against the SDK's fake Gladys and a fake Windy
npm run lint
npm run format:check
npx github:GladysAssistant/integration-store --skip-image-check .   # store validator
```

```
index.js              SDK wiring (src/app.js registers the handlers)
src/app.js            handlers → monitor, "Check the key" action, scene action, widget
src/monitor.js        spots, requests and quota, states, scene triggers, scene action outputs
src/windy.js          Point Forecast client, errors and units
src/forecast.js       wind from u/v, interpolation, unit conversions, episodes
src/devices.js        Gladys device of a spot (features, names)
src/widgets.js        dashboard widget
src/messages.js       texts and formats, four languages
src/config.js, store.js
test/fixtures/windy/  synthetic forecasts in the documented shape, real error bodies (05/12/2026)
```

Versions are bumped by the **Release** workflow (Actions → Release), never by hand.

## Credits

- Data: [Windy](https://www.windy.com) Point Forecast API (Windyty, SE), models
  of NOAA, DWD, Météo-France and Environment Canada.
- [udjamaflip/windy-home](https://github.com/udjamaflip/windy-home) (MIT), a
  Home Assistant custom integration for Windy: confirmed that the waves need a
  separate request to a wave model; no code copied.
- The cover shows the Windy logo
  ([windy.com/img/logo201802/logo-full-windycom-white.svg](https://www.windy.com/img/logo201802/logo-full-windycom-white.svg))
  on the Windy red, to name the data source. It is a trademark of Windyty, SE;
  its use here implies no endorsement.

Not affiliated with Windy.

## License

Apache-2.0, see [LICENSE](LICENSE).
