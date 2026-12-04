import io
import json
import os
import socket
import subprocess
import sys
import time
from pathlib import Path
from urllib.parse import urlparse

import pytest
import requests
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / "tests" / "fixtures" / "multi-clothes.jpg"
REFERENCE = ROOT / "tests" / "fixtures" / "style-reference.jpg"
SINGLE_TSHIRT = ROOT / "tests" / "fixtures" / "single-tshirt.jpg"
SINGLE_JEANS = ROOT / "tests" / "fixtures" / "single-jeans.jpg"
ARTIFACTS = ROOT / "tests" / "artifacts"


def free_port():
    sock = socket.socket(); sock.bind(("127.0.0.1", 0)); port = sock.getsockname()[1]; sock.close(); return port


class Server:
    def __init__(self, data, log):
        self.data, self.log = data, log
        self.port, self.remote_port = free_port(), free_port()
        self.proc = None
        self.start()

    def start(self):
        env = os.environ.copy()
        env.update(WARDROBE_DATA_DIR=str(self.data), WARDROBE_LOCAL_PORT=str(self.port),
                   WARDROBE_REMOTE_PORT=str(self.remote_port), WARDROBE_DISPLAY_BACKEND="simulated")
        self.log_handle = open(self.log, "a")
        self.proc = subprocess.Popen([sys.executable, "run.py"], cwd=ROOT, env=env,
                                     stdout=self.log_handle, stderr=subprocess.STDOUT)
        deadline = time.time() + 15
        while time.time() < deadline:
            if self.proc.poll() is not None: raise RuntimeError("Server exited; see e2e-server.log")
            try:
                if requests.get(self.url + "/api/health", timeout=.3).status_code == 200: return
            except requests.ConnectionError: time.sleep(.08)
        raise RuntimeError("Server did not start")

    def stop(self):
        if self.proc and self.proc.poll() is None:
            self.proc.terminate()
            try: self.proc.wait(timeout=5)
            except subprocess.TimeoutExpired: self.proc.kill(); self.proc.wait()
        if getattr(self, "log_handle", None): self.log_handle.close()

    def restart(self):
        self.stop(); self.start()

    @property
    def url(self): return f"http://127.0.0.1:{self.port}"


def alpha_stats(image_element):
    return image_element.evaluate("""async img=>{await img.decode();const c=document.createElement('canvas');c.width=img.naturalWidth;c.height=img.naturalHeight;const x=c.getContext('2d');x.drawImage(img,0,0);const d=x.getImageData(0,0,c.width,c.height).data;let min=255,max=0,transparent=0;for(let i=3;i<d.length;i+=4){min=Math.min(min,d[i]);max=Math.max(max,d[i]);if(d[i]===0)transparent++;}return {min,max,transparent,w:c.width,h:c.height};}""")


