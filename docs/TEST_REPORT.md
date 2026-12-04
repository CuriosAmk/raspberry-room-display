# Verification report

**Final verification date:** 2 December 2026  
**Final command:** `python3 -m py_compile run.py wardrobe/*.py tests/*.py && node --check wardrobe/static/js/app.js && bash -n scripts/*.sh && pytest -q`  
**Final result:** `17 passed in 20.69s`

## Follow-up changes in the 4 December 2026 update

The 4 December update retains the supplied nine-factor outfit-ranking implementation and broadens its wardrobe vocabulary. T-shirts, shirts, polos, tank tops, knitwear, jeans, chinos, cargo trousers, joggers, shorts, skirts, dresses, coats, blazers, overshirts, footwear, and accessories have distinct categories and default outfit roles. Skirts can pair with tops; dresses are complete outfit bases. Existing category values remain accepted.

Recommendation requests return one outfit. The browser keeps an in-session list of combinations already shown and excludes them on the next press. The current bounded candidate generator avoids repeating combinations from its candidate pool; when that pool is exhausted, a new recommendation round starts.

The Like and Not for me actions are reversible and mutually exclusive. Liking an outfit stores it in SQLite Favorites; clicking Like again clears the feedback and removes the favorite. Clicking Not for me again clears the negative feedback. Removing a favorite also clears its positive feedback, and deleting a clothing item cleans dependent favorites and feedback records.

The Add clothes file input accepts up to 16 photos at once and processes each source photo independently in the browser. Results from all selected photos appear in one review; a detected region retains the source photo used for reselection. One photo may also contain several garments. The Pi accepts up to 24 confirmed transparent PNG pieces per batch, so larger reviews must be split.

Regression tests have been added for one-outfit-per-request behavior, changing combinations, skirt/dress bases, extended metadata vocabulary, reversible feedback, favorite removal, and multi-item batch confirmation. The browser workflow now expects exactly one recommendation card and exercises feedback toggles.

**Verification status for this update:** the project files must be run through the local development test suite after installation. In the packaging environment used for this handoff, Flask and several project dependencies are not installed, so the complete API and browser tests cannot be executed here. The exact checks run in this handoff are listed in the final section below; the earlier `17 passed` result refers to the 2 December baseline, not this update.

## Environment actually inspected and used

- Debian GNU/Linux 13 (trixie), x86_64 VM; this was not Raspberry Pi hardware.
- 2 CPU cores, approximately 1.9 GiB RAM.
- Python 3.13.18; Flask 3.1.3; Argon2; Pillow; SQLite.
- Playwright Chromium 159, installed with its Linux shared-library dependencies.
- No `DISPLAY`, physical touchscreen, panel backlight, or Raspberry Pi sysfs backlight was available.
- A real network interface was available at link-local address `169.254.0.21`; LAN-listener tests used actual TCP connections through that interface as well as loopback socket checks.

No statement below assumes a physical Pi test that was not performed.

## Final automated results

### Application and layout — passed

- Application factory and database initialise successfully.
- `/api/health` succeeds and the local clock document loads.
- The browser displays current local time/date and the bundled local photographic background.
- **Settings → Clock background** switches immediately between the photograph and a computed `rgb(0, 0, 0)` background with `rgb(255, 255, 255)` time/date. The photograph is hidden in black mode; controls remain available.
- Only `photo` and `black` are accepted by the settings API. The selected mode was stored in SQLite, verified after an actual process restart, and rendered in both modes at 800×480.
- Clock → wardrobe and clock → settings navigation works; browser navigation between all wardrobe sections works.
- No duplicate HTML IDs were found (123 IDs checked).
- A real application process was terminated and restarted during the browser test. Items, edited attributes, references, settings, password hashes, and images remained available.
- PC Access returned to its OFF default after that restart.
- No critical application errors, tracebacks, browser page errors, or console errors were present in the final workflow logs.
- The complete browser workflow was also rendered at **800×480 landscape**. Clock, settings, and bottom navigation were usable and there was no horizontal document overflow.

### Remote access and authentication — passed in the VM

