from datetime import datetime

from conftest import add_item
from wardrobe import outfits


def item(name, **changes):
    base = {"id": name, "name": name, "category": "top", "layer": "base", "colors": ["#354535"],
            "primary_color": "#354535", "style": "minimalist", "formality": 3, "fit": "slim",
            "cut": "standard", "material": "cotton", "pattern": "solid", "warmth": 2,
            "seasons": ["spring", "summer", "autumn", "winter"], "width": 300, "height": 350}
    base.update(changes)
    return base


def test_more_than_colour_and_weather_drives_score():
    good = [
        item("good-top"),
        item("good-bottom", category="trousers", layer="bottom", fit="relaxed", material="wool", warmth=3),
        item("good-shoes", category="shoes", layer="shoes", material="leather"),
    ]
    # Same palette and weather, deliberately incompatible styling and construction.
    bad = [
        item("bad-top", style="sporty", formality=1, fit="oversized", material="technical", pattern="graphic"),
        item("bad-bottom", category="trousers", layer="bottom", style="elegant", formality=5,
             fit="oversized", material="silk", pattern="checked"),
        item("bad-shoes", category="shoes", layer="shoes", style="formal", formality=5, material="satin"),
    ]
    good_score = outfits.score_outfit(good, "smart", 12)
    bad_score = outfits.score_outfit(bad, "smart", 12)
    assert good_score["score"] > bad_score["score"] + 15
    assert good_score["factors"]["style"] > bad_score["factors"]["style"]
    assert good_score["factors"]["silhouette"] > bad_score["factors"]["silhouette"]
    assert good_score["factors"]["material"] > bad_score["factors"]["material"]
    assert good_score["factors"]["pattern"] > bad_score["factors"]["pattern"]
    assert good_score["factors"]["colour"] == bad_score["factors"]["colour"]
    assert outfits.WEIGHTS["colour"] == 8 and outfits.WEIGHTS["season"] == 6
    assert sum(outfits.WEIGHTS.values()) == 100
    cold = outfits.score_outfit(good, "smart", 0)["score"]
    hot = outfits.score_outfit(good, "smart", 30)["score"]
    assert abs(cold - hot) <= 6.01  # weather gets only its stated 6% factor


def test_reference_changes_real_wardrobe_ranking(client, csrf, app):
    common = {"colors": ["#333333"], "pattern": "solid"}
    minimal = [
        add_item(client, csrf, "Minimal top", "top", style="minimalist", fit="slim", formality=3, material="cotton", **common),
        add_item(client, csrf, "Minimal trousers", "trousers", style="minimalist", fit="slim", formality=3, material="wool", **common),
        add_item(client, csrf, "Minimal shoes", "shoes", style="minimalist", fit="regular", formality=3, material="leather", **common),
    ]
    street = [
        add_item(client, csrf, "Street top", "top", style="streetwear", fit="oversized", formality=1, material="technical", cut="longline", **common),
        add_item(client, csrf, "Street trousers", "trousers", style="streetwear", fit="slim", formality=1, material="technical", **common),
        add_item(client, csrf, "Street shoes", "shoes", style="streetwear", fit="regular", formality=1, material="technical", **common),
    ]
    refs = []
    for name, aesthetic, formality, fit in [("Minimal taste", "minimalist", 3, "slim"), ("Street taste", "streetwear", 1, "oversized")]:
        response = client.post("/api/references", json={"name": name, "aesthetic": aesthetic, "formality": formality,
            "fit": fit, "layering": "minimal", "palette": ["#333333"], "active": False}, headers=csrf)
        assert response.status_code == 201
        refs.append(response.get_json()["reference"])
    with app.app_context():
        from wardrobe.db import get_db
        minimal_result = outfits.recommend(get_db(), "casual", 18, refs[0]["id"], now=datetime(2026, 10, 1), limit=1)
        street_result = outfits.recommend(get_db(), "casual", 18, refs[1]["id"], now=datetime(2026, 10, 1), limit=1)
        minimal_ids = set(minimal_result["outfits"][0]["item_ids"])
        street_ids = set(street_result["outfits"][0]["item_ids"])
        assert {i["id"] for i in minimal}.issubset(minimal_ids)
        assert {i["id"] for i in street}.issubset(street_ids)
        assert minimal_ids != street_ids
        all_stored = {row["id"] for row in get_db().execute("SELECT id FROM items")}
        assert minimal_ids <= all_stored and street_ids <= all_stored
        assert minimal_result["outfits"][0]["reference_id"] == refs[0]["id"]
        assert street_result["outfits"][0]["reference_id"] == refs[1]["id"]
        # No invented garments and no generated replacements in the board layout.
        for result in (minimal_result, street_result):
            outfit = result["outfits"][0]
            assert {entry["item_id"] for entry in outfit["layout"]} == set(outfit["item_ids"])
            for entry in outfit["layout"]:
                stored = get_db().execute("SELECT width,height FROM items WHERE id=?", (entry["item_id"],)).fetchone()
                assert (entry["width"], entry["height"]) == (stored["width"], stored["height"])


