"""Museum and gallery programmes: SALT, Pera, İstanbul Modern, Sakıp Sabancı."""
from __future__ import annotations

import json
import re
from datetime import date, timedelta
from urllib.parse import urljoin

from bs4 import BeautifulSoup

from ..models import Raw
from ..util import MONTHS, clean, fold, from_naive, local, parse_tr_date, parse_tr_range, shorten


def parse_salt(html: str, today: date) -> list[Raw]:
    soup = BeautifulSoup(html, "html.parser")
    out: dict[str, Raw] = {}
    for a in soup.find_all("a", href=True):
        h3, times = a.find("h3"), a.find_all("time")
        if not h3 or not times or not a["href"].startswith("/tr/"):
            continue
        start = from_naive(times[0].get("datetime") or "")
        if not start:
            continue
        session = {"start": start}
        ongoing = False
        # the datetime attribute only holds the start; an exhibition's end is in the visible text
        spans = times[-1].find_all("span")
        shown = clean(spans[-1].get_text(" ")) if spans else clean(times[-1].get_text(" "))
        long_form = [clean(x.get_text(" ")) for x in spans if "–" in x.get_text()]
        if long_form or "–" in shown:
            span = parse_tr_range((long_form or [shown])[-1], today)
            if span and span.get("end"):
                session = {"start": start, "end": span["end"], "date_only": True}
                ongoing = True
        labels = [clean(d.get_text()) for d in a.select("div.rounded-full")]
        venue = next((clean(d.get_text()) for d in a.find_all("div")
                      if not d.find("div") and clean(d.get_text()).startswith(("Salt ", "Çevrimiçi"))), "Salt")
        img = a.find("img")
        key = a["href"].rsplit("/", 1)[-1]
        src = img.get("src", "") if img else ""
        out[key] = Raw(
            source="salt", key=key, title=clean(h3.get_text(" ")),
            url=urljoin("https://saltonline.org", a["href"]), sessions=[session], venue=venue,
            category_hint=" ".join(labels), organizer="Salt", ongoing=ongoing,
            online="Çevrimiçi" in venue,
            image=urljoin("https://saltonline.org", src) if src.startswith("/") else "",
        )
    return list(out.values())


def fetch_salt(f, today: date) -> list[Raw]:
    r = f.get("https://saltonline.org/tr/program")
    items = parse_salt(r.text, today) if r else []
    for item in items:
        # a "range" on a tour or workshop is really a few separate dates, listed on its page
        if item.ongoing and re.search(r"tur|atolye|sohbet|konusma", fold(item.title)):
            page = f.get(item.url)
            dates = salt_dates(page.text) if page else []
            if dates:
                item.sessions, item.ongoing = [{"start": d} for d in dates], False
    return items


def salt_dates(html: str) -> list[str]:
    """Every "18 Ekim 2026, 16.00" written on the page."""
    text = clean(BeautifulSoup(html, "html.parser").get_text(" "))
    out = set()
    for d, month, y, hh, mm in re.findall(r"\b(\d{1,2}) (\w+) (20\d\d), (\d{1,2})[.:](\d\d)\b", text):
        number = MONTHS.get(fold(month))
        if number:
            out.add(local(int(y), number, int(d), int(hh), int(mm)))
    return sorted(out)


def parse_pera(html: str, today: date) -> list[Raw]:
    soup = BeautifulSoup(html, "html.parser")
    out: dict[str, Raw] = {}
    for a in soup.select("a[href^='/etkinlik/']"):
        title, when = a.select_one(".card-title"), a.select_one(".text-muted")
        if not title or not when:
            continue
        parsed = parse_tr_date(when.get_text(), today)
        if not parsed:
            continue
        cat = a.select_one(".justify-content-between small")
        desc = a.select("p.card-text")
        img = a.find("img")
        key = a["href"].rsplit("/", 1)[-1]
        out[key] = Raw(
            source="pera", key=key, title=clean(title.get_text()),
            url=urljoin("https://www.peramuzesi.org.tr", a["href"]),
            sessions=[{"start": parsed[0], "date_only": parsed[1]}], venue="Pera Müzesi",
            category_hint=clean(cat.get_text()) if cat else "", organizer="Pera Müzesi",
            description=shorten(clean(" ".join(p.get_text(" ") for p in desc[1:]))),
            image=img.get("src", "") if img else "",
        )
    return list(out.values())


