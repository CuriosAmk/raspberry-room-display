# Wardrobe Clock

A local-first Raspberry Pi landscape clock, private wardrobe, offline clothing import workflow, and multi-factor outfit recommender.

**Runtime on the Pi:** Python 3, Flask, SQLite, Argon2id, Pillow, one local HTTP application, vanilla JavaScript/CSS. No Node runtime, Docker, cloud account, message queue, ORM, AI API, or background model runs on the Pi.

**Image work on the main PC:** the browser decodes and processes the original photograph locally. Only explicitly confirmed transparent PNGs and editable metadata are sent to the Pi.

## Important scope, honestly

This is a working application, not a mockup. Its clock, database, authentication, LAN switch, imports, editing, references, recommendations, flat-lay boards, settings, and restart persistence are implemented and exercised by automated browser/API tests.

The clothing importer is **deterministic computer vision with geometry-assisted category suggestions**, not a general semantic fashion AI. It is designed for the requested photography setup: spaced garments lying flat, fully in frame, with even light and a reasonably contrasting, unpatterned floor. Category, fit, pattern, and style suggestions are editable. Material is set to `unknown` unless the user supplies it, because fabric composition cannot be measured reliably from ordinary pixels.

Touching/overlapping garments, very busy floors, hard shadows, and extremely low foreground/background contrast can fail. Large or uncertain regions produce warnings and must be acknowledged before upload. Use **Reselect**, **Add a missed item**, attribute correction, or **Discard**. A real crowded-photo test is included to demonstrate these limits; the project does not claim perfect automatic segmentation on arbitrary photographs.

## Feature summary

- Responsive landscape clock with a bundled **genuine CC0 panoramic mountain photograph** or a persistent **pure-black background with white time/date**, local touch-revealed controls, and a black clothing icon on white.
- Small-screen layout tested at **800×480**, as well as desktop layouts. No fixed output resolution is assumed.
- Configurable overnight dimming or display-off schedule, using the Pi’s local system time. The application and server never shut down for night mode.
- Loopback-only touchscreen server on `127.0.0.1:5000`.
- Separate LAN wardrobe listener on port `8080`, started and stopped by the Pi’s **PC Access** switch. OFF closes the actual socket and is the default after every restart.
- First-run website password, Argon2id hashes, signed expiring sessions, CSRF tokens, login throttling, security headers, private-IP restrictions, and no default credentials.
- Local multi-item floor modelling, connected-component separation, transparent PNG extraction, dominant palette/texture analysis, category suggestions, warning review, and manual region correction.
- SQLite wardrobe with search, category filters, editing, deletion, transparent-image display, and persistent image files.
- One-at-a-time outfit recommendations: each press gives a different highly ranked combination before the app starts a fresh round.
- Persistent favourite outfits: press **I like this** to save a combination in the local SQLite database, revisit it in **Favorites**, or remove it later. Saving also counts as positive recommendation feedback.
- Reversible feedback: **I like this** and **Not for me** are mutually exclusive toggles. Pressing the selected action again clears the rating; a cleared like is removed from Favorites. Removing a favorite also clears its positive feedback.
- Nine-factor outfit ranking, optional temperature, occasion selection, style references, feedback, explanations, and real-item flat-lay layouts.
- No generated clothing, models of people, external tunnels, or required weather service.

## Folder structure

