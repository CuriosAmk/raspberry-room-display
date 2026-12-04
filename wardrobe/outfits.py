"""Transparent, multi-factor outfit ranking over the user's real wardrobe.

No generative clothing or weather/colour-only shortcuts are used. The factor
weights below are intentionally visible and covered by tests.
"""
from __future__ import annotations

import colorsys
import itertools
import json
import math
import random
import sqlite3
from collections import Counter
from datetime import datetime

WEIGHTS = {
    "style": 17,
    "silhouette": 15,
    "formality": 13,
    "layering": 12,
    "material": 10,
    "pattern": 9,
    "colour": 8,
    "season": 6,
    "personal": 10,
}
assert sum(WEIGHTS.values()) == 100

OCCASION_FORMALITY = {
    "casual": 1.8,
    "smart": 3.0,
    "work": 3.5,
    "formal": 4.7,
    "evening": 4.0,
    "outdoor": 1.7,
    "sport": 1.0,
}

STYLE_AFFINITY = {
    frozenset(("casual", "minimalist")): 0.95,
    frozenset(("casual", "streetwear")): 0.85,
    frozenset(("casual", "sporty")): 0.8,
    frozenset(("casual", "heritage")): 0.85,
    frozenset(("casual", "outdoor")): 0.8,
    frozenset(("smart", "minimalist")): 1.0,
    frozenset(("smart", "elegant")): 0.95,
    frozenset(("smart", "formal")): 0.85,
    frozenset(("smart", "heritage")): 0.85,
    frozenset(("formal", "elegant")): 1.0,
    frozenset(("formal", "minimalist")): 0.85,
    frozenset(("streetwear", "sporty")): 0.9,
    frozenset(("streetwear", "outdoor")): 0.65,
    frozenset(("sporty", "outdoor")): 0.85,
    frozenset(("heritage", "outdoor")): 0.9,
    frozenset(("bohemian", "heritage")): 0.75,
    frozenset(("bohemian", "elegant")): 0.7,
    frozenset(("minimalist", "elegant")): 0.95,
}
NEUTRALS = {"black", "white", "grey", "ivory", "navy", "beige", "brown", "charcoal", "cream"}
MATERIAL_COMPATIBILITY = {
    frozenset(("silk", "fleece")): 0.2,
    frozenset(("silk", "technical")): 0.3,
    frozenset(("leather", "technical")): 0.35,
    frozenset(("wool", "technical")): 0.4,
    frozenset(("denim", "silk")): 0.55,
    frozenset(("linen", "fleece")): 0.45,
}


def clamp(value: float) -> float:
    return max(0.0, min(1.0, value))


def hex_rgb(value: str) -> tuple[int, int, int]:
    try:
        value = value.lstrip("#")
        if len(value) == 3:
            value = "".join(c * 2 for c in value)
        return tuple(int(value[i:i + 2], 16) for i in (0, 2, 4))
    except (ValueError, TypeError):
        return (128, 128, 128)


def colour_info(value: str) -> dict:
    r, g, b = (v / 255 for v in hex_rgb(value))
    h, lightness, saturation = colorsys.rgb_to_hls(r, g, b)
    hue = h * 360
    if lightness < 0.16:
        name = "black" if lightness < 0.09 else "charcoal"
    elif lightness > 0.9 and saturation < 0.3:
        name = "white"
    elif saturation < 0.12:
        name = "grey"
    elif 20 <= hue < 55 and lightness < 0.36:
        name = "brown"
    elif 20 <= hue < 60 and saturation < 0.45:
        name = "beige"
    elif 195 <= hue < 255 and lightness < 0.35:
        name = "navy"
    else:
        names = [(15, "red"), (42, "orange"), (68, "yellow"), (155, "green"),
                 (195, "cyan"), (255, "blue"), (290, "purple"), (335, "pink"), (360, "red")]
        name = next(label for limit, label in names if hue < limit)
    return {"hue": hue, "lightness": lightness, "saturation": saturation, "name": name}