- PC Access is OFF in a new data directory.
- Enabling PC Access before creating a website password is rejected.
- Turning it ON creates a real listening TCP socket on the configured port.
- The non-loopback LAN address was reachable in the full browser workflow.
- Unauthenticated wardrobe API access returned `401`.
- An incorrect password returned `401`; the correct password succeeded and allowed wardrobe access.
- Password storage was inspected and begins with `$argon2id$`; the plaintext password was not stored.
- Session cookies were checked for `HttpOnly` and `SameSite=Lax`; sessions expire and are regenerated at login/setup.
- Missing CSRF tokens were rejected. Remote users cannot operate the local-only PC Access switch.
- Five failed login attempts per IP trigger a throttled `429` response with `Retry-After`.
- A non-private example source address (`8.8.8.8`) was rejected by the network gate.
- Turning PC Access OFF closed the listener; a subsequent socket connection failed while local health checks continued to succeed.
- No tunnel, public hosting, or default password exists in the implementation.

### Clean multi-item import workflow — passed for the defined fixture

The deterministic JPEG fixture contains six separated garment silhouettes with fabric lines and floor grain: one hoodie, one jacket, two tops, and two pairs of trousers.

In headless Chromium, using the actual upload input and application JavaScript:

- All six regions were detected and separated.
- The resulting suggestions were `Hoodie`, `Jacket`, `Top`, `Top`, `Trousers`, `Trousers`.
- Every preview had real 8-bit alpha with both transparent (`0`) and opaque (`255`) pixels.
- No batch request occurred before confirmation.
- Manual **Add a missed item** opened the source locally; drawing a region produced a seventh local preview. This tested the correction mechanism, after which it was discarded by cancellation.
- **Cancel** sent no batch request and left wardrobe count/image storage at zero.
- On the second run, **Confirm and Upload** sent exactly one batch request containing six entries. Each entry had only `image` and `metadata`; no source filename, source canvas, original photo, or unexpected field was present.
- Six RGBA PNGs were saved on the server and re-opened with Pillow. Both transparent and opaque alpha values were verified again.
- Saved images rendered correctly on the wardrobe cards and outfit boards.
- Opaque PNGs, malformed data, original-photo fields, and unexpected entry fields were rejected in API tests; rejected multi-item batches cleaned up partial files.

This verifies the implementation and workflow, **not universal recognition accuracy on phone photographs**.

### Additional real-photograph trials — safeguards passed; automatic accuracy remains limited

Two licensed real flat-lay photographs were processed locally in the same browser workflow:

1. **Touching outfits on a tiled floor:** eight regions were returned. Two large connected-region warnings and one uncertain-category warning appeared. Confirm was disabled until all three warning acknowledgements were checked. No items were uploaded; cancellation stored nothing.
2. **Crowded clothing on a floral background:** only two regions were returned, with an uncertain-category acknowledgement required. This is explicitly **not** considered a successful complete detection. It demonstrates why busy backgrounds and overlapping clothing require reselection/manual correction. Nothing was uploaded.

These photographs and their licence/source notes are included under `tests/fixtures/`.

### Wardrobe CRUD and persistence — passed

- Confirmed items were added, listed, and opened.
- Name/material/formality edits were saved through both UI and API tests.
- Search by name/style and category filtering returned the expected items.
- Deletion removed both the database row and UUID image file.
- Recreating the app against the same data directory and restarting the actual process both preserved wardrobe data.
- Invalid attributes and nonexistent item/feedback IDs were rejected.

### Outfit recommendations — passed

- Generated outfits contained only IDs read from the current SQLite wardrobe; browser image URLs were checked against stored image URLs.
- Complete outfits used the best stored shoes when available; no shoes were invented when absent.
- A hoodie could serve as the main top when no base top existed, without appearing twice.
- Incomplete wardrobes returned a useful explanation rather than a fabricated outfit.
- The scoring test used identical palettes/weather for a coherent and an intentionally incompatible combination. Style, silhouette, material, pattern, and formality factors produced a meaningful score difference greater than 15 points.
- Weights were inspected: colour 8%, season/weather 6%, all nine weights total 100%. Temperature changed a fixed candidate by no more than the stated six-point season contribution.
- Two references (minimalist and streetwear) changed the winning real-wardrobe combination in an appropriate casual context. Reference IDs were included in API results and visible recommendation behaviour.
- Saving a reference did not add a wardrobe item.
- Like/dislike feedback was stored; feedback referencing invented items was rejected.
- Layout entries referenced exactly the selected stored items and their original aspect-ratio dimensions.
- A 54-item VM benchmark returned three outfits in **0.458 seconds**. Raspberry Pi 3 timing was not measured.

### Night schedule — passed with simulated/recording backend