```text
wardrobe-clock/
├── run.py                         # loopback application entry point
├── requirements.txt               # small production dependency set
├── requirements-dev.txt           # tests only; not needed on the Pi
├── README.md
├── docs/
│   └── TEST_REPORT.md             # actual VM results and hardware test scope
├── wardrobe/
│   ├── __init__.py                # app factory, validated API, CRUD, uploads
│   ├── auth.py                    # Argon2id, sessions, CSRF, rate limiting
│   ├── db.py                      # SQLite schema and persistence
│   ├── display.py                 # schedule + sysfs/xrandr/simulated backends
│   ├── outfits.py                 # candidate generation, nine-factor ranking
│   ├── remote.py                  # independently started/stopped LAN server
│   └── static/
│       ├── index.html             # clock, wardrobe, import, references, settings
│       ├── css/app.css            # responsive product UI and light animations
│       ├── js/app.js              # application workflows
│       ├── js/processor.js        # PC-only local CV and reference analysis
│       └── assets/                # local CC0 photograph, icon, attribution
├── scripts/
│   ├── install_vm.sh
│   ├── install_pi.sh
│   ├── enable_autostart.sh
│   ├── enable_backlight.sh
│   ├── start_kiosk.sh
│   └── test.sh
└── tests/
    ├── fixtures/                  # synthetic fixtures + licensed real-photo trials
    ├── test_application.py
    ├── test_auth.py
    ├── test_remote_listener.py
    ├── test_display.py
    ├── test_outfits.py
    ├── test_browser_e2e.py
    └── make_fixtures.py
```

`data/` is created at runtime and contains `wardrobe.sqlite3`, `secret_key`, `images/`, and `references/`. Keep it private and back it up. Production test/demo clothing is not seeded.

## Run in the current VM

The available test VM was inspected as **Debian 13, x86_64, Python 3.13**, with no physical display exposed. From the delivered project directory:

```bash
cd /home/user/wardrobe-clock
./scripts/install_vm.sh
.venv/bin/python run.py
```

Open:

```text
http://127.0.0.1:5000
```

The startup log must say that PC Access is OFF. Stop with `Ctrl+C`.

To use an isolated data directory or different ports:

```bash
WARDROBE_DATA_DIR=/home/user/wardrobe-clock/data \
WARDROBE_LOCAL_PORT=5000 \
WARDROBE_REMOTE_PORT=8080 \
WARDROBE_DISPLAY_BACKEND=simulated \
.venv/bin/python run.py
```

`auto` is the normal display default. In a VM without backlight or X display it falls back to `simulated`, reported honestly in Settings.

## First-run and PC browser access

1. On the Pi touchscreen, open the clothing icon → **Settings → Website password**.
2. Create a password of at least 10 characters. This is unrelated to the Linux account password.
3. Turn **PC Access ON**. It cannot be enabled before a website password exists.
4. The Pi displays a URL such as `http://192.168.1.50:8080`. Open exactly that URL on the main PC and log in.
5. Manage the wardrobe, process imports, save references, or request recommendations.
6. Turn **PC Access OFF** when finished. The remote listener closes; the touchscreen application remains available.

The Pi and PC must be on the same trusted LAN. Port `5000` is intentionally not a LAN address; use the displayed port `8080` URL. There is no internet exposure, dynamic DNS, cloud relay, or automatic tunnel. A router/firewall with client isolation can still block PC-to-Pi connections; see Troubleshooting.

**Transport note:** the built-in LAN server uses HTTP. Passwords and images are protected from unauthenticated network users by the login/session design, but HTTP is not encrypted against a hostile device on the same network. Use only a trusted home LAN. Do not port-forward port 8080 or expose it through a tunnel.

### Accessing PC Access from outside a VM (important)

The app listens on `0.0.0.0:8080` inside the VM when PC Access is ON, but the VM network must make that listener reachable. A VM's NAT address is not automatically a LAN address.

**Option A — bridged networking, recommended for access from any LAN device:**

1. Shut down or pause the VM. In VirtualBox open **Settings → Network → Adapter 1**, select **Attached to: Bridged Adapter**, and choose the host's actual Wi-Fi/Ethernet adapter. In VMware choose **Bridged** instead of NAT.
2. Start/reconnect the VM and run `hostname -I`. Use an address on the same subnet as the host, normally something like `192.168.1.x` or `192.168.0.x`.
3. Turn PC Access OFF and ON to refresh the displayed URL, then browse to `http://THAT_VM_IP:8080` while it remains ON.
4. If both NAT and bridged adapters remain enabled, the displayed URL may belong to the NAT adapter. Use the bridged address shown by `ip -brief address`, or disable the NAT adapter.