def colour_score(a: dict, b: dict) -> float:
    colors_a = a.get("colors") or [a.get("primary_color", "#808080")]
    colors_b = b.get("colors") or [b.get("primary_color", "#808080")]
    ia, ib = colour_info(colors_a[0]), colour_info(colors_b[0])
    if ia["name"] in NEUTRALS and ib["name"] in NEUTRALS:
        # Very similar mid-tone neutrals can look accidental; deliberate contrast is better.
        return 0.82 if abs(ia["lightness"] - ib["lightness"]) < 0.08 and ia["saturation"] > .1 else 0.98
    if ia["name"] in NEUTRALS or ib["name"] in NEUTRALS:
        return 0.94
    distance = abs(ia["hue"] - ib["hue"])
    distance = min(distance, 360 - distance)
    if distance < 28:
        return 0.93  # closely related / tonal
    if distance < 70:
        return 0.86  # analogous
    if 145 < distance < 215:
        return 0.78 if ia["saturation"] > .55 and ib["saturation"] > .55 else 0.9
    if 80 <= distance <= 130:
        return 0.64
    return 0.48


def style_score(a: dict, b: dict) -> float:
    sa, sb = a.get("style", "casual"), b.get("style", "casual")
    if sa == sb:
        return 1.0
    return STYLE_AFFINITY.get(frozenset((sa, sb)), 0.28)


def formality_pair(a: dict, b: dict) -> float:
    difference = abs(int(a.get("formality", 2)) - int(b.get("formality", 2)))
    return {0: 1.0, 1: 0.8, 2: 0.42}.get(difference, 0.12)


def silhouette_pair(a: dict, b: dict) -> float:
    roles = {a.get("layer"), b.get("layer")}
    if not ("bottom" in roles and ("base" in roles or "dress" in roles or "mid" in roles)):
        return 0.78  # neutral where proportion rules do not apply
    top = b if a.get("layer") == "bottom" else a
    bottom = a if a.get("layer") == "bottom" else b
    fit_a, fit_b = top.get("fit", "regular"), bottom.get("fit", "regular")
    pair = {fit_a, fit_b}
    if fit_a == "oversized" and fit_b in {"oversized", "relaxed"}:
        return 0.82 if top.get("style") == bottom.get("style") == "streetwear" else 0.36
    if "oversized" in pair and "slim" in pair:
        return 0.98
    if "relaxed" in pair and "slim" in pair:
        return 0.94
    if fit_a == fit_b == "slim":
        return 0.82
    if top.get("cut") == "cropped" and bottom.get("cut") in {"high-rise", "wide"}:
        return 1.0
    if top.get("cut") == "longline" and bottom.get("fit") in {"relaxed", "oversized"}:
        return 0.4
    return 0.9


def material_pair(a: dict, b: dict) -> float:
    ma, mb = a.get("material", "unknown"), b.get("material", "unknown")
    if "unknown" in (ma, mb):
        return 0.72
    if ma == mb:
        return 0.82 if ma in {"denim", "technical"} else 0.92
    special = MATERIAL_COMPATIBILITY.get(frozenset((ma, mb)))
    if special is not None:
        return special
    texture_groups = [
        {"cotton", "denim", "canvas", "linen"},
        {"wool", "knit", "cashmere", "tweed"},
        {"leather", "suede"},
        {"silk", "satin"},
        {"technical", "nylon", "polyester", "fleece"},
    ]
    if any(ma in group and mb in group for group in texture_groups):
        return 0.9
    return 0.86  # contrasting textures are usually desirable


def pattern_pair(a: dict, b: dict) -> float:
    pa, pb = a.get("pattern", "solid"), b.get("pattern", "solid")
    quiet = {"solid", "subtle texture", "unknown"}
    if pa in quiet and pb in quiet:
        return 0.96
    if pa in quiet or pb in quiet:
        return 1.0
    if pa == pb:
        return 0.42
    if {pa, pb} == {"striped", "checked"}:
        return 0.32
    return 0.4


def pairwise(items: list[dict], function) -> float:
    if len(items) < 2:
        return 0.8
    return sum(function(a, b) for a, b in itertools.combinations(items, 2)) / math.comb(len(items), 2)


