# Room Clock + Outfit of the Day (Raspberry Pi)

A landscape touchscreen clock on a time-of-day panorama. Tap it → icons appear. The white
T-shirt tile opens **Outfit**: today's outfit (weather-aware flat lay), your wardrobe, and
the **Host website** switch. With hosting on you open the site on your PC, add clothes, and
the PC does the heavy lifting (background removal + recognising the piece) **before** anything
is sent to the Pi.

## How the pieces work

| Thing | How |
| --- | --- |
| Clock / panorama | Procedural SVG panorama, sky, sun/moon and stars follow the real time. Pans as you move between screens. |
| Add clothes | On your PC: photo → background removed in the browser (`@imgly/background-removal`, WebGPU/WASM) → you see the cut-out on a checkerboard → type is auto-detected (CLIP in the browser) → **you confirm** → only the cut-out is uploaded. |
| Outfit | Warmth vs. forecast (Open-Meteo, no API key), colour harmony, formality match, rain rules, avoids what you wore in the last days. "Another" shows the next best one, "Wear this" remembers it. |
| Remote access | **Off by default.** The switch lives in Outfit → Remote on the Pi. While off, the PC login is refused and existing PC sessions stop working. While on you need the password. |
| Night | Settings → Night mode: **Dim** (dark but readable) or **Off** (black, tap to peek 20 s), default 22:00 → 06:00. Also tries to set the real backlight. Sleep tile = go dark right now, tap to wake. |

### Security model
* The Pi's own browser signs in with the secret `data/kiosk.key` (no password needed).
* Your PC signs in with a password you choose **on the Pi's touchscreen** (stored as a scrypt hash). It can't be set or changed remotely.
* Remote sessions only work while hosting is on; changing the password signs all PCs out.
* Login attempts are throttled. It is plain HTTP on your LAN — don't expose it to the internet.
* On a brand-new install, until a password exists, the first browser to open `/` becomes the kiosk. Set the password right after first boot (Outfit → Remote → flip the switch).

## Install on the Pi (Raspberry Pi OS, Pi 3B is fine)

```bash
sudo apt update && sudo apt install -y postgresql chromium-browser curl openssl
# Node 20+ (e.g. via NodeSource or nvm)

sudo -u postgres psql -c "ALTER USER postgres PASSWORD 'postgres';"
sudo -u postgres psql -c "CREATE DATABASE app_db;"

git clone <this project> ~/roomclock && cd ~/roomclock
echo 'DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/app_db' > .env
npm install
npx drizzle-kit push        # creates the tables
npm run build               # (takes a few minutes on a Pi 3B – or build on your PC and copy .next)

sudo cp pi/roomclock.service /etc/systemd/system/    # edit User / path first
sudo systemctl daemon-reload && sudo systemctl enable --now roomclock

chmod +x pi/kiosk.sh        # then autostart pi/kiosk.sh with the desktop session
```

Optional (real backlight control at night): `sudo cp pi/90-backlight.rules /etc/udev/rules.d/` and reboot.

Rotate the screen to landscape in Raspberry Pi OS (Screen Configuration, or `wlr-randr --transform 90`). The UI scales with the shorter screen side, so any ≈3.5"–7" panel works (designed for 480×320).

## Use it
1. Tap the clock → tap the **T-shirt** → **Remote** tab → flip **Host website**. The first time you choose a password.
2. On your PC open the address it shows (e.g. `http://raspberrypi.local:3000`) and sign in.
3. Drop a photo of a piece laid on the floor. Wait for the cut-out, check it, press **Looks good – add to wardrobe**.
4. In the Settings screen pick your city so the outfit knows the weather.

The first photo on a PC downloads the AI models (~80 MB + ~90 MB, cached afterwards), so that PC needs internet access once.