**Option B — keep NAT and forward only host-to-VM access (VirtualBox):**

1. Open **VM Settings → Network → Adapter 1 (NAT) → Advanced → Port Forwarding**.
2. Add TCP rule: Host IP `127.0.0.1`, Host Port `18080`, Guest IP the VM address from `hostname -I` (commonly `10.0.2.15`), Guest Port `8080`.
3. With PC Access ON, open `http://127.0.0.1:18080` **on the host**, not inside the VM. This configuration is for the host only; use bridged networking for other physical devices.

VMware NAT has a similar **Virtual Network Editor → VMnet8 → NAT Settings → Port Forwarding** option. QEMU can use `hostfwd=tcp:127.0.0.1:18080-:8080`.

Before changing the VM network, verify the listener inside the VM:

```bash
hostname -I
ip route
ss -ltnp | grep ':8080'       # expected: 0.0.0.0:8080 while ON
curl -i http://127.0.0.1:8080/api/auth/state
```

The curl command should return HTTP 200 JSON. If it does not, PC Access is off, the password/setup step is incomplete, or the app is not running. If it succeeds but the host cannot connect, the cause is VM routing, host/guest firewalling, or router client isolation—not the website login.

Common address clues: `10.0.2.15` is normally VirtualBox NAT; `192.168.56.x` is normally VirtualBox host-only; `169.254.x.x` means DHCP did not provide a normal network address. A `192.168.56.x` host-only address may work from the host but not from other LAN devices.

## Raspberry Pi 3B installation

Use a current Raspberry Pi OS Desktop image and copy this folder to `/home/pi/wardrobe-clock`. Then:

```bash
cd /home/pi/wardrobe-clock
chmod +x scripts/*.sh
./scripts/install_pi.sh
```

Test manually before enabling autostart:

```bash
.venv/bin/python run.py
```

Open `http://127.0.0.1:5000` in the Pi desktop browser. Check the clock, create the website password, and verify Settings reports the intended display backend.

### Touchscreen and landscape orientation

The application uses the browser viewport (`100dvh`), responsive grids, `clamp()` clock typography, and a compact bottom navigation bar below 620 px height. It does not assume 800×480, 1024×600, or 1080p.

Check the actual output and connected name:

```bash
xrandr --current
xrandr --query
```

Prefer Raspberry Pi OS **Preferences → Screen Configuration** to select landscape/normal rotation. On X11, a typical already-landscape HDMI output needs no rotation:

```bash
xrandr --output HDMI-1 --rotate normal
```

Use the connected name printed by `xrandr`; it may be `HDMI-A-1`, `DSI-1`, or something else. If a panel is physically mounted upside down, use the vendor’s normal/180-degree setting rather than guessing a left/right rotation.

For an official Raspberry Pi touchscreen, `/boot/firmware/config.txt` can use the display driver’s landscape setting, commonly:

```ini
display_lcd_rotate=0
```

Reboot after changing firmware display settings. `display_lcd_rotate` also coordinates supported official touch input. For USB/HDMI touchscreens, map input to the correct output after rotation:

```bash
xinput list
xinput map-to-output "YOUR_TOUCH_DEVICE_NAME" HDMI-1
```

Touch-controller calibration/rotation is hardware-specific. Test tapping all four corners and the bottom navigation before kiosk use.

### Automatic startup after boot

After manual testing:

```bash
cd /home/pi/wardrobe-clock
./scripts/enable_autostart.sh
```

This installs and enables `wardrobe-clock.service` and a desktop autostart entry that waits for the local health endpoint before opening Chromium in kiosk mode.

```bash
systemctl status wardrobe-clock.service
journalctl -u wardrobe-clock.service -n 100 --no-pager
```

To restart or disable it:

