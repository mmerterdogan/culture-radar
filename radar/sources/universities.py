"""Public university programmes: Mimar Sinan and Yıldız Technical."""
from __future__ import annotations

import re
from datetime import date
from urllib.parse import urljoin

from bs4 import BeautifulSoup

from ..models import Raw
from ..util import MONTHS, clean, fold, guess_year, local, parse_tr_date


def parse_msgsu(html: str, today: date) -> list[Raw]:
    soup = BeautifulSoup(html, "html.parser")
    out: dict[str, Raw] = {}
    for a in soup.select("a[href*='/etkinlikler/']"):
        title, when = a.select_one(".card-title"), a.select_one(".card-information-date")
        if not title or not when:
            continue
        parsed = parse_tr_date(when.get_text(), today)
        if not parsed:
            continue
        img = a.find("img")
        key = a["href"].rstrip("/").rsplit("/", 1)[-1]
        out[key] = Raw(
            source="msgsu", key=key, title=clean(title.get_text()), url=a["href"],
            sessions=[{"start": parsed[0], "date_only": parsed[1]}],
            venue="Mimar Sinan Güzel Sanatlar Üniversitesi", category_hint="üniversite etkinliği",
            organizer="MSGSÜ", image=img.get("src", "") if img else "")
    return list(out.values())


def fetch_msgsu(f, today: date) -> list[Raw]:
    r = f.get("https://msgsu.edu.tr/etkinlikler/")
    return parse_msgsu(r.text, today) if r else []


YTU = "https://www.yildiz.edu.tr"


def parse_ytu(html: str, today: date) -> list[Raw]:
    soup = BeautifulSoup(html, "html.parser")
    out: dict[str, Raw] = {}
    for box in soup.select("div.event"):
        link = box.select_one(".date-link a[href]")
        stamp = box.select_one("div.date.text-center")
        if not link or not stamp:
            continue
        parts = fold(stamp.get_text(" ")).split()
        if len(parts) < 2 or not parts[0].isdigit() or parts[1] not in MONTHS:
            continue
        day, month = int(parts[0]), MONTHS[parts[1]]
        items = [clean(li.get_text()) for li in box.select("li")]
        venue = next((x.split(":", 1)[1].strip() for x in items if fold(x).startswith("yer")), "")
        clock = next((m for x in items if fold(x).startswith("saat")
                      for m in [re.search(r"(\d{1,2})[:.](\d\d)", x)] if m), None)
        year = guess_year(month, day, today)
        session = {"start": local(year, month, day, int(clock.group(1)), int(clock.group(2))) if clock
                   else local(year, month, day)}
        if not clock:
            session["date_only"] = True
        name = link.select_one(".all")
        title = clean(next(iter(name.stripped_strings), "")) if name else clean(link.get_text())
        key = link["href"].rsplit("/", 1)[-1]
        out[key] = Raw(
            source="ytu", key=key, title=title, url=urljoin(YTU, link["href"]), sessions=[session],
            venue=f"Yıldız Teknik Üniversitesi - {venue}" if venue else "Yıldız Teknik Üniversitesi",
            category_hint="üniversite etkinliği", organizer="YTÜ")
    return list(out.values())


def fetch_ytu(f, today: date) -> list[Raw]:
    r = f.get(f"{YTU}/medya/ytu-etkinlik-takvimi")
    return parse_ytu(r.text, today) if r else []
