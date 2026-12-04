from __future__ import annotations

import atexit
import base64
import binascii
import io
import json
import logging
import os
import re
import uuid
from datetime import datetime
from pathlib import Path

from flask import Flask, jsonify, request, send_from_directory
from PIL import Image, UnidentifiedImageError
from werkzeug.exceptions import RequestEntityTooLarge

from . import auth, db, outfits
from .display import DisplayManager, validate_schedule
from .remote import RemoteServerManager

# A deliberately compact category list. Specific garment identity belongs in
# the item's name; outfit role, material, fit and style remain separate attributes.
CATEGORIES = {
    "top", "knitwear", "trousers", "shorts", "skirt", "dress",
    "outerwear", "shoes", "accessory",
}

CATEGORY_ALIASES = {
    "t-shirt": "top", "shirt": "top", "polo": "top", "tank top": "top",
    "sweater": "knitwear", "pullover": "knitwear", "hoodie": "knitwear", "cardigan": "knitwear",
    "jeans": "trousers", "chinos": "trousers", "cargo trousers": "trousers", "joggers": "trousers",
    "jacket": "outerwear", "coat": "outerwear", "blazer": "outerwear", "overshirt": "outerwear", "vest": "outerwear",
    "sneakers": "shoes", "boots": "shoes", "loafers": "shoes", "sandals": "shoes",
    "watch": "accessory", "belt": "accessory", "cap": "accessory", "beanie": "accessory",
    "scarf": "accessory", "bag": "accessory", "sunglasses": "accessory",
}


def normalize_category(value: str) -> str:
    normalized = clean_text(value, "top", 30).lower()
    return CATEGORY_ALIASES.get(normalized, normalized)
STYLES = {"casual", "smart", "formal", "streetwear", "sporty", "outdoor", "minimalist", "heritage", "bohemian", "elegant", "preppy", "workwear", "athleisure", "vintage", "grunge", "quiet luxury", "business casual", "gorpcore", "skater", "y2k", "classic"}
PATTERNS = {"solid", "subtle texture", "striped", "checked", "floral", "graphic", "colourblock", "patterned", "polka dot", "abstract", "camouflage", "animal print", "herringbone", "pinstripe", "paisley", "unknown"}
MATERIALS = {"unknown", "cotton", "denim", "linen", "wool", "knit", "cashmere", "tweed", "leather", "suede", "silk", "satin", "technical", "nylon", "polyester", "fleece", "canvas", "corduroy", "flannel", "acrylic", "viscose", "rayon", "modal", "elastane", "synthetic"}
FITS = {"slim", "regular", "relaxed", "oversized"}
LAYERS = {"base", "mid", "outer", "bottom", "dress", "shoes", "accessory"}
SEASONS = {"spring", "summer", "autumn", "winter"}
HEX_COLOR = re.compile(r"^#[0-9a-fA-F]{6}$")


def clean_text(value, default="", maximum=100):
    return str(value if value is not None else default).strip()[:maximum]