```bash
sudo systemctl restart wardrobe-clock.service
sudo systemctl disable --now wardrobe-clock.service
rm ~/.config/autostart/wardrobe-clock.desktop
```

PC Access always starts OFF after a service or Pi restart.

## Clock background

Open **Settings → Clock background** on the touchscreen. Leave the switch off for the bundled mountain photograph, or turn on **Black background with white clock** for a pure-black screen with white time/date. The setting saves immediately in SQLite and survives application/Pi restarts. The wardrobe, settings and fullscreen controls remain available, and the night schedule continues to dim or blank the display normally.

## Night display schedule

The default three-time schedule is **22:00 start dimming → 00:00 reach 1% → 06:00 reset to 100%**. Dim mode begins at 100% at the start time, fades linearly until it reaches exactly 1% at the target time, holds at 1% between the target and reset times, and returns to 100% at reset. The three times may cross midnight; they must be distinct and in start → target → reset order within a single 24-hour cycle. During dim mode, the browser requests a Screen Wake Lock where supported so Android does not time out the display while brightness is low. There is no separate night-brightness slider.

The scheduler checks local system time every 20 seconds and updates brightness only when the rounded percentage changes. Set the device timezone correctly:

```bash
timedatectl
sudo timedatectl set-timezone Europe/Berlin
```

Display backends:

1. **`sysfs`** — `/sys/class/backlight/*`, preferred for Raspberry Pi DSI/official panels. It writes the calculated brightness percentage, or zero for off.
2. **`xrandr`** — connected X11 output, using software brightness and DPMS off. A manual touch/input wakes the display.
3. **`termux-api`** — Android brightness control through `termux-brightness`. Install the Termux:API companion app from the same source as Termux, install its package with `pkg install termux-api`, and grant Termux:API **Modify system settings** permission in Android Settings. Disable Android adaptive brightness for predictable values. Android brightness is translated to its 0–255 range; 1% is approximately level 3.
4. **`simulated`** — browser dim indication only, used when no controllable hardware is available. It does not change physical brightness.

For a permission-denied Pi backlight device:

```bash
./scripts/enable_backlight.sh
# log out/in, restart the service, then test on the actual panel
```

Explicit Pi configuration is available when needed:

```bash
WARDROBE_DISPLAY_BACKEND=sysfs \
WARDROBE_BACKLIGHT_PATH=/sys/class/backlight/10-0045 \
.venv/bin/python run.py
```

or for X11:

```bash
DISPLAY=:0 WARDROBE_DISPLAY_BACKEND=xrandr \
WARDROBE_DISPLAY_OUTPUT=HDMI-1 .venv/bin/python run.py
```

**Off mode is intentionally different from dim mode.** The first time is the time to blank the display. On Pi `sysfs`/`xrandr` displays, the panel is switched off; on Android/Termux, the app uses the existing black-screen behaviour by setting brightness to zero and showing its manual-wake overlay. The phone and app continue running. In either case, the display remains blank after the reset time and does not automatically restore. Wake it manually; the next touch on the black screen tells the app to restore 100%. The off latch is stored in SQLite, so restarting the app does not unexpectedly turn the display back on. In Off mode, only the first time controls when the black screen starts; the 1% target and reset times are used by Dim mode and do not wake an Off-mode display.

For Android, install the Termux:API companion app from the same source as Termux, install its package with `pkg install termux-api`, and grant Termux:API **Modify system settings** permission in Android Settings. Disable Android adaptive brightness for predictable values. Android brightness is translated to its 0–255 range; 1% is approximately level 3 and Off mode uses level 0. If the Termux server should continue running while the screen is black, acquire Termux's CPU wake lock before starting it:

```bash
termux-wake-lock
.venv/bin/python run.py
```

Release the wake lock when you stop using the app with `termux-wake-unlock`. Android Off mode does not shut down the phone and does not invoke a privileged Android screen-lock command; it deliberately keeps the existing black-screen/manual-wake experience.

