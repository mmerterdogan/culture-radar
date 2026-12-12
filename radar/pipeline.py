"""Fetch sources into data/raw, then build data/events.json from whatever is on disk.

Keeping the raw result of each source separately means a failing or skipped source keeps its
last good data (marked with its real verification date) instead of vanishing or looking fresh.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import logging
import time
from collections import Counter
from datetime import datetime, timedelta
from pathlib import Path

import yaml

from . import dedup, scoring
from .classify import classify, is_child
from .http import Fetcher
from .models import Raw
from .sources import FETCHERS
from .util import fold, iso, now
from .venues import locate

log = logging.getLogger("radar")

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
RAW = DATA / "raw"
MAX_STALE_DAYS = 7     # older raw data is dropped rather than shown
MISSING_DAYS = 7       # how long a vanished future event stays visible, flagged


def read_json(path: Path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def write_json(path: Path, obj, indent: int | None = 1) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, ensure_ascii=False, indent=indent) + "\n", encoding="utf-8", newline="\n")


def inventory() -> dict:
    return yaml.safe_load((ROOT / "kaynaklar.yaml").read_text(encoding="utf-8"))["kaynaklar"]


# ---------------------------------------------------------------- fetch

def fetch(only: list[str] | None = None, priority: bool = False, delay: float = 1.5) -> dict:
    inv = inventory()
    health = read_json(DATA / "source_health.json", {})
    today = now().date()
    for sid, meta in inv.items():
        if not meta.get("modul") or sid not in FETCHERS:
            continue
        if (only and sid not in only) or (priority and not meta.get("oncelik")):
            continue
        # some sites refuse GitHub's addresses: not worked around, only scanned from a home connection
        if meta.get("ci") is False and os.environ.get("GITHUB_ACTIONS"):
            health.pop(sid, None)
            continue
        h = health.setdefault(sid, {})
        started, error, items = time.monotonic(), "", []
        try:
            items = FETCHERS[sid](Fetcher(delay=delay, retries=2), today)
        except Exception as exc:  # one broken site must not stop the scan
            error = f"{type(exc).__name__}: {exc}"[:200]
            log.exception("source %s failed", sid)
        h["last_run"] = iso(now())
        h["seconds"] = round(time.monotonic() - started)
        if items:
            write_json(RAW / f"{sid}.json", {"fetched_at": iso(now()), "items": [x.to_dict() for x in items]})
            h.update(last_success=h["last_run"], count=len(items), failures=0, error="")
        else:
            h.update(failures=h.get("failures", 0) + 1, error=error or "sonuç dönmedi")
        log.info("%-18s %4d öğe %3ds %s", sid, len(items), h["seconds"], h["error"])
    write_json(DATA / "source_health.json", health)
    return health


# ---------------------------------------------------------------- build

# things sold on ticket sites that are not events
NOT_EVENT = re.compile(r"hediye kart|gift ?card|membership|uyelik karti")


def upcoming(sessions: list[dict], at: datetime) -> list[dict]:
    """Keep sessions that have not finished yet."""
    today, grace = at.date().isoformat(), iso(at - timedelta(hours=2))
    out = []
    for s in sessions:
        if s.get("end"):
            keep = s["end"][:10] >= today
        elif s.get("date_only"):
            keep = s["start"][:10] >= today
        else:
            keep = s["start"] >= grace
        if keep:
            out.append(s)
    return sorted(out, key=lambda s: s["start"])


def load_raw(inv: dict, at: datetime) -> tuple[list[Raw], dict]:
    items, fetched = [], {}
    for sid, meta in inv.items():
        if not meta.get("modul"):
            continue
        raw = read_json(RAW / f"{sid}.json", None)
        if not raw:
            continue
        age = (at - datetime.fromisoformat(raw["fetched_at"])).total_seconds() / 86400
        if age > MAX_STALE_DAYS:
            continue
        fetched[sid] = (raw["fetched_at"], age)
        for d in raw["items"]:
            item = Raw.from_dict(d)
            for session in item.sessions:  # midnight means "no hour given", not a midnight start
                if session["start"][11:16] == "00:00":
                    session["date_only"] = True
            item.sessions = upcoming(item.sessions, at)
            if item.sessions and item.title and item.url and not NOT_EVENT.search(fold(f"{item.title} {item.category_hint}")):
                items.append(item)
    return items, fetched


def guess_language(item: Raw) -> str:
    if item.language:
        return item.language
    if item.source in ("sehirtiyatrolari", "gazhane", "kulturistanbul"):
        return "tr"
    if item.source in ("meetup", "eventbrite"):
        words = set(fold(f"{item.title} {item.description}").split())
        en = len(words & {"the", "and", "for", "with", "you", "our", "join", "we"})
        tr = len(words & {"ve", "bir", "icin", "bu", "ile", "olarak", "da", "de"})
        return "en" if en > tr + 1 else "tr" if tr > en + 1 else ""
    return ""


def differing(group: list[Raw]) -> list[dict]:
    """Contradictions between sources, shown to the user instead of silently picking one."""
    out = []
    prices = {x.source: x.price_min for x in group if x.price_min is not None}
    if len(set(prices.values())) > 1:
        out.append({"alan": "fiyat", "degerler": [f"{s}: {p:.0f} TL" for s, p in prices.items()]})
    first = {}
    for x in group:
        timed = [s for s in x.sessions if not s.get("date_only")]
        if timed:
            first[x.source] = timed[0]["start"]
    clock = {v for v in first.values()}
    if len(clock) > 1 and len({v[:10] for v in clock}) == 1:
        out.append({"alan": "saat", "degerler": [f"{s}: {v[11:16]}" for s, v in first.items()]})
    return out


def merge(group: list[Raw], inv: dict, fetched: dict) -> dict:
    group = sorted(group, key=lambda x: (inv[x.source]["katman"], x.source != "akm", -len(x.description)))
    main = group[0]

    def pick(attr):
        return next((v for x in group if (v := getattr(x, attr)) not in (None, "", False)), getattr(main, attr))

    sessions: dict[str, dict] = {}
    for x in group:
        for s in x.sessions:
            key = s["start"][:10] if s.get("date_only") else s["start"]
            if key not in sessions:
                if s.get("date_only") and any(k.startswith(key) for k in sessions):
                    continue
                sessions[key] = dict(s)
            else:
                for k, v in s.items():
                    sessions[key].setdefault(k, v)
    # a day-only entry adds nothing once another source gives the hour for that day
    timed = {s["start"][:10] for s in sessions.values() if not s.get("date_only")}
    ordered = sorted((s for s in sessions.values() if not (
        s.get("date_only") and s["start"][:10] in timed and s.get("end", s["start"])[:10] == s["start"][:10])),
        key=lambda s: s["start"])
    for s in ordered:  # "ends the same day" is not a date range
        if s.get("date_only") and s.get("end", "")[:10] == s["start"][:10]:
            del s["end"]

    title_text = fold(f"{main.title} {main.status}")
    status = next((x.status for x in group if x.status in ("iptal", "ertelendi")), "")
    if "iptal" in title_text or "cancel" in title_text:
        status = "iptal"
    elif "ertelen" in title_text or "postponed" in title_text:
        status = "ertelendi"
    elif not status and all(s.get("status") == "tukendi" for s in ordered):
        status = "tukendi"
    elif not status and all(x.status == "tukendi" for x in group):
        status = "tukendi"

    hint = " ".join(x.category_hint for x in group)
    description = pick("description")
    venue = pick("venue")
    online = any(x.online for x in group)
    is_free = True if any(x.is_free for x in group) else main.is_free
    prices_min = [x.price_min for x in group if x.price_min is not None]
    prices_max = [x.price_max for x in group if x.price_max is not None]
    ongoing = any(x.ongoing for x in group)
    ev = {
        "id": "",
        "title": main.title,
        "category": classify(main.title, main.category_hint or hint, description, main.source),
        "category_hint": hint[:200],
        "child": is_child(main.title, hint),
        "ongoing": ongoing,
        "sessions": ordered,
        "venue": venue,
        "address": pick("address"),
        **locate(venue, pick("address"), online),
        "online": online,
        "description": description,
        "organizer": pick("organizer"),
        "url": main.url,
        "ticket_url": pick("ticket_url"),
        "image": pick("image"),
        "price_min": min(prices_min) if prices_min else (0 if is_free else None),
        "price_max": max(prices_max) if prices_max else None,
        "is_free": is_free,
        "status": status,
        "registration": pick("registration") or None,
        "age_limit": pick("age_limit"),
        "duration_min": pick("duration_min"),
        "language": next((v for x in group if (v := guess_language(x))), ""),
        "sources": [{"id": x.source, "name": inv[x.source]["ad"], "url": x.url, "key": x.key,
                     "tier": inv[x.source]["katman"], "verified": fetched[x.source][0]} for x in group],
        "conflicts": differing(group),
    }
    ev["verified_at"] = max(s["verified"] for s in ev["sources"])
    tier = ev["sources"][0]["tier"]
    ev["subs"], ev["reasons"], ev["tags"] = scoring.score(ev, tier)
    ev["confidence"] = scoring.confidence(ev, tier, min(fetched[x.source][1] for x in group))
    return ev


def make_id(ev: dict) -> str:
    seed = f"{ev['sources'][0]['id']}|{ev['sources'][0]['key']}"
    return hashlib.sha1(seed.encode("utf-8")).hexdigest()[:12]


def track(events: list[dict], previous: list[dict], at: datetime, fetched: dict) -> list[dict]:
    """Carry ids and first_seen across runs, record changes, keep vanished events flagged."""
    by_key = {(s["id"], s["key"]): old for old in previous for s in old["sources"]}
    used: set[str] = set()
    for ev in events:
        old = next((by_key[k] for s in ev["sources"] if (k := (s["id"], s["key"])) in by_key
                    and by_key[k]["id"] not in used), None)
        if not old:
            ev["id"] = make_id(ev)
            while ev["id"] in used:
                ev["id"] = hashlib.sha1(ev["id"].encode()).hexdigest()[:12]
            used.add(ev["id"])
            ev["first_seen"], ev["changes"] = iso(at), []
            continue
        ev["id"], ev["first_seen"] = old["id"], old["first_seen"]
        used.add(old["id"])
        changes = [c for c in old.get("changes", []) if c["at"] >= iso(at - timedelta(days=14))]
        if not ev["ongoing"]:
            before = {s["start"] for s in upcoming(old["sessions"], at)}
            after = {s["start"] for s in ev["sessions"]}
            # a date moved = something announced is gone AND something new appeared
            if before - after and after - before:
                changes.append({"at": iso(at), "type": "tarih",
                                "from": sorted(before - after)[:3], "to": sorted(after - before)[:3]})
        if ev["status"] != old.get("status", "") and ev["status"]:
            changes.append({"at": iso(at), "type": ev["status"]})
        ev["changes"] = changes

    # vanished: listed before, its source answered this time, but it is no longer there
    for old in previous:
        if old["id"] in used:
            continue
        source = old["sources"][0]["id"]
        sessions = upcoming(old["sessions"], at)
        if not sessions or source not in fetched or fetched[source][1] > 1:
            continue
        since = old.get("missing") or iso(at)
        if datetime.fromisoformat(since) < at - timedelta(days=MISSING_DAYS):
            continue
        events.append({**old, "sessions": sessions, "missing": since,
                       "confidence": round(max(0.05, old.get("confidence", 0.5) - 0.25), 2)})
    return events


def archive(previous: list[dict], current_ids: set[str], at: datetime) -> int:
    """Past events move to data/archive/YYYY-MM.json as a compact record."""
    buckets: dict[str, list[dict]] = {}
    for old in previous:
        if old["id"] in current_ids or upcoming(old["sessions"], at):
            continue
        last = old["sessions"][-1].get("end") or old["sessions"][-1]["start"]
        buckets.setdefault(last[:7], []).append(
            {"id": old["id"], "title": old["title"], "category": old["category"], "date": last[:10],
             "venue": old["venue"], "url": old["url"]})
    added = 0
    for month, rows in buckets.items():
        path = DATA / "archive" / f"{month}.json"
        have = read_json(path, [])
        ids = {r["id"] for r in have}
        fresh = [r for r in rows if r["id"] not in ids]
        added += len(fresh)
        write_json(path, have + fresh)
    return added


def refresh_communities(events: list[dict], at: datetime) -> None:
    """A group that has something listed today has a confirmed recent activity."""
    path = DATA / "communities.json"
    book = read_json(path, None)
    if not book:
        return
    active = {fold(e.get("organizer")) for e in events if e.get("organizer") and not e.get("missing")}
    today = at.date().isoformat()
    changed = False
    for c in book["communities"]:
        if c.get("last_activity") != today and any(fold(o) in active for o in c.get("organizers", [])):
            c["last_activity"] = today
            changed = True
    if changed:
        book["updated"] = today
        write_json(path, book)


def warnings(inv: dict, health: dict) -> list[str]:
    return [f"{inv[sid]['ad']}: {h['failures']} taramadır sonuç yok ({h.get('error', '')})"
            for sid, h in health.items() if sid in inv and h.get("failures", 0) >= 2]


def build(at: datetime | None = None) -> dict:
    at = at or now()
    inv = inventory()
    items, fetched = load_raw(inv, at)
    events = [merge(g, inv, fetched) for g in dedup.group(items)]
    previous = read_json(DATA / "events.json", {}).get("events", [])
    events = track(events, previous, at, fetched)
    events.sort(key=lambda e: (e["sessions"][0]["start"], e["title"]))
    archived = archive(previous, {e["id"] for e in events}, at)
    health = read_json(DATA / "source_health.json", {})

    raw_count = len(items)
    stats = {
        "events": len(events),
        "raw_items": raw_count,
        "merged_duplicates": raw_count - len([e for e in events if not e.get("missing")]),
        "cross_source": sum(1 for e in events if len({s["id"] for s in e["sources"]}) > 1),
        "sources_ok": sum(1 for sid in fetched if not health.get(sid, {}).get("failures")),
        "sources_total": sum(1 for m in inv.values() if m.get("modul")),
        "categories": len({e["category"] for e in events}),
        "free": sum(1 for e in events if e["is_free"]),
        "new": sum(1 for e in events if e["first_seen"] == iso(at)),
        "archived": archived,
        "by_category": dict(Counter(e["category"] for e in events).most_common()),
    }
    out = {"generated_at": iso(at), "stats": stats, "warnings": warnings(inv, health), "events": events}
    write_json(DATA / "events.json", out, indent=None)
    refresh_communities(events, at)

    run_log = read_json(DATA / "run_log.json", [])
    run_log.append({"at": iso(at), **{k: v for k, v in stats.items() if k != "by_category"}})
    write_json(DATA / "run_log.json", run_log[-200:])
    return out