def validate_metadata(raw: dict, category: str | None = None) -> dict:
    raw = raw if isinstance(raw, dict) else {}
    category = normalize_category(raw.get("category", category or "top"))
    if category not in CATEGORIES:
        raise ValueError("Unknown clothing category")
    layer = clean_text(raw.get("layer", ""), "", 20).lower()
    if not layer:
        layer = outfits.CATEGORY_LAYERS.get(category, "base")
    if layer not in LAYERS:
        raise ValueError("Unknown layer role")
    style = clean_text(raw.get("style", "casual"), "casual", 30).lower()
    pattern = clean_text(raw.get("pattern", "solid"), "solid", 30).lower()
    material = clean_text(raw.get("material", "unknown"), "unknown", 30).lower()
    fit = clean_text(raw.get("fit", "regular"), "regular", 20).lower()
    if style not in STYLES or pattern not in PATTERNS or material not in MATERIALS or fit not in FITS:
        raise ValueError("One or more clothing attributes are invalid")
    try:
        formality = int(raw.get("formality", 2))
        warmth = int(raw.get("warmth", 2))
    except (TypeError, ValueError) as exc:
        raise ValueError("Formality and warmth must be numbers") from exc
    if not 1 <= formality <= 5 or not 1 <= warmth <= 5:
        raise ValueError("Formality and warmth must be between 1 and 5")
    colors = raw.get("colors") or [raw.get("primary_color", "#808080")]
    if not isinstance(colors, list) or not 1 <= len(colors) <= 5:
        raise ValueError("Provide between one and five colours")
    colors = [str(color) for color in colors]
    if any(not HEX_COLOR.match(color) for color in colors):
        raise ValueError("Colours must be six-digit hex values")
    seasons = raw.get("seasons", list(SEASONS))
    if not isinstance(seasons, list) or not seasons or any(s not in SEASONS for s in seasons):
        raise ValueError("Invalid season list")
    return {
        "name": clean_text(raw.get("name"), category.replace("_", " ").title(), 100),
        "category": category,
        "colors": colors,
        "primary_color": colors[0],
        "pattern": pattern,
        "material": material,
        "style": style,
        "formality": formality,
        "fit": fit,
        "cut": clean_text(raw.get("cut", "standard"), "standard", 30),
        "warmth": warmth,
        "seasons": sorted(set(seasons)),
        "layer": layer,
    }


def decode_image(data_url: str, require_alpha=True, max_side=1400):
    if not isinstance(data_url, str) or not data_url.startswith("data:image/"):
        raise ValueError("Image must be a browser-generated data URL")
    try:
        header, encoded = data_url.split(",", 1)
        if ";base64" not in header:
            raise ValueError("Image data must be base64 encoded")
        payload = base64.b64decode(encoded, validate=True)
    except (ValueError, binascii.Error) as exc:
        raise ValueError("Invalid image encoding") from exc
    if len(payload) > 30 * 1024 * 1024:
        raise ValueError("A processed image exceeds the 30 MB limit")
    try:
        image = Image.open(io.BytesIO(payload))
        # Check dimensions before decoding pixels into limited Pi memory.
        if image.width < 8 or image.height < 8 or image.width * image.height > 20_000_000:
            raise ValueError("Image dimensions are invalid")
        if require_alpha and image.format != "PNG":
            raise ValueError("Confirmed clothing images must be transparent PNG files")
        image.load()
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as exc:
        raise ValueError("The image could not be decoded safely") from exc
    if require_alpha:
        if image.format != "PNG":
            raise ValueError("Confirmed clothing images must be transparent PNG files")
        image = image.convert("RGBA")
        if image.getchannel("A").getextrema()[0] == 255:
            raise ValueError("Clothing PNG has no transparent background")
    else:
        image = image.convert("RGB")
    if image.width < 8 or image.height < 8 or image.width * image.height > 20_000_000:
        raise ValueError("Image dimensions are invalid")
    if max(image.size) > max_side:
        image.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
    output = io.BytesIO()
    image.save(output, format="PNG" if require_alpha else "JPEG", optimize=True,
               quality=86 if not require_alpha else None)
    return output.getvalue(), image.width, image.height


def current_outfit_rating(connection, item_ids):
    """Return the latest explicit rating for exactly this outfit, if any."""
    wanted = sorted(str(item_id) for item_id in item_ids)
    rows = connection.execute("SELECT item_ids,rating FROM feedback ORDER BY id DESC").fetchall()
    for row in rows:
        try:
            stored = sorted(str(item_id) for item_id in json.loads(row["item_ids"]))
        except (TypeError, json.JSONDecodeError):
            continue
        if stored == wanted:
            return int(row["rating"])
    return 0