def test_incomplete_wardrobe_has_useful_message(client, csrf, app):
    add_item(client, csrf, "Only a top", "top")
    response = client.post("/api/outfits/recommend", json={"occasion": "casual", "temperature": None}, headers=csrf)
    data = response.get_json()
    assert data["outfits"] == [] and "Add a top" in data["message"]


def test_hoodie_can_be_main_top_without_duplication(client, csrf):
    hoodie = add_item(client, csrf, "Only hoodie", "top", layer="mid", style="casual")
    add_item(client, csrf, "Simple trousers", "trousers")
    result = client.post("/api/outfits/recommend", json={"occasion": "casual", "temperature": 12}, headers=csrf).get_json()
    assert result["outfits"]
    ids = result["outfits"][0]["item_ids"]
    assert hoodie["id"] in ids and len(ids) == len(set(ids))


def test_recommendation_returns_one_unseen_combination_per_request(client, csrf):
    add_item(client, csrf, "White tee", "top")
    add_item(client, csrf, "Black trousers", "trousers")
    add_item(client, csrf, "Blue jeans", "trousers")

    first = client.post("/api/outfits/recommend", json={"occasion": "casual"}, headers=csrf).get_json()
    assert len(first["outfits"]) == 1
    first_ids = first["outfits"][0]["item_ids"]

    second = client.post("/api/outfits/recommend", json={
        "occasion": "casual", "exclude_item_sets": [first_ids],
    }, headers=csrf).get_json()
    assert len(second["outfits"]) == 1
    second_ids = second["outfits"][0]["item_ids"]
    assert set(first_ids) != set(second_ids)

    exhausted = client.post("/api/outfits/recommend", json={
        "occasion": "casual", "exclude_item_sets": [first_ids, second_ids],
    }, headers=csrf).get_json()
    assert exhausted["outfits"] == []
    assert exhausted["exhausted"] is True


def test_favorite_outfits_are_saved_listed_and_removed_with_source_items(client, csrf):
    top = add_item(client, csrf, "Favourite tee", "top")
    bottom = add_item(client, csrf, "Favourite trousers", "trousers")
    payload = {
        "item_ids": [top["id"], bottom["id"]],
        "context": {"occasion": "smart", "temperature": 16},
    }

    saved = client.post("/api/outfits/favorites", json=payload, headers=csrf)
    assert saved.status_code == 201
    assert saved.get_json()["already_saved"] is False
    favorite_id = saved.get_json()["favorite_id"]

    duplicate = client.post("/api/outfits/favorites", json={
        **payload, "item_ids": list(reversed(payload["item_ids"])),
    }, headers=csrf)
    assert duplicate.status_code == 200
    assert duplicate.get_json()["already_saved"] is True
    assert duplicate.get_json()["favorite_id"] == favorite_id

    result = client.get("/api/outfits/favorites").get_json()
    assert result["count"] == 1
    assert result["favorites"][0]["id"] == favorite_id
    assert {item["id"] for item in result["favorites"][0]["items"]} == {top["id"], bottom["id"]}

    with client.application.app_context():
        from wardrobe.db import get_db
        assert get_db().execute("SELECT COUNT(*) AS n FROM feedback WHERE rating=1").fetchone()["n"] == 1

    removed = client.delete(f"/api/outfits/favorites/{favorite_id}", headers=csrf)
    assert removed.status_code == 200
    assert client.get("/api/outfits/favorites").get_json()["count"] == 0

    client.post("/api/outfits/favorites", json=payload, headers=csrf)
    deleted_item = client.delete(f"/api/items/{top['id']}", headers=csrf)
    assert deleted_item.status_code == 200
    assert client.get("/api/outfits/favorites").get_json()["count"] == 0



def test_skirts_and_dresses_are_supported_as_complete_outfit_bases(client, csrf, app):
    add_item(client, csrf, "White shirt", "shirt", layer="base")
    skirt = add_item(client, csrf, "Pleated skirt", "skirt", layer="bottom")
    dress = add_item(client, csrf, "Black dress", "dress", layer="dress", formality=3)

    with app.app_context():
        from wardrobe.db import get_db
        result = outfits.recommend(get_db(), "smart", 18, limit=100, now=datetime(2026, 10, 1))
    item_sets = [set(outfit["item_ids"]) for outfit in result["outfits"]]
    assert any(skirt["id"] in ids for ids in item_sets)
    assert any(dress["id"] in ids for ids in item_sets)
    # A dress is a complete base and is never paired with a separate bottom.
    dress_outfit = next(outfit for outfit in result["outfits"] if dress["id"] in outfit["item_ids"])
    assert not any(item["id"] == skirt["id"] for item in dress_outfit["items"])