def test_complete_browser_workflow(tmp_path):
    if not FIXTURE.exists(): subprocess.run([sys.executable, "tests/make_fixtures.py"], cwd=ROOT, check=True)
    ARTIFACTS.mkdir(exist_ok=True)
    log = ARTIFACTS / "e2e-server.log"; log.write_text("")
    server = Server(tmp_path / "live-data", log)
    browser = None
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            page = browser.new_page(viewport={"width": 1280, "height": 800})
            errors, batch_payloads = [], []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.on("console", lambda message: errors.append("console: " + message.text) if message.type == "error" else None)
            page.on("request", lambda request: batch_payloads.append(request.post_data) if request.url.endswith("/api/items/batch") else None)
            page.goto(server.url, wait_until="networkidle")
            assert page.locator("#clock-screen").is_visible()
            assert ":" in page.locator("#clock-time").inner_text()
            assert "2026" in page.locator("#clock-date").inner_text() or page.locator("#clock-date").inner_text() != "Loading date"
            page.screenshot(path=str(ARTIFACTS / "e2e-clock.png"))
            page.locator("#open-wardrobe").click(); page.wait_for_timeout(350)
            assert page.locator("#view-recommend").is_visible()
            category_values = page.locator("#category-filter option").evaluate_all("es=>es.map(e=>e.value).filter(Boolean)")
            assert category_values == ["top", "knitwear", "trousers", "shorts", "skirt", "dress", "outerwear", "shoes", "accessory"]
            page.locator(".nav-button[data-view=import]").click(); page.wait_for_timeout(250)
            page.locator("#photo-input").set_input_files(str(FIXTURE))
            page.locator("#import-review").wait_for(state="visible", timeout=120000)
            assert page.locator(".detected-card").count() == 6
            assert page.locator(".detected-card [data-field=category]").evaluate_all("es=>es.map(e=>e.value)").count("trousers") == 2
            assert len(batch_payloads) == 0
            for element in page.locator(".detected-preview img").all():
                stats = alpha_stats(element)
                assert stats["min"] == 0 and stats["max"] == 255 and stats["transparent"] > 100

            # Exercise the real local manual-region correction before cancelling.
            page.locator("#add-region").click()
            box = page.locator("#region-canvas").bounding_box()
            page.mouse.move(box["x"] + box["width"] * .035, box["y"] + box["height"] * .06)
            page.mouse.down()
            page.mouse.move(box["x"] + box["width"] * .30, box["y"] + box["height"] * .46, steps=8)
            page.mouse.up()
            page.locator(".detected-card").nth(6).wait_for(timeout=120000)
            page.locator("#cancel-import").click(); page.wait_for_timeout(200)
            assert len(batch_payloads) == 0
            assert requests.get(server.url + "/api/items").json()["count"] == 0

            # Process again and confirm: exactly one request, only cut-outs + metadata.
            page.locator("#photo-input").set_input_files(str(FIXTURE))
            page.locator("#import-review").wait_for(state="visible", timeout=120000)
            assert page.locator(".detected-card").count() == 6
            page.screenshot(path=str(ARTIFACTS / "e2e-review.png"), full_page=True)
            page.locator("#confirm-upload").click()
            page.locator("#view-wardrobe.active").wait_for(timeout=120000)
            page.wait_for_timeout(500)
            assert len(batch_payloads) == 1
            payload = json.loads(batch_payloads[0])
            assert set(payload) == {"items"} and len(payload["items"]) == 6
            assert all(set(entry) == {"image", "metadata"} for entry in payload["items"])
            assert all(entry["image"].startswith("data:image/png;base64,") for entry in payload["items"])
            assert "multi-clothes.jpg" not in batch_payloads[0] and "source_photo" not in batch_payloads[0]
            assert page.locator(".clothing-card").count() == 6
            stored = requests.get(server.url + "/api/items").json()["items"]
            assert len(stored) == 6
            for item in stored:
                response = requests.get(server.url + item["image_url"])
                image = Image.open(io.BytesIO(response.content))
                assert image.mode == "RGBA" and image.getchannel("A").getextrema() == (0, 255)

            # Edit, search and category filtering through the visible application.
            page.locator(".clothing-card", has_text="Hoodie").click()
            page.locator("#edit-fields [data-field=name]").fill("Forest wool hoodie")
            page.locator("#edit-fields [data-field=material]").select_option("wool")
            page.locator("#edit-form button[type=submit]").click()
            page.locator("#edit-modal").wait_for(state="hidden")
            page.locator("#wardrobe-search").fill("Forest wool"); page.wait_for_timeout(500)
            assert page.locator(".clothing-card").count() == 1
            page.locator("#wardrobe-search").fill(""); page.wait_for_timeout(400)
            page.locator("#category-filter").select_option("trousers"); page.wait_for_timeout(350)
            assert page.locator(".clothing-card").count() == 2
            page.locator("#category-filter").select_option(""); page.wait_for_timeout(350)

            # Actual recommendation board uses stored images and exposes several factors.
            page.locator(".nav-button[data-view=recommend]").click(); page.locator("#temperature").fill("12")
            page.locator("#recommend-form button").click()
            page.locator(".outfit-card").first.wait_for(timeout=120000)
            assert page.locator(".outfit-card").count() == 1
            # Both reactions are reversible. A like creates a favorite; clicking
            # the selected action again clears it. Dislike can be toggled too.
            with page.expect_response(lambda r: r.url.endswith("/api/outfits/feedback") and r.request.method == "POST") as like_response:
                page.locator(".outfit-card .feedback[data-rating='1']").click()
            assert like_response.value.json()["rating"] == 1
            assert page.locator(".outfit-card .feedback[data-rating='1']").get_attribute("aria-pressed") == "true"
            with page.expect_response(lambda r: r.url.endswith("/api/outfits/favorites") and r.request.method == "GET"):
                page.locator(".nav-button[data-view=favorites]").click()
            assert page.locator("#favorite-outfits .outfit-card").count() == 1
            # Switching sections preserves the currently displayed recommendation;
            # use that same combination to verify the Like toggle truly clears it.
            page.locator(".nav-button[data-view=recommend]").click()
            with page.expect_response(lambda r: r.url.endswith("/api/outfits/feedback") and r.request.method == "POST") as clear_like:
                page.locator(".outfit-card .feedback[data-rating='1']").click()
            assert clear_like.value.json()["rating"] == 0
            assert page.locator(".outfit-card .feedback[data-rating='1']").get_attribute("aria-pressed") == "false"
            with page.expect_response(lambda r: r.url.endswith("/api/outfits/feedback") and r.request.method == "POST") as dislike_response:
                page.locator(".outfit-card .feedback[data-rating='-1']").click()
            assert dislike_response.value.json()["rating"] == -1
            with page.expect_response(lambda r: r.url.endswith("/api/outfits/feedback") and r.request.method == "POST") as clear_dislike:
                page.locator(".outfit-card .feedback[data-rating='-1']").click()
            assert clear_dislike.value.json()["rating"] == 0
            stored_urls = {item["image_url"] for item in requests.get(server.url + "/api/items").json()["items"]}
            for src in page.locator(".outfit-card:first-child .outfit-piece img").evaluate_all("es=>es.map(e=>new URL(e.src).pathname)"):
                assert src in stored_urls
            assert "Style" in page.locator(".outfit-card:first-child").inner_text()
            assert "Silhouette" in page.locator(".outfit-card:first-child").inner_text()
            assert "Layers" in page.locator(".outfit-card:first-child").inner_text()
            page.screenshot(path=str(ARTIFACTS / "e2e-outfit.png"), full_page=True)

            # A local reference is saved as a reference, not as a seventh garment.
            page.locator(".nav-button[data-view=references]").click(); page.locator("#reference-input").set_input_files(str(REFERENCE))
            page.locator("#save-reference").wait_for(state="visible")
            page.locator("#save-reference:not([disabled])").wait_for(timeout=120000)
            page.locator("#reference-name").fill("Earth-tone reference")
            page.locator("#reference-aesthetic").select_option("minimalist")
            page.locator("#save-reference").click()
            page.locator(".reference-card").wait_for()
            assert requests.get(server.url + "/api/items").json()["count"] == 6
            page.locator(".nav-button[data-view=recommend]").click()
            with page.expect_response(lambda r: r.url.endswith("/api/outfits/recommend")) as response_info:
                page.locator("#recommend-form button").click()
            result = response_info.value.json()
            assert result["reference"]["name"] == "Earth-tone reference"
            assert result["outfits"][0]["reference_id"] == result["reference"]["id"]

            # Settings and first-run password are real, then the LAN listener is switched on.
            page.locator(".nav-button[data-view=settings]").click()
            assert not page.locator("#black-clock-toggle").is_checked()
            with page.expect_response(lambda r: r.url.endswith("/api/settings") and r.request.method == "PUT") as background_response:
                page.locator("#clock-appearance-card .switch span").click()
            assert background_response.value.json()["settings"]["clock_background"] == "black"
            page.locator("#back-clock").click(); page.wait_for_timeout(250)
            assert "black-clock" in page.locator("#clock-screen").get_attribute("class")
            assert page.locator("#clock-screen").evaluate("e=>getComputedStyle(e).backgroundColor") == "rgb(0, 0, 0)"
            assert page.locator("#clock-time").evaluate("e=>getComputedStyle(e).color") == "rgb(255, 255, 255)"
            assert not page.locator(".clock-photo").is_visible()
            page.screenshot(path=str(ARTIFACTS / "e2e-clock-black.png"))
            page.locator("#open-settings").click(); page.wait_for_timeout(250)
            page.locator("#night-start").fill("21:45"); page.locator("#night-target").fill("00:30"); page.locator("#night-reset").fill("06:20"); page.locator("#night-mode").select_option("off")
            with page.expect_response(lambda r: r.url.endswith("/api/settings") and r.request.method == "PUT"):
                page.locator("#night-form button[type=submit]").click()
            settings = requests.get(server.url + "/api/settings").json()["settings"]
            assert settings["night_start"] == "21:45" and settings["night_target"] == "00:30" and settings["night_reset"] == "06:20" and settings["night_mode"] == "off"
            page.locator("#new-password").fill("browser-test-password"); page.locator("#confirm-new-password").fill("browser-test-password")
            page.locator("#password-form button").click(); page.wait_for_timeout(600)
            page.locator("#pc-access-card .switch span").click(); page.locator("#pc-url-wrap").wait_for(state="visible", timeout=5000)
            remote_url = page.locator("#pc-url").input_value()
            remote = requests.Session()
            assert remote.get(remote_url + "/api/items").status_code == 401
            auth_state = remote.get(remote_url + "/api/auth/state").json()
            headers = {"X-CSRF-Token": auth_state["csrf"]}
            assert auth_state["setup_required"] is False and auth_state["local"] is False
            assert remote.post(remote_url + "/api/auth/login", json={"password": "wrong-password"}, headers=headers).status_code == 401
            assert remote.post(remote_url + "/api/auth/login", json={"password": "browser-test-password"}, headers=headers).status_code == 200
            assert remote.get(remote_url + "/api/items").json()["count"] == 6
            page.locator("#pc-access-card .switch span").click(); page.wait_for_timeout(500)
            parsed = urlparse(remote_url)
            probe = socket.socket(); probe.settimeout(.4)
            assert probe.connect_ex((parsed.hostname, parsed.port)) != 0
            probe.close()
            assert requests.get(server.url + "/api/health").status_code == 200
            assert page.locator("#wardrobe-screen").is_visible()

            # Delete one item, restart the actual process, and verify persistent data + OFF default.
            page.locator(".nav-button[data-view=wardrobe]").click(); page.wait_for_timeout(300)
            page.locator(".clothing-card", has_text="Forest wool hoodie").click()
            page.once("dialog", lambda dialog: dialog.accept())
            page.locator("#delete-item").click(); page.wait_for_timeout(500)
            assert page.locator(".clothing-card").count() == 5
            server.restart()
            page.goto(server.url, wait_until="networkidle")
            assert "black-clock" in page.locator("#clock-screen").get_attribute("class")
            assert page.locator("#clock-screen").evaluate("e=>getComputedStyle(e).backgroundColor") == "rgb(0, 0, 0)"
            assert requests.get(server.url + "/api/settings").json()["settings"]["clock_background"] == "black"
            page.locator("#open-wardrobe").click(); page.wait_for_timeout(500)
            page.locator(".nav-button[data-view=wardrobe]").click(); page.wait_for_timeout(300)
            assert page.locator(".clothing-card").count() == 5
            assert requests.get(server.url + "/api/items").json()["count"] == 5
            assert requests.get(server.url + "/api/settings").json()["settings"]["night_start"] == "21:45"
            probe = socket.socket(); probe.settimeout(.4)
            assert probe.connect_ex((parsed.hostname, parsed.port)) != 0
            probe.close()

            # Render both clock appearances on the actual small-landscape target.
            page.set_viewport_size({"width": 800, "height": 480})
            page.locator("#back-clock").click(); page.wait_for_timeout(300)
            assert page.locator("#clock-screen").is_visible()
            assert "black-clock" in page.locator("#clock-screen").get_attribute("class")
            assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
            page.screenshot(path=str(ARTIFACTS / "e2e-clock-black-800x480.png"))
            page.locator("#open-settings").click(); page.wait_for_timeout(400)
            assert page.locator("#view-settings").is_visible()
            assert page.locator(".nav-button[data-view=settings]").is_visible()
            assert page.locator("#black-clock-toggle").is_checked()
            assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
            page.screenshot(path=str(ARTIFACTS / "e2e-settings-800x480.png"))
            with page.expect_response(lambda r: r.url.endswith("/api/settings") and r.request.method == "PUT"):
                page.locator("#clock-appearance-card .switch span").click()
            page.locator("#back-clock").click(); page.wait_for_timeout(250)
            assert "black-clock" not in page.locator("#clock-screen").get_attribute("class")
            assert page.locator(".clock-photo").is_visible()
            assert requests.get(server.url + "/api/settings").json()["settings"]["clock_background"] == "photo"
            page.screenshot(path=str(ARTIFACTS / "e2e-clock-800x480.png"))
            assert not errors, errors
            browser.close(); browser = None
    finally:
        # Exiting sync_playwright closes a failed browser; closing it again would
        # mask the original assertion with an event-loop error.
        server.stop()
    log_text = log.read_text()
    assert "Traceback" not in log_text and "ERROR" not in log_text