def create_app(test_config=None):
    project_root = Path(__file__).resolve().parent.parent
    data_dir = os.environ.get("WARDROBE_DATA_DIR", str(project_root / "data"))
    app = Flask(__name__, static_folder="static", static_url_path="/static")
    app.config.from_mapping(
        DATA_DIR=data_dir,
        DATABASE=str(Path(data_dir) / "wardrobe.sqlite3"),
        IMAGE_DIR=str(Path(data_dir) / "images"),
        REFERENCE_IMAGE_DIR=str(Path(data_dir) / "references"),
        MAX_CONTENT_LENGTH=90 * 1024 * 1024,
        PC_ACCESS_ENABLED=False,
        SESSION_COOKIE_NAME="wardrobe_session",
        SESSION_COOKIE_HTTPONLY=True,
        SESSION_COOKIE_SAMESITE="Lax",
        SESSION_COOKIE_SECURE=False,  # LAN HTTP; set true only if HTTPS is configured.
        PERMANENT_SESSION_LIFETIME=43200,
    )
    if test_config:
        app.config.update(test_config)
    Path(app.config["DATA_DIR"]).mkdir(parents=True, exist_ok=True)
    app.secret_key = db.ensure_secret(app.config["DATA_DIR"])
    app.logger.setLevel(logging.INFO)
    db.init_app(app)
    auth.init_app(app)
    app.register_blueprint(auth.bp)

    remote = RemoteServerManager(app, port=int(os.environ.get("WARDROBE_REMOTE_PORT", "8080")))
    app.extensions["remote_server"] = remote
    display = DisplayManager(app, backend=test_config.get("DISPLAY_BACKEND") if test_config else None)
    app.extensions["display_manager"] = display
    if not app.config.get("TESTING"):
        display.start()
        atexit.register(remote.stop)
        atexit.register(display.stop)

    @app.get("/")
    def index():
        return send_from_directory(app.static_folder, "index.html")

    @app.get("/images/<path:filename>")
    @auth.require_access
    def uploaded_image(filename):
        return send_from_directory(app.config["IMAGE_DIR"], filename, max_age=86400)

    @app.get("/reference-images/<path:filename>")
    @auth.require_access
    def reference_image(filename):
        return send_from_directory(app.config["REFERENCE_IMAGE_DIR"], filename, max_age=86400)

    @app.get("/api/bootstrap")
    @auth.require_access
    def bootstrap():
        return jsonify(settings=db.all_settings(), csrf=auth.csrf_token(),
                       local=auth.is_local_request(), display=display.state())

    @app.get("/api/pc-access")
    @auth.local_only
    def pc_access_status():
        return jsonify(remote.status())

    @app.post("/api/pc-access")
    @auth.local_only
    def pc_access_toggle():
        data = request.get_json(silent=True) or {}
        if data.get("enabled") is True and not db.get_db().execute("SELECT 1 FROM users WHERE id=1").fetchone():
            return jsonify(error="Create a website password in Settings before enabling PC Access"), 409
        try:
            result = remote.start() if data.get("enabled") is True else remote.stop()
        except RuntimeError as exc:
            return jsonify(error=str(exc), enabled=False), 500
        return jsonify(result)

    @app.get("/api/items")
    @auth.require_access
    def list_items():
        category = clean_text(request.args.get("category"), "", 30)
        if category:
            category = normalize_category(category)
        query = clean_text(request.args.get("q"), "", 100).lower()
        sql = "SELECT * FROM items"
        clauses, params = [], []
        if category:
            clauses.append("category=?")
            params.append(category)
        if query:
            clauses.append("(LOWER(name) LIKE ? OR LOWER(style) LIKE ? OR LOWER(material) LIKE ? OR LOWER(pattern) LIKE ?)")
            params.extend([f"%{query}%"] * 4)
        if clauses:
            sql += " WHERE " + " AND ".join(clauses)
        sql += " ORDER BY created_at DESC"
        result = [db.row_item(row) for row in db.get_db().execute(sql, params)]
        return jsonify(items=result, count=len(result))

    @app.post("/api/items/batch")
    @auth.require_access
    def confirm_batch():
        payload = request.get_json(silent=True) or {}
        # There is deliberately no original-photo field in this API.
        if "original" in payload or "original_image" in payload or "source_photo" in payload:
            return jsonify(error="Original photographs are not accepted; send confirmed transparent PNGs only"), 400
        entries = payload.get("items")
        if not isinstance(entries, list) or not 1 <= len(entries) <= 24:
            return jsonify(error="Confirm between 1 and 24 items at a time"), 400
        saved_files = []
        try:
            prepared = []
            for entry in entries:
                if not isinstance(entry, dict) or set(entry) - {"image", "metadata"}:
                    raise ValueError("Each confirmed entry may contain only image and metadata")
                metadata = validate_metadata(entry.get("metadata"))
                content, width, height = decode_image(entry.get("image"), require_alpha=True)
                filename = uuid.uuid4().hex + ".png"
                path = Path(app.config["IMAGE_DIR"]) / filename
                path.write_bytes(content)
                os.chmod(path, 0o600)
                saved_files.append(path)
                prepared.append((metadata, filename, width, height))
            connection = db.get_db()
            now = db.utcnow()
            with connection:
                for metadata, filename, width, height in prepared:
                    connection.execute(
                        """INSERT INTO items(id,name,category,colors,primary_color,pattern,material,style,
                           formality,fit,cut,warmth,seasons,layer,image,width,height,created_at,updated_at)
                           VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                        (uuid.uuid4().hex, metadata["name"], metadata["category"], json.dumps(metadata["colors"]),
                         metadata["primary_color"], metadata["pattern"], metadata["material"], metadata["style"],
                         metadata["formality"], metadata["fit"], metadata["cut"], metadata["warmth"],
                         json.dumps(metadata["seasons"]), metadata["layer"], filename, width, height, now, now),
                    )
            return jsonify(ok=True, count=len(prepared)), 201
        except ValueError as exc:
            for path in saved_files:
                path.unlink(missing_ok=True)
            return jsonify(error=str(exc)), 400
        except Exception:
            for path in saved_files:
                path.unlink(missing_ok=True)
            app.logger.exception("Confirmed wardrobe batch failed")
            return jsonify(error="The confirmed items could not be saved"), 500

    @app.put("/api/items/<item_id>")
    @auth.require_access
    def edit_item(item_id):
        connection = db.get_db()
        row = connection.execute("SELECT * FROM items WHERE id=?", (item_id,)).fetchone()
        if not row:
            return jsonify(error="Item not found"), 404
        current = db.row_item(row)
        payload = request.get_json(silent=True) or {}
        raw = {key: payload.get(key, current.get(key)) for key in
               ("name", "category", "colors", "pattern", "material", "style", "formality", "fit", "cut", "warmth", "seasons", "layer")}
        try:
            metadata = validate_metadata(raw)
        except ValueError as exc:
            return jsonify(error=str(exc)), 400
        with connection:
            connection.execute(
                """UPDATE items SET name=?,category=?,colors=?,primary_color=?,pattern=?,material=?,style=?,
                   formality=?,fit=?,cut=?,warmth=?,seasons=?,layer=?,updated_at=? WHERE id=?""",
                (metadata["name"], metadata["category"], json.dumps(metadata["colors"]), metadata["primary_color"],
                 metadata["pattern"], metadata["material"], metadata["style"], metadata["formality"], metadata["fit"],
                 metadata["cut"], metadata["warmth"], json.dumps(metadata["seasons"]), metadata["layer"], db.utcnow(), item_id),
            )
        row = connection.execute("SELECT * FROM items WHERE id=?", (item_id,)).fetchone()
        return jsonify(item=db.row_item(row))

    @app.delete("/api/items/<item_id>")
    @auth.require_access
    def delete_item(item_id):
        connection = db.get_db()
        row = connection.execute("SELECT image FROM items WHERE id=?", (item_id,)).fetchone()
        if not row:
            return jsonify(error="Item not found"), 404
        with connection:
            for favorite in connection.execute("SELECT id,item_ids FROM favorite_outfits").fetchall():
                try:
                    favorite_item_ids = json.loads(favorite["item_ids"])
                except (TypeError, json.JSONDecodeError):
                    favorite_item_ids = []
                if item_id in favorite_item_ids:
                    connection.execute("DELETE FROM favorite_outfits WHERE id=?", (favorite["id"],))
            # Do not keep training signals for garments that no longer exist.
            for feedback in connection.execute("SELECT id,item_ids FROM feedback").fetchall():
                try:
                    feedback_item_ids = json.loads(feedback["item_ids"])
                except (TypeError, json.JSONDecodeError):
                    feedback_item_ids = []
                if item_id in feedback_item_ids:
                    connection.execute("DELETE FROM feedback WHERE id=?", (feedback["id"],))
            connection.execute("DELETE FROM items WHERE id=?", (item_id,))
        (Path(app.config["IMAGE_DIR"]) / row["image"]).unlink(missing_ok=True)
        return jsonify(ok=True)

    @app.get("/api/settings")
    @auth.require_access
    def get_settings():
        return jsonify(settings=db.all_settings(), display=display.state())

    @app.put("/api/settings")
    @auth.require_access
    def update_settings():
        data = request.get_json(silent=True) or {}
        current = db.all_settings()
        allowed = {"clock_background", "night_start", "night_target", "night_reset", "night_mode", "occasion", "temperature"}
        if set(data) - allowed:
            return jsonify(error="Unknown setting"), 400
        candidate = {**current, **data}
        try:
            if candidate["clock_background"] not in {"photo", "black"}:
                raise ValueError("Clock background must be photo or black")
            for key in ("night_start", "night_target", "night_reset"):
                datetime.strptime(candidate[key], "%H:%M")
            validate_schedule(candidate["night_start"], candidate["night_target"], candidate["night_reset"])
            if candidate["night_mode"] not in {"dim", "off"}:
                raise ValueError("Night mode must be dim or off")
            if candidate["occasion"] not in outfits.OCCASION_FORMALITY:
                raise ValueError("Unknown occasion")
            if candidate["temperature"] is not None:
                candidate["temperature"] = float(candidate["temperature"])
                if not -60 <= candidate["temperature"] <= 60:
                    raise ValueError("Temperature is outside the supported range")
        except (ValueError, TypeError) as exc:
            return jsonify(error=str(exc)), 400
        for key in allowed & set(data):
            db.set_setting(key, candidate[key])
        state = display.apply_now()
        return jsonify(settings=db.all_settings(), display=state)

    @app.get("/api/display")
    @auth.require_access
    def display_state():
        return jsonify(display=display.state())

    @app.post("/api/display/apply")
    @auth.local_only
    def apply_display():
        return jsonify(display=display.apply_now())

    @app.post("/api/display/wake")
    @auth.local_only
    def wake_display():
        """Restore the screen after a physical/manual wake gesture."""
        return jsonify(display=display.manual_wake())

    @app.get("/api/references")
    @auth.require_access
    def list_references():
        rows = db.get_db().execute("SELECT * FROM style_references ORDER BY created_at DESC").fetchall()
        return jsonify(references=[db.row_reference(row) for row in rows])

    @app.post("/api/references")
    @auth.require_access
    def save_reference():
        data = request.get_json(silent=True) or {}
        aesthetic = clean_text(data.get("aesthetic", "minimalist"), "minimalist", 30)
        fit = clean_text(data.get("fit", "regular"), "regular", 20)
        layering = clean_text(data.get("layering", "light"), "light", 20)
        palette = data.get("palette") or []
        try:
            formality = int(data.get("formality", 2))
            if aesthetic not in STYLES or fit not in FITS or layering not in {"minimal", "light", "layered"}:
                raise ValueError("Invalid reference style attributes")
            if not 1 <= formality <= 5:
                raise ValueError("Reference formality must be between 1 and 5")
            if not isinstance(palette, list) or not 1 <= len(palette) <= 6 or any(not HEX_COLOR.match(str(c)) for c in palette):
                raise ValueError("A reference needs between one and six valid palette colours")
            filename = None
            if data.get("image"):
                content, _, _ = decode_image(data["image"], require_alpha=False, max_side=800)
                filename = uuid.uuid4().hex + ".jpg"
                path = Path(app.config["REFERENCE_IMAGE_DIR"]) / filename
                path.write_bytes(content)
                os.chmod(path, 0o600)
            reference_id = uuid.uuid4().hex
            connection = db.get_db()
            with connection:
                if data.get("active", True):
                    connection.execute("UPDATE style_references SET active=0")
                connection.execute(
                    """INSERT INTO style_references(id,name,image,aesthetic,formality,fit,layering,palette,contrast,notes,active,created_at)
                       VALUES(?,?,?,?,?,?,?,?,?,?,?,?)""",
                    (reference_id, clean_text(data.get("name"), "Style reference", 100), filename, aesthetic,
                     formality, fit, layering, json.dumps(palette), clean_text(data.get("contrast"), "medium", 20),
                     clean_text(data.get("notes"), "", 400), 1 if data.get("active", True) else 0, db.utcnow()),
                )
            row = connection.execute("SELECT * FROM style_references WHERE id=?", (reference_id,)).fetchone()
            return jsonify(reference=db.row_reference(row)), 201
        except ValueError as exc:
            return jsonify(error=str(exc)), 400

    @app.post("/api/references/<reference_id>/activate")
    @auth.require_access
    def activate_reference(reference_id):
        connection = db.get_db()
        if not connection.execute("SELECT 1 FROM style_references WHERE id=?", (reference_id,)).fetchone():
            return jsonify(error="Reference not found"), 404
        with connection:
            connection.execute("UPDATE style_references SET active=0")
            connection.execute("UPDATE style_references SET active=1 WHERE id=?", (reference_id,))
        return jsonify(ok=True)

    @app.delete("/api/references/<reference_id>")
    @auth.require_access
    def delete_reference(reference_id):
        connection = db.get_db()
        row = connection.execute("SELECT image FROM style_references WHERE id=?", (reference_id,)).fetchone()
        if not row:
            return jsonify(error="Reference not found"), 404
        with connection:
            connection.execute("DELETE FROM style_references WHERE id=?", (reference_id,))
        if row["image"]:
            (Path(app.config["REFERENCE_IMAGE_DIR"]) / row["image"]).unlink(missing_ok=True)
        return jsonify(ok=True)

    @app.post("/api/outfits/recommend")
    @auth.require_access
    def recommend_outfits():
        data = request.get_json(silent=True) or {}
        occasion = data.get("occasion", db.get_setting("occasion"))
        if not isinstance(occasion, str) or occasion not in outfits.OCCASION_FORMALITY:
            return jsonify(error="Unknown occasion"), 400
        temperature = data.get("temperature", db.get_setting("temperature"))
        try:
            temperature = None if temperature in (None, "") else float(temperature)
        except (TypeError, ValueError):
            return jsonify(error="Temperature must be a number or blank"), 400
        excluded = data.get("exclude_item_sets", [])
        # The bounded recommender can expose several thousand distinct looks
        # once optional accessories are varied; keep enough history to avoid
        # repeats through a complete recommendation round.
        if not isinstance(excluded, list) or len(excluded) > 8000:
            return jsonify(error="Recommendation history is invalid; please start a fresh round"), 400
        if any(not isinstance(item_set, list) or not item_set or len(item_set) > 12
               or any(not isinstance(item_id, str) or not item_id or len(item_id) > 64 for item_id in item_set)
               for item_set in excluded):
            return jsonify(error="Recommendation history is invalid; please try again"), 400
        connection = db.get_db()
        result = outfits.recommend(
            connection, occasion, temperature, data.get("reference_id"),
            limit=1, exclude_item_sets=excluded,
        )
        for outfit in result.get("outfits", []):
            outfit["feedback_rating"] = current_outfit_rating(connection, outfit["item_ids"])
            item_key = json.dumps(sorted(outfit["item_ids"]), separators=(",", ":"))
            favorite = connection.execute("SELECT 1 FROM favorite_outfits WHERE item_key=?", (item_key,)).fetchone()
            outfit["is_favorite"] = favorite is not None
        return jsonify(result)

    @app.get("/api/outfits/favorites")
    @auth.require_access
    def list_favorite_outfits():
        connection = db.get_db()
        favorites = []
        for favorite in connection.execute(
            "SELECT * FROM favorite_outfits ORDER BY created_at DESC"
        ).fetchall():
            item_ids = json.loads(favorite["item_ids"])
            if not isinstance(item_ids, list) or not item_ids:
                connection.execute("DELETE FROM favorite_outfits WHERE id=?", (favorite["id"],))
                continue
            placeholders = ",".join("?" for _ in item_ids)
            rows = connection.execute(
                f"SELECT * FROM items WHERE id IN ({placeholders})", item_ids
            ).fetchall()
            by_id = {row["id"]: db.row_item(row) for row in rows}
            if len(by_id) != len(set(item_ids)):
                connection.execute("DELETE FROM favorite_outfits WHERE id=?", (favorite["id"],))
                continue
            items = [by_id[item_id] for item_id in item_ids]
            context = json.loads(favorite["context"])
            favorites.append({
                "id": favorite["id"],
                "items": items,
                "item_ids": item_ids,
                "layout": outfits.layout_outfit(items),
                "occasion": context.get("occasion", "casual"),
                "created_at": favorite["created_at"],
            })
        connection.commit()
        return jsonify(favorites=favorites, count=len(favorites))

    @app.post("/api/outfits/favorites")
    @auth.require_access
    def save_favorite_outfit():
        data = request.get_json(silent=True) or {}
        ids = data.get("item_ids")
        context = data.get("context", {})
        if (not isinstance(ids, list) or not 1 <= len(ids) <= 12
                or any(not isinstance(item_id, str) or not item_id or len(item_id) > 64 for item_id in ids)
                or len(set(ids)) != len(ids)):
            return jsonify(error="Save an outfit containing valid wardrobe items"), 400
        if not isinstance(context, dict):
            return jsonify(error="Outfit details are invalid"), 400
        occasion = context.get("occasion", "casual")
        if not isinstance(occasion, str) or occasion not in outfits.OCCASION_FORMALITY:
            return jsonify(error="Unknown occasion"), 400
        temperature = context.get("temperature")
        if temperature not in (None, ""):
            try:
                temperature = float(temperature)
            except (TypeError, ValueError):
                return jsonify(error="Temperature must be a number or blank"), 400
        context = {"occasion": occasion, "temperature": temperature,
                   "reference_id": clean_text(context.get("reference_id"), "", 64) or None}
        connection = db.get_db()
        placeholders = ",".join("?" for _ in ids)
        count = connection.execute(
            f"SELECT COUNT(*) AS n FROM items WHERE id IN ({placeholders})", ids
        ).fetchone()["n"]
        if count != len(ids):
            return jsonify(error="This outfit includes a clothing item that is no longer in your wardrobe"), 400
        item_key = json.dumps(sorted(ids), separators=(",", ":"))
        favorite_id = uuid.uuid4().hex
        now = db.utcnow()
        with connection:
            inserted = connection.execute(
                "INSERT OR IGNORE INTO favorite_outfits(id,item_ids,item_key,context,created_at) VALUES(?,?,?,?,?)",
                (favorite_id, json.dumps(ids), item_key, json.dumps(context), now),
            ).rowcount == 1
            if inserted:
                connection.execute(
                    "INSERT INTO feedback(item_ids,rating,context,created_at) VALUES(?,?,?,?)",
                    (json.dumps(ids), 1, json.dumps(context), now),
                )
        saved = connection.execute(
            "SELECT id FROM favorite_outfits WHERE item_key=?", (item_key,)
        ).fetchone()
        return jsonify(ok=True, already_saved=not inserted, favorite_id=saved["id"]), 201 if inserted else 200

    @app.delete("/api/outfits/favorites/<favorite_id>")
    @auth.require_access
    def delete_favorite_outfit(favorite_id):
        connection = db.get_db()
        favorite = connection.execute(
            "SELECT item_key FROM favorite_outfits WHERE id=?", (favorite_id,)
        ).fetchone()
        if favorite is None:
            return jsonify(error="Favorite outfit not found"), 404
        with connection:
            connection.execute("DELETE FROM favorite_outfits WHERE id=?", (favorite_id,))
            # Removing a saved outfit is the same as undoing its positive rating.
            for row in connection.execute("SELECT id,item_ids,rating FROM feedback").fetchall():
                if row["rating"] != 1:
                    continue
                try:
                    stored_key = json.dumps(sorted(json.loads(row["item_ids"])), separators=(",", ":"))
                except (TypeError, ValueError, json.JSONDecodeError):
                    continue
                if stored_key == favorite["item_key"]:
                    connection.execute("DELETE FROM feedback WHERE id=?", (row["id"],))
        return jsonify(ok=True)

    @app.post("/api/outfits/feedback")
    @auth.require_access
    def outfit_feedback():
        data = request.get_json(silent=True) or {}
        rating = data.get("rating")
        ids = data.get("item_ids")
        context = data.get("context", {})
        if rating not in {-1, 0, 1} or not isinstance(ids, list) or not 1 <= len(ids) <= 12:
            return jsonify(error="Feedback needs a valid outfit and a like/dislike selection"), 400
        if any(not isinstance(item_id, str) or not item_id for item_id in ids) or len(set(ids)) != len(ids):
            return jsonify(error="Feedback contains invalid clothing item IDs"), 400
        if not isinstance(context, dict):
            return jsonify(error="Feedback context is invalid"), 400
        connection = db.get_db()
        placeholders = ",".join("?" for _ in ids)
        count = connection.execute(
            f"SELECT COUNT(*) AS n FROM items WHERE id IN ({placeholders})", ids
        ).fetchone()["n"]
        if count != len(ids):
            return jsonify(error="Feedback contains an item that is not in the wardrobe"), 400
        item_key = json.dumps(sorted(ids), separators=(",", ":"))
        matching_feedback = []
        for row in connection.execute("SELECT id,item_ids FROM feedback").fetchall():
            try:
                stored_key = json.dumps(sorted(json.loads(row["item_ids"])), separators=(",", ":"))
            except (TypeError, ValueError, json.JSONDecodeError):
                continue
            if stored_key == item_key:
                matching_feedback.append(row["id"])
        now = db.utcnow()
        with connection:
            for feedback_id in matching_feedback:
                connection.execute("DELETE FROM feedback WHERE id=?", (feedback_id,))
            if rating in {-1, 1}:
                connection.execute(
                    "INSERT INTO feedback(item_ids,rating,context,created_at) VALUES(?,?,?,?)",
                    (json.dumps(ids), rating, json.dumps(context), now),
                )
            # A positive rating is also the user's favorite action. Clearing the
            # rating or choosing Not for me removes it from Favorites as well.
            if rating == 1:
                favorite_id = uuid.uuid4().hex
                connection.execute(
                    "INSERT OR IGNORE INTO favorite_outfits(id,item_ids,item_key,context,created_at) VALUES(?,?,?,?,?)",
                    (favorite_id, json.dumps(ids), item_key, json.dumps(context), now),
                )
            else:
                connection.execute("DELETE FROM favorite_outfits WHERE item_key=?", (item_key,))
        return jsonify(ok=True, rating=rating, is_favorite=rating == 1)

    @app.get("/api/health")
    def health():
        return jsonify(ok=True, service="wardrobe-clock")

    @app.errorhandler(RequestEntityTooLarge)
    def too_large(_error):
        return jsonify(error="Upload is too large. Confirm fewer items or smaller PNGs."), 413

    @app.errorhandler(404)
    def not_found(_error):
        if request.path.startswith("/api/"):
            return jsonify(error="Not found"), 404
        return send_from_directory(app.static_folder, "index.html")

    return app