def fetch_pera(f, today: date) -> list[Raw]:
    r = f.get("https://www.peramuzesi.org.tr/")
    return parse_pera(r.text, today) if r else []


MODERN = "https://www.istanbulmodern.org"


def parse_modern_list(html: str) -> list[dict]:
    soup = BeautifulSoup(html, "html.parser")
    out = []
    for box in soup.select(".gtm-track-item[data-gtm-item-name]"):
        link = box.find("a", href=True)
        if not link:
            continue
        label = box.select_one(".i_list_cat")
        text = clean(box.get_text(" "))
        time = re.search(r"\b([01]\d|2[0-3])[.:]([0-5]\d)\b", text)
        slug = link["href"].rsplit("/", 1)[-1]
        out.append({"slug": slug or box.get("data-gtm-item-id", ""), "path": slug, "title": clean(box["data-gtm-item-name"]),
                    "label": clean(label.get_text()) if label else "",
                    "time": (int(time.group(1)), int(time.group(2))) if time else None})
    return out


def fetch_modern(f, today: date, days: int = 35) -> list[Raw]:
    page = f.get(f"{MODERN}/etkinlikler/guncel")
    token = re.search(r'name="__RequestVerificationToken"[^>]*value="([^"]+)"', page.text) if page else None
    if not token:
        return []
    groups: dict[str, Raw] = {}
    for i in range(days):
        day = today + timedelta(days=i)
        r = f.post(f"{MODERN}/filtercontent?t=calendar",
                   data={"CategoryId": "23", "EventDateList": day.isoformat(),
                         "__RequestVerificationToken": token.group(1)})
        if not r:
            continue
        body = r.json()
        for row in parse_modern_list(body.get("list") or "") if body.get("result") else []:
            g = groups.get(row["slug"])
            if not g:
                title = row["title"]
                kind = title.split(":")[0] if ":" in title else row["label"]
                g = groups[row["slug"]] = Raw(
                    source="istanbulmodern", key=row["slug"], title=title,
                    url=f"{MODERN}/etkinlikler/{row['path'] or 'guncel'}", venue="İstanbul Modern",
                    category_hint=kind, organizer="İstanbul Modern")
            t = row["time"]
            session = {"start": local(day.year, day.month, day.day, *(t or (0, 0)))}
            if not t:
                session["date_only"] = True
            if session not in g.sessions:
                g.sessions.append(session)
    return list(groups.values())


def parse_ssm(html: str, today: date) -> list[Raw]:
    m = re.search(r'<script id="__NEXT_DATA__"[^>]*>(.*?)</script>', html, re.S)
    if not m:
        return []
    tabs = json.loads(m.group(1))["props"]["pageProps"]["pageData"]["data"]["currentMuseumProgram"]
    out: dict[str, Raw] = {}
    for tab in tabs:
        for item in tab.get("tabContent") or []:
            url, when = item.get("url") or "", parse_tr_range(item.get("date") or "", today)
            if not url.startswith("/") or not when:
                continue
            ongoing = when.pop("ongoing")
            out[url] = Raw(
                source="ssm", key=url, title=clean(item.get("title")),
                url=f"https://www.sakipsabancimuzesi.org{url}", sessions=[when], ongoing=ongoing,
                venue="Sakıp Sabancı Müzesi", organizer="Sakıp Sabancı Müzesi",
                category_hint=" ".join(item.get("tagsTx") or []) or str(item.get("type") or ""),
                image=item.get("imgUrl") or "",
            )
    return list(out.values())


def fetch_ssm(f, today: date) -> list[Raw]:
    r = f.get("https://www.sakipsabancimuzesi.org/sergiler-ve-etkinlikler")
    return parse_ssm(r.text, today) if r else []