def test_real_photos_expose_uncertainty_and_cancel_safely(tmp_path):
    """Real photographs are safeguard tests, not an accuracy guarantee."""
    log = ARTIFACTS / "real-photo-server.log"; log.write_text("")
    server = Server(tmp_path / "real-photo-data", log)
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            page = browser.new_page(viewport={"width": 1280, "height": 800})
            batches = []
            page.on("request", lambda request: batches.append(request) if request.url.endswith("/api/items/batch") else None)
            page.goto(server.url, wait_until="networkidle")
            page.locator("#open-wardrobe").click(); page.wait_for_timeout(250)
            page.locator(".nav-button[data-view=import]").click(); page.wait_for_timeout(250)
            page.locator("#photo-input").set_input_files(str(ROOT / "tests/fixtures/real-flat-lay-floor.jpg"))
            page.locator("#import-review").wait_for(state="visible", timeout=120000)
            assert page.locator(".detected-card").count() == 8
            assert page.locator(".detected-warning", has_text="large connected region").count() == 2
            assert page.locator(".detected-warning", has_text="Category is uncertain").count() == 1
            assert page.locator("#confirm-upload").is_disabled()
            for checkbox in page.locator("[data-ack]").all(): checkbox.check()
            assert page.locator("#confirm-upload").is_enabled()
            page.locator("#cancel-import").click(); page.wait_for_timeout(200)

            page.locator("#photo-input").set_input_files(str(ROOT / "tests/fixtures/real-overlap.jpg"))
            page.locator("#import-review").wait_for(state="visible", timeout=120000)
            # A busy floral background is intentionally not reported as a success:
            # only two regions are found and the user must add/correct the rest.
            assert page.locator(".detected-card").count() == 2
            assert page.locator("[data-ack]").count() >= 1
            assert len(batches) == 0
            page.locator("#cancel-import").click(); page.wait_for_timeout(200)
            assert requests.get(server.url + "/api/items").json()["count"] == 0
            browser.close()
    finally:
        server.stop()
    assert "Traceback" not in log.read_text()



