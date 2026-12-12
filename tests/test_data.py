"""Schema checks for the hand- and routine-written data files."""
import json
import re
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / "data"
CATEGORIES = json.loads((DATA / "kategoriler.json").read_text(encoding="utf-8"))
CONTACT = re.compile(r"[\w.+-]+@[\w-]+\.\w+|\+90[\d ]{10,}|\b0\d{3}[ ]?\d{3}[ ]?\d{2}[ ]?\d{2}\b")


def known(category):
    return category in CATEGORIES["categories"] or category in CATEGORIES["groups"]


def test_communities():
    book = json.loads((DATA / "communities.json").read_text(encoding="utf-8"))["communities"]
    assert len({c["id"] for c in book}) == len(book)
    for c in book:
        assert c["name"] and c["purpose"] and c["kind"] in ("aktif", "pasif"), c["id"]
        assert c["categories"] and all(known(k) for k in c["categories"]), c["id"]
        assert c["links"] and all(x["url"].startswith("https://") for x in c["links"]), c["id"]
        assert re.match(r"\d{4}-\d\d-\d\d$", c["verified_at"]), c["id"]
        assert not CONTACT.search(json.dumps(c, ensure_ascii=False)), c["id"]  # public repo: no contact data


def test_guides():
    for path in (DATA / "guides").glob("*.json"):
        g = json.loads(path.read_text(encoding="utf-8"))
        name = path.stem
        assert re.match(r"[a-z0-9-]+$", name)
        assert g["title"] and g["scope"] in ("tur", "eser") and g["quick"] and g["generated_at"], name
        assert g["match"].get("title_regex") or g["match"].get("categories"), name
        re.compile(g["match"].get("title_regex") or "")
        assert all(known(k) for k in g["match"].get("categories", [])), name
        assert g["sources"] and all(s["url"].startswith("https://") and s["title"] for s in g["sources"]), name
        assert all(b["h"] and b["p"] for b in g["medium"] + g["deep"]), name
        assert all(len(t) == 2 for t in g["terms"] + g["suggestions"]), name