def test_extended_wardrobe_vocabulary_is_accepted(client, csrf):
    pieces = [
        ("Corduroy overshirt", "overshirt", "outer"),
        ("Cargo trousers", "cargo trousers", "bottom"),
        ("Running sneakers", "sneakers", "shoes"),
        ("Knit cardigan", "cardigan", "mid"),
        ("Canvas bag", "bag", "accessory"),
    ]
    for name, category, layer in pieces:
        saved = add_item(client, csrf, name, category, layer=layer,
                         style="quiet luxury", material="corduroy", pattern="herringbone")
        assert saved["category"] == category
        assert saved["layer"] == layer
        assert saved["style"] == "quiet luxury"
        assert saved["material"] == "corduroy"
        assert saved["pattern"] == "herringbone"


def test_positive_and_negative_feedback_can_each_be_toggled_off(client, csrf, app):
    top = add_item(client, csrf, "Toggle tee", "t-shirt", layer="base")
    bottom = add_item(client, csrf, "Toggle jeans", "jeans", layer="bottom")
    item_ids = [top["id"], bottom["id"]]
    context = {"occasion": "casual", "temperature": 18}

    liked = client.post("/api/outfits/feedback", json={
        "rating": 1, "item_ids": item_ids, "context": context,
    }, headers=csrf)
    assert liked.status_code == 200 and liked.get_json()["is_favorite"] is True
    favorites = client.get("/api/outfits/favorites").get_json()
    assert favorites["count"] == 1

    cleared_like = client.post("/api/outfits/feedback", json={
        "rating": 0, "item_ids": item_ids, "context": context,
    }, headers=csrf)
    assert cleared_like.status_code == 200 and cleared_like.get_json()["rating"] == 0
    assert client.get("/api/outfits/favorites").get_json()["count"] == 0

    disliked = client.post("/api/outfits/feedback", json={
        "rating": -1, "item_ids": item_ids, "context": context,
    }, headers=csrf)
    assert disliked.status_code == 200 and disliked.get_json()["rating"] == -1
    cleared_dislike = client.post("/api/outfits/feedback", json={
        "rating": 0, "item_ids": item_ids, "context": context,
    }, headers=csrf)
    assert cleared_dislike.status_code == 200 and cleared_dislike.get_json()["rating"] == 0

    with app.app_context():
        from wardrobe.db import get_db
        assert get_db().execute("SELECT COUNT(*) AS n FROM feedback").fetchone()["n"] == 0
        assert get_db().execute("SELECT COUNT(*) AS n FROM favorite_outfits").fetchone()["n"] == 0


def test_removing_favorite_clears_its_positive_feedback(client, csrf, app):
    top = add_item(client, csrf, "Saved tee", "top")
    bottom = add_item(client, csrf, "Saved trousers", "trousers")
    response = client.post("/api/outfits/feedback", json={
        "rating": 1, "item_ids": [top["id"], bottom["id"]],
        "context": {"occasion": "casual", "temperature": None},
    }, headers=csrf)
    assert response.status_code == 200
    favorite = client.get("/api/outfits/favorites").get_json()["favorites"][0]
    removed = client.delete(f"/api/outfits/favorites/{favorite['id']}", headers=csrf)
    assert removed.status_code == 200
    with app.app_context():
        from wardrobe.db import get_db
        assert get_db().execute("SELECT COUNT(*) AS n FROM feedback WHERE rating=1").fetchone()["n"] == 0


def test_multiple_clothing_pieces_can_be_confirmed_in_one_batch(client, csrf):
    entries = [
        {"image": png_data((210, 210, 210, 255)), "metadata": metadata("Everyday tee", "t-shirt", layer="base")},
        {"image": png_data((35, 40, 45, 255)), "metadata": metadata("Straight jeans", "jeans", layer="bottom")},
        {"image": png_data((70, 90, 110, 255)), "metadata": metadata("Leather loafers", "loafers", layer="shoes")},
    ]
    response = client.post("/api/items/batch", json={"items": entries}, headers=csrf)
    assert response.status_code == 201, response.get_json()
    assert response.get_json()["count"] == 3
    items = client.get("/api/items").get_json()["items"]
    assert {item["name"] for item in items} == {"Everyday tee", "Straight jeans", "Leather loafers"}
    assert client.get("/api/items?category=jeans").get_json()["count"] == 1
    assert client.get("/api/items?category=loafers").get_json()["count"] == 1