The scheduler never shuts down or reboots the operating system. SQLite, authentication, the local application, and any deliberately enabled PC Access listener continue running.

Physical backlight behaviour, DPMS wake-up, Android permission requirements, and touch-after-blank behaviour must be verified on the actual device. See `docs/TEST_REPORT.md`.

## Local image-processing workflow

### Where it runs

Everything before confirmation runs in the **main PC browser** in `processor.js`, using Canvas, typed arrays, and local JavaScript. There are no external scripts, model downloads, remote APIs, or PC helper processes. The Pi does not run OpenCV, rembg, ONNX, Torch, or any recognition model.

1. `createImageBitmap` decodes each selected JPEG/PNG/WebP locally. The file picker accepts up to 16 photos at once, and the browser processes them one by one so each source retains its own canvas for later corrections. A single photo may also contain several garments.
2. Border pixels build a robust floor model with colour clusters and a global constraint.
3. Foreground masks undergo small morphology operations and connected-component detection; separate garments become separate regions.
4. Each region is cropped and emitted as an antialiased transparent PNG.
5. Colour clustering estimates dominant colours. Edge/colour variation estimates solid/texture/pattern cues.
6. Row-width profiles, leg gaps, extent, aspect ratio, hood geometry, and front-opening cues suggest a category/role and fit. Confidence is visible.
7. The user inspects every item, corrects attributes, discards mistakes, or draws a region around one missed/connected garment.
8. Warned regions require an inspection acknowledgement. **Confirm and Upload** then sends only `{image, metadata}` entries. Up to 24 reviewed clothing pieces are saved per batch; larger reviews should be split across imports.

The source `File` and source canvas stay in browser memory. The batch API rejects original-photo/unexpected fields. On the Pi, Pillow decodes and validates the confirmed image, requires real alpha transparency, checks dimensions before pixel decoding, writes a UUID-named PNG, and commits metadata to SQLite. Cancelling makes no batch request and stores nothing.

### Getting useful results

- Use a plain floor that visibly contrasts with every garment.
- Leave a hand-width between items; avoid touching sleeves, hangers, shoes, and trousers.
- Avoid hard shadows and keep all items inside the photograph.
- Start with sensitivity `1.0`; retry with a higher value only if contrast is low.
- If a region contains two pieces, use **Reselect** around one, discard the combined region, and add the other separately.
- Check category, role, material, fit, formality, and warmth. These fields materially improve recommendations.

A heavily patterned bedspread/floor or touching garments is not a reliable automatic input. This is a practical offline CV solution, not a substitute for a dedicated fashion segmentation model.

## Outfit recommendation logic

The recommender enumerates only stored wardrobe items: a dress or top+bottom base (including skirts), optional mid/outer layers, the best stored shoes when available, and an optional accessory. A mid layer such as a hoodie can serve as the main top if no base top exists. Dresses are complete bases and are not paired with a separate bottom. Duplicate item IDs are forbidden.

Each candidate receives nine normalised factor scores:

| Factor | Weight | What it evaluates |
|---|---:|---|
| Style compatibility | 17% | coherent/cross-compatible aesthetics, not colour |
| Silhouette & proportions | 15% | slim/relaxed/oversized balance, cropped/longline/wide relationships |
| Formality & occasion | 13% | internal consistency and distance from the selected occasion |
| Layer construction | 12% | bulk under outerwear, longline/crop conflicts, layer roles |
| Material & texture | 10% | texture harmony and known incompatible combinations |
| Pattern coordination | 9% | quiet anchors vs competing stripes/checks/graphics |
| Colour harmony | 8% | neutrals, tonal, analogous, contrast relationships |
| Season & temperature | 6% | seasons and aggregate warmth; blank temperature still works |
| Personal/reference affinity | 10% | selected reference, palette, fit/formality/layering, prior feedback |

Colour and weather therefore cannot dominate. Layer construction does not give temperature a second vote. Material `unknown` receives a neutral-cautious score rather than an invented fabric prediction.

