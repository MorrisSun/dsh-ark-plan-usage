# Changelog

## [1.0.1] - 2026-12-18

Documentation, legal, and packaging updates only — **no runtime behavior changes**.

- Rewrote `README.md` as a standard open-source README and added an English translation (`README.en.md`).
- Added `NOTICE.md` (unofficial/trademark disclaimer, third-party references) and this `CHANGELOG.md`.
- Included `README.en.md`, `CHANGELOG.md`, `NOTICE.md`, and `SECURITY.md` in the npm package file list.
- Copyright holder is now "Morris" (`LICENSE`, package author, marketplace index metadata).
- Added a GitHub Actions workflow running `node --test test/`.
- `market/index.json` now points to the v1.0.1 commit.

## [1.0.0] - 2026-12-18

- Initial public release: composer pill and popover for Volcengine Ark plan quota, reset countdown, and account balance.
- Displayed only on Volcengine Ark models (fixed behavior, no toggle).
- Read-only queries with AK/SK stored in the DSH credential store; no telemetry.
