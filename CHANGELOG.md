<!-- @format -->

# Changelog

[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) · [Semantic Versioning](https://semver.org/) · [Conventional Commits](https://www.conventionalcommits.org/).

## Better NewKeys [v1.8.4] (2027-01-01)

### Fixed

- Switched single-use key lookups to POST on all Overpass servers, fixing failures on FairwayMapper.
- Replaced generic lookup failures with specific messages for access errors, rate limits, timeouts, and invalid responses.

## Better NewKeys [v1.8.3] (2027-01-01)

### Changed

- Replaced the editor and server icons with custom inline SVGs that matched both themes and stayed visible when browsers blocked images.

## Better NewKeys [v1.8.2] (2027-01-01)

### Fixed

- Restored the JOSM, Overpass Turbo, and OpenStreetMap icons and kept text shortcuts visible when browsers blocked images.

## Better NewKeys [v1.8.1] (2026-12-30)

### Changed

- Made the Overpass server controls more compact and placed the Dark mode and Monospace switches side by side.

## Better NewKeys [v1.8.0] (2026-12-29)

### Added

- Added an OpenStreetMap shortcut for keys with one use and checked for a unique Overpass match before opening the element.

### Changed

- Replaced editor letters with icons and added tooltips and accessible names.
- Removed the duplicate Taginfo shortcut and muted key links until hover or keyboard focus.

## Better NewKeys [v1.7.4] (2026-12-29/)

### Fixed

- Prevented tabs from overwriting review marks, preserved existing marks on upgrade, and kept whitespace-distinct keys separate.
- Fixed Overpass URL handling for JOSM and Level0, preserved nested query parameters, and showed Level0 fallback after reload.
- Kept the page usable when storage notifications failed and restored controls after failed saves.

### Changed

- Improved keyboard sorting and narrow-screen layout, and enlarged review and editor controls.
- Upgraded Taginfo and Overpass Turbo links to HTTPS.

### Tests

- Added headless browser regression coverage for review marks, editor links, settings, and sorting.

## v1.1.0 (2026-12-06)

### Changed

- Removed duplicate JOSM components now maintained in [Saarelai](https://github.com/lumikeiju/saarelai)

## v1.0.0 (2026-09-05)

### Changed

- Updated better-newkeys userscript