def current_season(now: datetime | None = None) -> str:
    month = (now or datetime.now()).month
    return ("winter", "winter", "spring", "spring", "spring", "summer",
            "summer", "summer", "autumn", "autumn", "autumn", "winter")[month - 1]


def season_score(items: list[dict], temperature, now=None) -> float:
    season = current_season(now)
    seasonal = [season in (item.get("seasons") or []) for item in items]
    base = sum(seasonal) / len(seasonal)
    if temperature is None:
        return 0.55 + 0.45 * base
    temperature = float(temperature)
    target = 5 if temperature < 0 else 4 if temperature < 8 else 3 if temperature < 15 else 2 if temperature < 22 else 1
    warmth = sum(int(item.get("warmth", 2)) for item in items if item.get("layer") != "accessory")
    layers = sum(item.get("layer") in {"mid", "outer"} for item in items)
    expected = max(1, target - (0 if layers else 1))
    thermal = clamp(1 - abs(warmth / max(1, len([i for i in items if i.get('layer') != 'accessory'])) - expected) / 3)
    return 0.35 * base + 0.65 * thermal


def layering_score(items: list[dict], temperature) -> float:
    mids = [i for i in items if i.get("layer") == "mid"]
    outers = [i for i in items if i.get("layer") == "outer"]
    if not mids and not outers:
        # Thermal appropriateness belongs only to the 6% season factor. This
        # factor evaluates construction, so weather cannot gain a second vote.
        return 0.82
    scores = []
    for mid in mids:
        for outer in outers:
            if mid.get("fit") == "oversized" and outer.get("fit") == "slim":
                scores.append(0.2)
            elif mid.get("fit") in {"relaxed", "oversized"} and outer.get("fit") == "regular":
                scores.append(0.65)
            else:
                scores.append(0.96)
            if mid.get("cut") == "longline" and outer.get("cut") == "cropped":
                scores.append(0.35)
    if not scores:
        scores.append(0.95)
    return sum(scores) / len(scores)


def feedback_profile(db: sqlite3.Connection) -> dict:
    profile = {}
    for row in db.execute("SELECT item_ids,rating FROM feedback ORDER BY id DESC LIMIT 100"):
        try:
            ids = json.loads(row["item_ids"])
        except json.JSONDecodeError:
            continue
        for item_id in ids:
            profile[item_id] = profile.get(item_id, 0) + int(row["rating"])
    return profile


def personal_score(items: list[dict], reference: dict | None, feedback: dict) -> float:
    scores = []
    for item in items:
        value = 0.65 + max(-0.45, min(0.35, feedback.get(item["id"], 0) * 0.12))
        if reference:
            components = [value]
            components.append(1.0 if item.get("style") == reference.get("aesthetic") else
                              STYLE_AFFINITY.get(frozenset((item.get("style"), reference.get("aesthetic"))), 0.35))
            if item.get("layer") not in {"shoes", "accessory"}:
                components.append(1.0 if item.get("fit") == reference.get("fit") else 0.65)
            components.append(clamp(1 - abs(int(item.get("formality", 2)) - int(reference.get("formality", 2))) / 3))
            palette = reference.get("palette") or []
            if palette:
                ref_item = {"colors": palette, "primary_color": palette[0]}
                components.append(colour_score(item, ref_item))
            if reference.get("layering") == "layered" and item.get("layer") in {"mid", "outer"}:
                components.append(1.0)
            elif reference.get("layering") == "minimal" and item.get("layer") in {"mid", "outer"}:
                components.append(0.35)
            value = sum(components) / len(components)
        scores.append(value)
    return sum(scores) / len(scores)


def score_outfit(items: list[dict], occasion="casual", temperature=None,
                 reference: dict | None = None, feedback: dict | None = None, now=None) -> dict:
    feedback = feedback or {}
    factors = {
        "style": pairwise(items, style_score),
        "silhouette": pairwise(items, silhouette_pair),
        "material": pairwise(items, material_pair),
        "pattern": pairwise(items, pattern_pair),
        "colour": pairwise(items, colour_score),
        "layering": layering_score(items, temperature),
        "season": season_score(items, temperature, now),
        "personal": personal_score(items, reference, feedback),
    }
    target = OCCASION_FORMALITY.get(occasion, 2.0)
    average_formality = sum(int(i.get("formality", 2)) for i in items) / len(items)
    occasion_fit = clamp(1 - abs(average_formality - target) / 3.5)
    factors["formality"] = 0.55 * pairwise(items, formality_pair) + 0.45 * occasion_fit
    total = sum(WEIGHTS[name] * value for name, value in factors.items())
    return {"score": round(total, 2), "factors": {k: round(v, 3) for k, v in factors.items()}}