- `21:59` was normal; `22:00` dimmed; `23:59`, midnight, and `05:59` remained in night mode; `06:00` restored normal brightness.
- Same-day ranges and equal start/end behaviour were checked.
- Dim writes used the configured 12% value; restore used 85%.
- Off mode wrote mode `off`/zero to the recording backend while health and database endpoints continued to work.
- Repeated scheduler evaluations did not repeatedly write unchanged hardware state.
- The first evaluation after manager creation always applies state, including after an application restart.
- Changed times/mode/brightness persisted in SQLite and survived process restart.
- Invalid times/brightness and unknown shutdown-like settings were rejected.
- No shutdown/suspend/reboot function exists in the night scheduler.

## Defects found and fixed during verification

The implementation was not assumed correct on its first run. Among the issues actually found and rerun were:

- Missing Chromium VM shared libraries — installed and browser tests rerun.
- Trouser leg-gap and overly broad hood cues — geometry corrected; six-item test rerun.
- Very close pale-cloth/floor colours — measured and documented as a CV limitation rather than claiming success.
- Available shoes sometimes omitted — complete-outfit candidate handling corrected.
- Large wardrobes/accessory scoring — bounded and restructured for lower CPU use.
- Mid-layer-only wardrobes — supported without duplicate items.
- Settings refresh could overwrite edits made while opening the page — dirty-form protection added and full suite rerun.
- Display defaults could skip the first hardware application after restart — explicit first-application state added.
- Real touching garments needed stronger warnings — large-region safeguards and mandatory acknowledgement added; real-photo tests added.
- Image dimensions are now checked before decoding pixels.
- Test-harness CSP-incompatible waits and incorrect `requests` JSON calls were corrected without weakening the application CSP.

## Not verified / hardware-specific work remaining

1. **Raspberry Pi 3B ARM deployment and performance.** Installation scripts were shell-syntax checked, but not run on a Pi. Run the manual installation and browser checks before enabling autostart.
2. **Physical touchscreen and landscape rotation.** Browser responsiveness was tested, not touch-controller calibration, gesture behaviour, or a specific panel’s rotation.
3. **Physical backlight/DPMS.** Only the simulated/recording backend was verified. Sysfs permissions, xrandr/Wayland support, actual off/on brightness, and touch wake behaviour require panel-specific tests.
4. **Interactive kiosk autostart on Raspberry Pi OS Desktop.** The service/kiosk scripts are supplied but were not run in a graphical Pi session in this headless VM.
5. **A separate physical main PC.** Real non-loopback LAN requests and authentication were tested inside the VM’s network namespace. Router client isolation, PC firewall, and Wi-Fi behaviour remain environment-specific.
6. **Recognition on the user’s own phone/floor/clothes.** The included real-photo trials expose limits. Evaluate a small batch first; do not expect reliable automatic separation of overlapping items or busy backgrounds.
7. **Long-term soak, power loss, SD-card endurance, and months of clock accuracy.** These were not simulated.
8. **Encrypted LAN transport.** Built-in PC Access is HTTP on a trusted LAN, not HTTPS. No internet-facing deployment was tested or intended.
9. **General fashion-AI understanding.** Recommendations are transparent compatibility heuristics driven by user-corrected attributes, not a learned fashion model. Material remains unknown unless supplied, and reference aesthetic/geometry estimates are editable suggestions.


## Checks run for the 4 December handoff

- `python -m py_compile run.py wardrobe/*.py tests/*.py` — passed.
- `node --check wardrobe/static/js/app.js` and `node --check wardrobe/static/js/processor.js` — passed.
- `bash -n scripts/*.sh` — passed.
- The supplied outfit engine was loaded and smoke-tested against an in-memory SQLite fixture using its actual ranking functions: one outfit was returned per request, the next request with the first combination excluded returned a different combination, and both skirt+top and dress-based recommendations were present. The nine supplied weights still total 100%.
- The backend category/style/pattern/material values were compared with the frontend option arrays: all 36 categories, 21 styles, 16 patterns, and 25 materials matched. Every category had a default outfit-role mapping.
- The SQLite schema was extracted and executed in memory. Favorite deduplication and the feedback rating constraints passed direct database checks.
- Synthetic one-garment source-photo fixtures were generated for the new multi-file browser regression test.
- **Not run:** Flask/API and Playwright browser tests. Flask and Werkzeug are not installed in the packaging environment. The Playwright Python package is present, but its Chromium executable is not, so an actual browser session could not be launched. Install `requirements-dev.txt` and the Playwright Chromium browser, then run `./scripts/test.sh` to execute the complete suite.
- No Raspberry Pi 3B hardware test was performed during this handoff.