Large searches are bounded: each clothing role retains a broad candidate pool, base candidates are pre-ranked, layer/shoe choices are capped, and accessories are scored over the strongest 420 core candidates. Each request returns one highest-ranked combination that has not already been shown in the current recommendation round. The browser remembers shown combinations for the current page session and starts a fresh round when its candidate pool is exhausted. A VM benchmark from the earlier three-result implementation is not a Raspberry Pi 3 timing guarantee.

Style references are analysed locally for palette, contrast, texture, foreground proportions, possible layering, and an editable starting aesthetic/formality. Correct these suggestions before saving. References never become wardrobe items. The selected reference changes the personal affinity score; an occasion still matters, so a streetwear reference is not expected to override a formal request.

The short explanation mentions only useful visible factors. Flat-lay boards use the stored transparent images, preserve each image’s aspect ratio inside role-based boxes, add subtle CSS shadows, and never generate replacement garments.

## Tests

After installing development dependencies:

```bash
cd /home/user/wardrobe-clock
.venv/bin/pip install -r requirements-dev.txt
.venv/bin/python -m playwright install chromium
# On Debian/Ubuntu, if shared libraries are missing:
sudo .venv/bin/python -m playwright install-deps chromium
./scripts/test.sh
```

Latest complete run in the available VM:

```text
17 passed in 20.69s
```

The suite includes real Chromium workflows and real TCP listener checks, not only unit tests. See **`docs/TEST_REPORT.md`** for the exact tested behaviours, real-photo outcomes, and what remains hardware-specific.

## Backup and recovery

Stop the service before a simple consistent file backup:

```bash
sudo systemctl stop wardrobe-clock.service
cp -a /home/pi/wardrobe-clock/data /home/pi/wardrobe-clock-backup-$(date +%F)
sudo systemctl start wardrobe-clock.service
```

Restore that `data/` directory only while the service is stopped, then restart. Do not share `secret_key` or the database password hash publicly.

### Forgotten website password

Physical/local administration can reset website authentication without deleting clothes:

```bash
sudo systemctl stop wardrobe-clock.service
cd /home/pi/wardrobe-clock
.venv/bin/python - <<'PY'
import sqlite3
con = sqlite3.connect('data/wardrobe.sqlite3')
con.execute('DELETE FROM users')
con.commit(); con.close()
PY
rm -f data/secret_key       # invalidates existing website sessions
sudo systemctl start wardrobe-clock.service
```

Create a new password in local Settings. This does not change the Linux password or wardrobe items.

## Troubleshooting

### Installation/startup

- **`externally-managed-environment`:** use the supplied `.venv` installer; do not force system-wide pip.
- **Chromium missing:** `sudo apt install chromium`; the kiosk script also recognises `chromium-browser`.
- **Port already in use:** choose `WARDROBE_LOCAL_PORT=5001` and/or `WARDROBE_REMOTE_PORT=8081`, then update kiosk/proxy bookmarks accordingly.
- **Database is locked:** run only one application instance per data directory. SQLite WAL allows browser readers, but two app services are not supported.
- **Data disappeared:** check that `WARDROBE_DATA_DIR` points to the same absolute directory in manual and systemd runs.

### PC/network access

- **Switch refuses to turn ON:** create the website password first.
- **PC cannot connect:** confirm the switch is ON, use the displayed port-8080 URL, check `hostname -I`, and disable Wi-Fi client isolation. Test `curl http://PI_IP:8080/api/health` from the PC; it should require authentication for wardrobe APIs, not be unreachable.
- **Connection works on the Pi but not the PC:** port 5000 is loopback-only by design. Use 8080. Check router AP isolation and host firewall rules.
- **After OFF the page still appears cached:** an already rendered browser page may remain visible, but new API/network requests fail because the socket is closed. Refresh to confirm.
- **No internet is required:** do not enable router port forwarding or a cloud tunnel.

### Authentication