def explain_outfit(items: list[dict], factors: dict, occasion: str, temperature) -> str:
    phrases = []
    if factors["silhouette"] >= .85:
        phrases.append("The proportions balance volume and structure")
    elif factors["silhouette"] < .5:
        phrases.append("The silhouette is intentionally relaxed")
    if factors["style"] >= .85:
        phrases.append("the pieces share a coherent style direction")
    if factors["material"] >= .86 and len(items) > 1:
        phrases.append("the textures add depth without competing")
    if factors["pattern"] >= .95 and any(i.get("pattern") not in {"solid", "unknown", "subtle texture"} for i in items):
        phrases.append("the pattern is grounded by quieter pieces")
    elif factors["colour"] >= .88:
        phrases.append("the palette feels deliberate and balanced")
    if any(i.get("layer") in {"mid", "outer"} for i in items) and factors["layering"] >= .8:
        phrases.append("the layers leave room for each other")
    if not phrases:
        phrases.append("the cuts, formality and textures make the strongest available combination")
    result = "; ".join(phrases[:3]) + "."
    result = result[0].upper() + result[1:]
    if occasion != "casual":
        result += f" Formality is tuned for {occasion}."
    if temperature is not None and float(temperature) < 10:
        result += " Warmth supports the cold conditions without driving the choice."
    return result


def _role(item: dict) -> str:
    if item.get("category") == "dress" or item.get("layer") == "dress":
        return "dress"
    if item.get("category") in {"trousers", "skirt", "shorts"} or item.get("layer") == "bottom":
        return "bottom"
    if item.get("category") == "shoes" or item.get("layer") == "shoes":
        return "shoes"
    if item.get("category") == "accessory" or item.get("layer") == "accessory":
        return "accessory"
    if item.get("layer") in {"mid", "outer"}:
        return item["layer"]
    return "base"


def layout_outfit(items: list[dict]) -> list[dict]:
    """Return non-overlapping flat-lay boxes in a 900 x 820 design space."""
    boxes = {
        "outer": (35, 65, 350, 355, -4),
        "mid": (400, 55, 310, 310, 3),
        "base": (280, 45, 350, 325, 0),
        "dress": (250, 35, 400, 510, 0),
        "bottom": (280, 365, 350, 340, 1),
        "shoes": (325, 680, 250, 125, 0),
        "accessory": (675, 390, 175, 180, 5),
    }
    if any(_role(i) in {"outer", "mid"} for i in items):
        boxes["base"] = (540, 60, 300, 300, 4)
        boxes["bottom"] = (350, 375, 330, 315, 1)
    accessory_index = 0
    result = []
    for item in items:
        role = _role(item)
        x, y, w, h, angle = boxes.get(role, boxes["accessory"])
        if role == "accessory":
            y += accessory_index * 150
            accessory_index += 1
        result.append({"item_id": item["id"], "role": role, "x": x, "y": y,
                       "w": w, "h": h, "angle": angle, "width": item["width"], "height": item["height"]})
    return result