def test_multiple_single_garment_photos_are_processed_independently(tmp_path):
    """Selecting separate garment photos together creates separate review items."""
    if not SINGLE_TSHIRT.exists() or not SINGLE_JEANS.exists():
        subprocess.run([sys.executable, "tests/make_fixtures.py"], cwd=ROOT, check=True)
    log = ARTIFACTS / "multiple-photo-server.log"
    ARTIFACTS.mkdir(exist_ok=True)
    log.write_text("")
    server = Server(tmp_path / "multiple-photo-data", log)
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            page = browser.new_page(viewport={"width": 1280, "height": 800})
            batches = []
            page.on("request", lambda request: batches.append(request) if request.url.endswith("/api/items/batch") else None)
            page.goto(server.url, wait_until="networkidle")
            page.locator("#open-wardrobe").click(); page.wait_for_timeout(250)
            page.locator(".nav-button[data-view=import]").click(); page.wait_for_timeout(250)
            assert page.locator("#photo-input").get_attribute("multiple") is not None
            page.locator("#photo-input").set_input_files([str(SINGLE_TSHIRT), str(SINGLE_JEANS)])
            page.locator("#import-review").wait_for(state="visible", timeout=120000)
            assert page.locator("#source-photo-select option").count() == 2
            source_names = page.locator(".detected-number").all_text_contents()
            assert any("single-tshirt.jpg" in name for name in source_names), source_names
            assert any("single-jeans.jpg" in name for name in source_names), source_names
            # The review holds separate garments from both source images and does
            # not send the originals or cut-outs until the user confirms.
            assert page.locator(".detected-card").count() >= 2
            assert len(batches) == 0
            page.locator("#cancel-import").click(); page.wait_for_timeout(200)
            assert requests.get(server.url + "/api/items").json()["count"] == 0
            browser.close()
    finally:
        server.stop()
    assert "Traceback" not in log.read_text()
