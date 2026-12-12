"""Community and ticket platforms with structured data: Meetup, Eventbrite."""
from __future__ import annotations

import json
import re
from datetime import date
from urllib.parse import quote

from ..models import Raw
from ..util import clean, fold, from_aware, local, shorten

MEETUP_FIND = "https://www.meetup.com/find/?location=tr--Istanbul&source=EVENTS"
MEETUP_KEYWORDS = ["", "philosophy", "book club", "language exchange", "art", "photography", "board games",
                   "hiking", "science", "history", "culture", "writing", "dance", "startup", "cinema"]


def apollo_state(html: str) -> dict:
    m = re.search(r'<script id="__NEXT_DATA__"[^>]*>(.*?)</script>', html, re.S)
    if not m:
        return {}
    return json.loads(m.group(1))["props"]["pageProps"].get("__APOLLO_STATE__", {})


ABROAD = re.compile(r"\bin (belgrade|sofia|athens|tbilisi|budapest|bucharest|skopje|sarajevo|vienna|berlin|rome|paris|london)\b")


def parse_meetup(state: dict) -> list[Raw]:
    out = []
    for key, e in state.items():
        if not key.startswith("Event:"):
            continue
        start = from_aware(e.get("dateTime") or "")
        url = e.get("eventUrl") or ""
        if not start or not url:
            continue
        group = state.get((e.get("group") or {}).get("__ref", ""), {})
        venue = e.get("venue") or {}
        venue = state.get(venue.get("__ref", ""), venue)
        if ABROAD.search(fold(e.get("title") or "")):
            continue
        country = (venue.get("country") or "").lower()
        if country and country != "tr" and e.get("eventType") != "ONLINE":
            continue  # the search radius also returns trips abroad
        fee = e.get("feeSettings") or {}
        amount = fee.get("amount") if isinstance(fee, dict) else None
        online = e.get("eventType") == "ONLINE"
        out.append(Raw(
            source="meetup", key=str(e.get("id")), title=clean(e.get("title")), url=url,
            sessions=[{"start": start}], venue=clean(venue.get("name")) or ("Çevrimiçi" if online else ""),
            address=clean(venue.get("address")), category_hint="",
            description=shorten(clean(e.get("description"))), organizer=clean(group.get("name")),
            ticket_url=url, online=online, registration=True,
            price_min=float(amount) if amount else None,
        ))
    return out


def fetch_meetup(f, today: date) -> list[Raw]:
    out: dict[str, Raw] = {}
    for word in MEETUP_KEYWORDS:
        r = f.get(MEETUP_FIND + (f"&keywords={quote(word)}" if word else ""))
        if not r:
            continue
        for item in parse_meetup(apollo_state(r.text)):
            out[item.key] = item
    return list(out.values())


EB_BASE = "https://www.eventbrite.com/d/turkey--istanbul/"
EB_PATHS = ["arts--events/", "science-and-tech--events/", "community--events/", "music--events/",
            "food-and-drink--events/", "film-and-media--events/", "hobbies--events/"]
# tourist products swamp the city listing; they are not what this radar is for
TOURIST = re.compile(r"\b(tour|tours|cruise|transfer|segway|sightseeing|airport|layover|bus|boat|dinner show|pass)\b")


def parse_eventbrite(html: str) -> list[Raw]:
    out = []
    for block in re.findall(r'<script[^>]*type="application/ld\+json"[^>]*>(.*?)</script>', html, re.S):
        try:
            data = json.loads(block)
        except ValueError:
            continue
        for entry in data.get("itemListElement", []) if isinstance(data, dict) else []:
            e = entry.get("item") or {}
            name, url, day = clean(e.get("name")), e.get("url") or "", (e.get("startDate") or "")[:10]
            if not name or not url or not re.match(r"\d{4}-\d\d-\d\d$", day) or TOURIST.search(fold(name)):
                continue
            place = e.get("location") or {}
            address = place.get("address") or {}
            if re.search(r"international conf(erence)?\b", fold(e.get("name") or "")):
                continue  # mass-listed academic "conferences", not real local events
            if address and "istanbul" not in fold(json.dumps(address, ensure_ascii=False)):
                continue
            session = {"start": local(*map(int, day.split("-"))), "date_only": True}
            end = (e.get("endDate") or "")[:10]
            ongoing = bool(re.match(r"\d{4}-\d\d-\d\d$", end) and end != day)
            if ongoing:
                session["end"] = local(*map(int, end.split("-")))
            out.append(Raw(
                source="eventbrite", key=url.rstrip("/").rsplit("-", 1)[-1], title=name, url=url,
                ticket_url=url, sessions=[session], venue=clean(place.get("name")),
                address=clean(address.get("streetAddress")), category_hint="",
                description=shorten(clean(e.get("description"))), image=e.get("image") or "",
                online="Online" in (e.get("eventAttendanceMode") or ""), registration=True, ongoing=ongoing,
            ))
    return out


def exact_time(item: Raw, html: str) -> None:
    """The list pages give only a day (sometimes a day early); the event page has the real time."""
    start = re.search(r'"startDate"\s*:\s*"(\d{4}-\d\d-\d\dT[^"]+)"', html)
    end = re.search(r'"endDate"\s*:\s*"(\d{4}-\d\d-\d\dT[^"]+)"', html)
    begins = from_aware(start.group(1)) if start else None
    if not begins:
        return
    session = {"start": begins}
    finishes = from_aware(end.group(1)) if end else None
    item.ongoing = bool(finishes and finishes[:10] != begins[:10])
    if finishes:
        session["end"] = finishes
    item.sessions = [session]


def fetch_eventbrite(f, today: date) -> list[Raw]:
    out: dict[str, Raw] = {}
    for path in EB_PATHS:
        r = f.get(EB_BASE + path)
        if not r:
            continue
        for item in parse_eventbrite(r.text):
            item.category_hint = f"eventbrite {path.split('--')[0]}"
            out.setdefault(item.key, item)
    for item in out.values():
        r = f.get(item.url)
        if r:
            exact_time(item, r.text)
    return list(out.values())
