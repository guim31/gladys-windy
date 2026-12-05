# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.0.0] - 2026-12-05

### Added

- Windy Point Forecast for your spots (8 at most): one device per spot with
  wind, gusts, wind direction, temperature and the wind of the next hours, plus
  wave height, period and direction with a wave model.
- Weather models GFS, ICON, ICON-EU, ICON-D2, AROME, NAM, HRRR and HRDPS; wave
  models GFS Wave, ICON Wave, ICON-EU Wave and RDWPS. Refresh every 1 to 6
  hours, forecasts kept across restarts, daily quota and refused key handled.
- Scene triggers "Windy: wind window" (wind range and ideal direction of the
  spot) and "Windy: strong gusts", when they start or some hours before.
- Scene action "Windy: get the next wind window".
- Dashboard widget "Windy spot forecast" with a 24-hour wind and gusts chart.
- "Check the key" button, telling a testing key (shuffled data) from a
  Professional one.
- Texts and documentation in English, French, German and Spanish.

[Unreleased]: https://github.com/guim31/gladys-windy/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/guim31/gladys-windy/releases/tag/v1.0.0
