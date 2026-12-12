"""City Theatres monthly calendar and Zorlu PSM day listings (server-rendered HTML)."""
from __future__ import annotations

from datetime import date, timedelta
from urllib.parse import urljoin

from bs4 import BeautifulSoup

from ..models import Raw
from ..util import MONTHS, clean, fold, local

ST_BASE = "https://sehirtiyatrolari.ibb.istanbul"


def parse_ibb_calendar(html: str) -> list[dict]:
    """Rows of the month table -> [{slug, title, start, venue, audience, sold}]."""
    soup = BeautifulSoup(html, "html.parser")
    table = soup.select_one("table.yn_calendar-table")
    if not table:
        return []
    venues = [clean(td.get_text()) for td in table.select("thead td")][3:]
    out, current = [], None
    for tr in table.select("tbody tr"):
        cells = tr.find_all("td", recursive=False)
        if not cells:
            continue
        date_cell = tr.select_one("td.yn_calendar_date")
        if date_cell:
            day_cell = tr.select_one("td.yn_calendar_day")
            parts = fold(date_cell.get_text(" ")).split()
            if day_cell and len(parts) >= 2 and parts[0] in MONTHS:
                current = (int(parts[1]), MONTHS[parts[0]], int(clean(day_cell.get_text())))
        time_cell = tr.select_one("td.yn_calendar_time")
        if not current or not time_cell:
            continue
        hh, _, mm = clean(time_cell.get_text()).replace(".", ":").partition(":")
        if not hh.isdigit():
            continue
        venue_cells = cells[cells.index(time_cell) + 1:]
        for venue, td in zip(venues, venue_cells):
            link = td.find("a", href=True)
            if not link or "/oyun/" not in link["href"]:
                continue
            out.append({
                "slug": link["href"].rsplit("/", 1)[-1], "title": clean(link.get_text()),
                "start": local(*current, int(hh), int(mm or 0)), "venue": venue,
                "child": bool(td.select_one(".yn_cocuk")) or "cocuk" in fold(td.get_text(" ")),
                "sold": bool(td.select_one(".yn_tukendi")),
            })
    return out


def group_ibb(rows: list[dict]) -> list[Raw]:
    groups: dict[str, Raw] = {}
    for row in rows:
        g = groups.get(row["slug"])
        if not g:
            g = groups[row["slug"]] = Raw(
                source="sehirtiyatrolari", key=row["slug"], title=row["title"],
                url=f"{ST_BASE}/oyun/{row['slug']}", venue=row["venue"],
                category_hint="Çocuk Tiyatrosu" if row["child"] else "Tiyatro",
                organizer="İBB Şehir Tiyatroları")
        session = {"start": row["start"], "venue": row["venue"]}
        if row["sold"]:
            session["status"] = "tukendi"
        if session not in g.sessions:
            g.sessions.append(session)
    return list(groups.values())


def fetch_ibb(f, today: date) -> list[Raw]:
    rows = []
    for offset in (0, 1):
        r = f.get(f"{ST_BASE}/takvim" + (f"?addMount={offset}" if offset else ""))
        if r:
            rows += parse_ibb_calendar(r.text)
    return group_ibb(rows)


ZORLU_BASE = "https://www.zorlupsm.com"


def parse_zorlu(html: str, day: date) -> list[dict]:
    soup = BeautifulSoup(html, "html.parser")
    out = []
    for card in soup.select(".event-list-card"):
        link = card.select_one("a[href^='/etkinlikler/'] h2")
        if not link:
            continue
        a = link.find_parent("a")
        labels = [clean(x.get_text()) for x in card.select(".btn.label")]
        hour = card.select_one("b.hour")
        venue = next((clean(p.get_text()) for p in card.select(".location p")
                      if "slash" not in (p.get("class") or []) and "date" not in (p.get("class") or [])), "")
        hh, _, mm = (clean(hour.get_text()) if hour else "").partition(":")
        desc = card.select_one(".overflow-content")
        img = card.find("img")
        out.append({
            "slug": a["href"].split("?")[0].rsplit("/", 1)[-1],
            "url": urljoin(ZORLU_BASE, a["href"].split("?")[0]),
            "title": clean(link.get_text()), "venue": venue, "labels": labels,
            "start": local(day.year, day.month, day.day, int(hh), int(mm or 0)) if hh.isdigit()
                     else local(day.year, day.month, day.day),
            "date_only": not hh.isdigit(),
            "free": bool(card.select_one("a[href='/etkinlikler?free']")),
            "description": clean(desc.get_text(" ")) if desc else "",
            "image": urljoin(ZORLU_BASE, img["src"]) if img and img.get("src") else "",
        })
    return out


def group_zorlu(rows: list[dict]) -> list[Raw]:
    groups: dict[str, Raw] = {}
    for row in rows:
        g = groups.get(row["slug"])
        if not g:
            venue = row["venue"]
            g = groups[row["slug"]] = Raw(
                source="zorlu", key=row["slug"], title=row["title"], url=row["url"],
                venue=venue if "zorlu" in fold(venue) else f"Zorlu PSM - {venue}" if venue else "Zorlu PSM",
                category_hint=" ".join(row["labels"]), description=row["description"][:700],
                image=row["image"], is_free=True if row["free"] else None)
        session = {"start": row["start"]}
        if row["date_only"]:
            session["date_only"] = True
        if session not in g.sessions:
            g.sessions.append(session)
    return list(groups.values())


def fetch_zorlu(f, today: date, days: int = 45) -> list[Raw]:
    rows = []
    for i in range(days):
        day = today + timedelta(days=i)
        r = f.get(f"{ZORLU_BASE}/etkinlikler?date={day.isoformat()}")
        if not r:
            if i < 3:
                break
            continue
        # a day without events falls back to the default listing: require the date header to match
        header = BeautifulSoup(r.text, "html.parser").select_one(".event-list-date")
        if header and fold(header.get_text()).startswith(f"{day.day} "):
            rows += parse_zorlu(r.text, day)
    return group_zorlu(rows)