- **Incorrect password:** check keyboard layout/caps lock. Five failures per IP in five minutes trigger a cool-down; wait for the shown retry interval.
- **CSRF error:** reload the page to obtain a fresh session token, then log in again.
- **Logged out:** sessions expire after 12 hours or when the data `secret_key` is reset.
- **Password recovery:** use the local procedure above; there is deliberately no default password or remote reset bypass.

### Clothing import

- **No garments found:** use a less patterned floor, increase contrast/light, separate items, and retry sensitivity. Use **Add a missed item** as a fallback.
- **Floor included in a cut-out:** lower sensitivity, reduce shadows, or reselect a tighter region.
- **Several clothes combined:** do not accept it as one garment. Reselect each region or discard it; warned items require acknowledgement.
- **Category/material is wrong:** correct it in the preview. Material is deliberately `unknown` by default; no fake fibre inference is made.
- **Transparent image rejected:** use the built-in processor rather than uploading an opaque image to the API. Confirmed images must be real transparent PNGs.
- **Large upload fails:** confirm fewer items per batch; the request limit is 90 MB and each encoded image has a separate safety limit.

### Display/performance

- **Settings says `simulated`:** no writable backlight or usable X11 output was detected. Physical dimming is not being claimed.
- **Backlight permission denied:** run `enable_backlight.sh`, log out/in, and restart the service.
- **HDMI does not dim in Wayland:** `xrandr` cannot control every Wayland driver. Prefer sysfs backlight where available, or test the desktop’s supported display-power mechanism.
- **Slow recommendations:** correct wardrobe attributes, keep images reasonably sized, and avoid running PC processing on the Pi. PC browser CV is intentionally not part of the Pi runtime.
- **Inspect errors:** `journalctl -u wardrobe-clock.service -n 100 --no-pager`; browser developer tools can be used on the PC without enabling any remote debugging port on the Pi.

## Photograph and fixture credits

The clock background is Alice Donovan Rouse’s CC0 “Mountain sunrise”, bundled locally with attribution in `wardrobe/static/assets/LICENSE.txt`. Real test-photo credits and licences are in `tests/fixtures/LICENSES.txt`. Test garments are never seeded into the production wardrobe.


## Wardrobe and outfit updates

- Clothing uses nine broad categories (Tops, Knitwear, Trousers, Shorts, Skirts, Dresses, Outerwear, Shoes and Accessories). Put the specific garment type in the item name; older category values are automatically normalized.
- Outfit recommendations can combine tops with trousers, jeans, shorts, or skirts, and can recommend dresses as complete outfits with suitable layers, shoes, and accessories. Each press returns one unseen combination until the available set has been explored.
- The Add clothes screen accepts up to 16 photographs at once. Each photo is processed independently in the browser, so several single-garment photos can be reviewed and confirmed together. A single flat-lay containing multiple garments is still supported.
- “I like this” and “Not for me” are toggleable. Selecting “I like this” adds the combination to Favorites; pressing it again clears the selection and removes that favorite. “Not for me” can also be selected or cleared.


## Clothing categories and outfit layering

The wardrobe now uses nine broad categories: Tops, Knitwear, Trousers, Shorts, Skirts, Dresses, Outerwear, Shoes and Accessories. Put the specific garment type in its name (for example, “Black hoodie”, “Grey pullover” or “Brown leather jacket”). Existing detailed category values are migrated automatically when the app starts; clothing images, fit, material, style, pattern and outfit roles are preserved.

A normal top can be worn under one knitwear item, and outerwear can be added over it. The recommender never stacks two knitwear items. When a wardrobe contains no base top, one hoodie or pullover may serve as the main top, but a second knitwear item is not added. In the outfit flat-lay, base top, knitwear and outerwear are shown in separate labelled columns so the layering order is clear.

Background cut-outs keep transparent pixels transparent during edge smoothing, and the segmentation mask is no longer morphologically closed. This prevents the image processor from painting the floor back into narrow open gaps such as the space between trouser legs.
