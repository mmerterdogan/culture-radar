"""Venue text -> district, side of the city and (where known) public transport."""
from __future__ import annotations

import json
import re
from pathlib import Path
from urllib.parse import quote

from .util import fold

DATA = json.loads((Path(__file__).resolve().parent.parent / "data" / "mekanlar.json").read_text(encoding="utf-8"))
RULES = [(re.compile(v["match"]), v) for v in DATA["venues"]]


def locate(venue: str, address: str = "", online: bool = False) -> dict:
    if online:
        return {"district": "", "side": "online", "transit": "", "map": ""}
    text = fold(f"{venue} {address}")
    hit = next((v for rx, v in RULES if rx.search(text)), None)
    district = hit["ilce"] if hit else ""
    side = ("anadolu" if district in DATA["anadolu"] else "avrupa") if district else ""
    query = " ".join(x for x in (venue.split(" - ")[0], address, "İstanbul") if x)
    return {"district": district, "side": side, "transit": (hit or {}).get("ulasim", ""),
            "map": f"https://www.google.com/maps/search/?api=1&query={quote(query)}" if venue else ""}