def recommend(db: sqlite3.Connection, occasion="casual", temperature=None,
              reference_id=None, now=None, limit=1, exclude_item_sets=None) -> dict:
    from .db import row_item, row_reference

    rows = db.execute("SELECT * FROM items ORDER BY created_at DESC").fetchall()
    items = [row_item(row) for row in rows]
    if not items:
        return {"outfits": [], "message": "Add some confirmed clothing first."}
    roles = {}
    for item in items:
        roles.setdefault(_role(item), []).append(item)
    base_tops = roles.get("base") or roles.get("mid", [])
    if not roles.get("dress") and not (base_tops and roles.get("bottom")):
        return {"outfits": [], "message": "An outfit needs a dress, or at least one top and one pair of trousers/skirt."}

    reference = None
    if reference_id:
        row = db.execute("SELECT * FROM style_references WHERE id=?", (reference_id,)).fetchone()
        reference = row_reference(row) if row else None
    if reference is None:
        row = db.execute("SELECT * FROM style_references WHERE active=1 ORDER BY created_at DESC LIMIT 1").fetchone()
        reference = row_reference(row) if row else None
    feedback = feedback_profile(db)

    # Keep pathological large wardrobes bounded while preserving recently edited variety.
    for role in roles:
        roles[role] = roles[role][:24]
    bases = [[item] for item in roles.get("dress", [])]
    bases += [[top, bottom] for top in base_tops[:18]
              for bottom in roles.get("bottom", [])[:18]]
    scored_bases = []
    for base in bases:
        result = score_outfit(base, occasion, temperature, reference, feedback, now)
        scored_bases.append((result["score"], base))
    scored_bases.sort(key=lambda pair: pair[0], reverse=True)
    bases = [base for _, base in scored_bases[:30]]

    shoes = roles.get("shoes", [])[:8]
    mids = roles.get("mid", [])[:3]
    outers = roles.get("outer", [])[:3]
    accessories = roles.get("accessory", [])[:4]
    layer_options = [[]]
    layer_options += [[m] for m in mids] + [[o] for o in outers]
    layer_options += [[m, o] for m in mids for o in outers]
    # A complete outfit should use the best stored shoes when the user owns shoes.
    # If none exist, recommendations still work rather than inventing a pair.
    shoe_options = [[shoe] for shoe in shoes] if shoes else [[]]
    candidates = []
    for base in bases:
        for layers in layer_options:
            for shoe in shoe_options:
                candidate = base + layers + shoe
                # A hoodie can be the main top when no base top exists, but must
                # never appear a second time as its own mid layer.
                if len({i["id"] for i in candidate}) != len(candidate):
                    continue
                result = score_outfit(candidate, occasion, temperature, reference, feedback, now)
                ids = tuple(sorted(i["id"] for i in candidate))
                candidates.append((result["score"], ids, candidate, result))
    candidates.sort(key=lambda entry: entry[0], reverse=True)

    # Accessories are evaluated only for the best 60 cores, not thousands of
    # discarded combinations. This keeps ranking practical on a Raspberry Pi 3.
    refined = []
    for _, _, candidate, result in candidates[:60]:
        if accessories:
            options = [candidate] + [candidate + [accessory] for accessory in accessories]
            scored_options = [(score_outfit(option, occasion, temperature, reference, feedback, now), option)
                              for option in options]
            best_result, best_candidate = max(scored_options, key=lambda entry: entry[0]["score"])
            if best_result["score"] >= result["score"] - 1:
                candidate, result = best_candidate, best_result
        refined.append((result["score"], tuple(sorted(i["id"] for i in candidate)), candidate, result))
    candidates = refined
    candidates.sort(key=lambda entry: entry[0], reverse=True)
    excluded = {
        tuple(sorted(str(item_id) for item_id in item_set))
        for item_set in (exclude_item_sets or [])
        if isinstance(item_set, list) and item_set
    }
    outfits = []
    seen = set()
    has_compatible_outfit = False
    for _, ids, candidate, result in candidates:
        if ids in seen:
            continue
        seen.add(ids)
        has_compatible_outfit = True
        if ids in excluded:
            continue
        outfits.append({
            "items": candidate,
            "item_ids": [item["id"] for item in candidate],
            "score": result["score"],
            "factors": result["factors"],
            "explanation": explain_outfit(candidate, result["factors"], occasion, temperature),
            "layout": layout_outfit(candidate),
            "reference_id": reference["id"] if reference else None,
        })
        if len(outfits) >= limit:
            break
    return {
        "outfits": outfits,
        "message": None if outfits else (
            "You've seen every compatible combination. Starting a fresh round is ready."
            if has_compatible_outfit else "No compatible combination found; check the clothing attributes."
        ),
        "exhausted": has_compatible_outfit and not outfits,
        "weights": WEIGHTS,
        "reference": reference,
    }
