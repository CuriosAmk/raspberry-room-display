# Verification report

**Revision:** 4 December 2026 — compact categories, outfit layering and trouser-gap cut-outs.

## Checks completed

- `python -m compileall -q wardrobe tests run.py` — passed.
- `node --check wardrobe/static/js/app.js` — passed.
- `node --check wardrobe/static/js/processor.js` — passed.
- `node tests/test_processor.cjs` — passed. This checks that the alpha-edge smoothing step never turns a transparent pixel in the gap between trouser legs opaque.
- `bash -n scripts/*.sh` — passed.
- The actual outfit ranking function was loaded against an in-memory SQLite fixture — passed. A shirt + hoodie + jacket combination was generated; no candidate stacked two knitwear items; upper-body layers received distinct labelled positions.

## Tests added but not run here

- Backend tests for category aliases, old-database category migration, valid shirt + knitwear + outerwear combinations, and preventing two knitwear items in one outfit.
- Browser tests for the reduced category selector and the existing import/wardrobe workflow.
- Full Flask/API and Playwright end-to-end tests.

The full `pytest` suite could not start because Flask is not installed in the packaging environment (`ModuleNotFoundError: No module named 'flask'`). Install the dependencies from `requirements-dev.txt` in the project virtual environment and run `./scripts/test.sh` to execute these tests. No claim is made that the full app/browser workflow passed in this environment.

## Image-processing limitation

The cut-out processor is still a local, colour-model-based segmentation method, not a general-purpose AI segmentation model. This revision removes the mask-closing step that could bridge narrow background gaps and ensures alpha smoothing cannot paint over transparent pixels. The included Node regression covers that alpha behaviour; it does not prove perfect segmentation for every real photograph. Test with the affected jeans photograph on the target browser and use the sensitivity/reselection controls for backgrounds with unusual shadows or colours close to the garment.

## Hardware limitation

No Raspberry Pi 3B, touchscreen panel, physical backlight, or kiosk autostart test was performed during this revision.


## Three-time night display schedule correction — 4 December 2026

- Replaced the previous two-time fade interval with three independent settings: `night_start`, `night_target`, and `night_reset`.
- Dim mode starts at 100%, linearly reaches 1% at `night_target`, holds at 1% until `night_reset`, and restores to 100% at reset.
- Schedule validation supports overnight and same-day time cycles while rejecting duplicate or out-of-order times that cannot describe one cycle shorter than 24 hours.
- Existing databases migrate the former `night_end` value to `night_reset`. The new `night_target` defaults to 00:00. Obsolete fixed-brightness settings are removed.
- Off mode retains the black-screen latch until manual wake. Android/Termux uses brightness zero and the existing black-screen overlay; no shutdown, root command, or external screen-lock helper is attempted.
- Regression tests cover the three time boundaries, the 1% hold period, reset, invalid time ordering, legacy database migration, persistent Off mode, manual wake and Termux brightness zero.

Checks in this packaging environment:

- Python compile checks — passed.
- JavaScript syntax checks (`node --check` for `app.js` and `processor.js`) — passed.
- Shell syntax checks — passed.
- An isolated backend smoke harness — passed for fade boundaries, timezone-aware scheduling, persistent off-latch/manual wake, and Termux brightness command mapping.
- Full pytest / Flask API suite — not run because Flask is not installed in this environment.
- Full Flask/pytest API tests — blocked because Flask is not installed in this packaging environment.
- Actual Termux:API permission behavior, browser Screen Wake Lock support, and real Pi/Android screen-off behavior — require testing on the target device.
