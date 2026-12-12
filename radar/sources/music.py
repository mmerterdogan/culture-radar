"""Concert halls and cultural centres: Borusan, İş Sanat, Akbank Sanat, Institut français."""
from __future__ import annotations

import re
from datetime import date
from urllib.parse import urljoin

from bs4 import BeautifulSoup

from ..models import Raw
from ..util import clean, fold, from_naive, guess_year, local, parse_tr_date

BORUSAN = "https://www.borusansanat.com"


def parse_borusan(html: str, today: date) -> list[Raw]:
    soup = BeautifulSoup(html, "html.parser")
    out: dict[str, Raw] = {}
    for box in soup.select(".box"):
        link, when = box.select_one(".title a[href]"), box.select_one(".info .date")
        if not link or not when:
            continue
        parsed = parse_tr_date(when.get_text(" "), today)
        if not parsed:
            continue
        venue = box.select_one(".info .venue")
        img = box.find("img")
        key = link["href"].rstrip("/").rsplit("/", 1)[-1]
        out[key] = Raw(
            source="borusan", key=key, title=clean(link.get_text()), url=urljoin(BORUSAN, link["href"]),
            sessions=[{"start": parsed[0], "date_only": parsed[1]}],
            venue=clean(venue.get_text(" ")) if venue else "Borusan Sanat",
            category_hint="klasik müzik konser", organizer="Borusan Sanat",
            image=urljoin(BORUSAN, img["src"]) if img and img.get("src") else "",
        )
    return list(out.values())


def fetch_borusan(f, today: date) -> list[Raw]:
    r = f.get(f"{BORUSAN}/tr/etkinlikler_95gY/")
    return parse_borusan(r.text, today) if r else []


def parse_issanat(html: str) -> list[Raw]:
    soup = BeautifulSoup(html, "html.parser")
    groups: dict[str, Raw] = {}
    for row in soup.select("article.isan-list-row"):
        link, when = row.select_one("h3 a[href]"), row.find("time")
        start = from_naive(when.get("datetime", "")) if when else None
        if not link or not start:
            continue
        venue = row.select_one(".event_list_address")
        cat = row.select_one("[class^='event_list_category']")
        img = row.find("img")
        url = link["href"]
        key = url.rstrip("/").rsplit("/", 1)[-1]
        venue_name = clean(venue.get_text()) if venue else "İş Sanat"
        g = groups.get(key)
        if not g:
            g = groups[key] = Raw(
                source="issanat", key=key, title=clean(link.get_text()), url=url, venue=venue_name,
                category_hint=clean(cat.get_text()) if cat else "", organizer="İş Sanat",
                image=img.get("src", "") if img else "")
        session = {"start": start, "venue": venue_name}
        if session not in g.sessions:
            g.sessions.append(session)
    return list(groups.values())


def fetch_issanat(f, today: date) -> list[Raw]:
    r = f.get("https://issanat.com.tr/")
    return parse_issanat(r.text) if r else []


AKBANK = "https://www.akbanksanat.com"


def parse_akbank(weeks_html: str, today: date) -> list[Raw]:
    soup = BeautifulSoup(weeks_html, "html.parser")
    groups: dict[str, Raw] = {}
    for day in soup.select("[data-day]"):
        m = re.match(r"(\d\d)\.(\d\d)$", day.get("data-day", ""))
        if not m:
            continue
        dd, mm = int(m.group(1)), int(m.group(2))
        for item in day.select("[data-category]"):
            link = item.find("a", href=True)
            spans = item.select("p > span")
            if not link or len(spans) < 2:
                continue
            hour = item.select_one("p.hour")
            hh, _, mi = clean(hour.get_text() if hour else "").partition(":")
            year = guess_year(mm, dd, today)
            session = {"start": local(year, mm, dd, int(hh), int(mi or 0)) if hh.isdigit()
                       else local(year, mm, dd)}
            if not hh.isdigit():
                session["date_only"] = True
            url = urljoin(AKBANK, link["href"].split("?")[0])
            key = re.sub(r"-\d\d-\d\d-\d\d$", "", url.rsplit("/", 1)[-1])  # slug ends with a session date
            venue = item.select_one("p.pl")
            img = re.search(r"url\('([^']+)'\)", str(item.select_one(".img div") or ""))
            venue_name = clean(venue.get_text()) if venue else "Akbank Sanat"
            g = groups.get(key)
            if not g:
                kind, name = clean(spans[0].get_text()), clean(spans[1].get_text())
                g = groups[key] = Raw(
                    source="akbank", key=key, title=name, url=url, venue=venue_name,
                    category_hint=f"{kind} {item.get('data-category', '')}", organizer="Akbank Sanat",
                    image=img.group(1) if img else "",
                    online="zoom" in fold(venue_name) or "cevrimici" in fold(venue_name))
            if session not in g.sessions:
                g.sessions.append(session)
    return list(groups.values())


def fetch_akbank(f, today: date) -> list[Raw]:
    html = []
    y, m = today.year, today.month
    for _ in range(2):  # this month and the next
        # the endpoint returns the month *before* the one asked for
        ay, am = (y + 1, 1) if m == 12 else (y, m + 1)
        r = f.post(f"{AKBANK}/handler/service.ashx",
                   data={"method": "getCalendar", "languageId": "1", "mode": "month",
                         "year": str(ay), "month": str(am)})
        if r:
            html += (r.json().get("data") or {}).get("list") or []
        y, m = ay, am
    return parse_akbank("".join(html), today)


def parse_ifturquie(html: str) -> list[Raw]:
    soup = BeautifulSoup(html, "html.parser")
    out: dict[str, Raw] = {}
    for card in soup.select(".card"):
        title, meta = card.select_one(".card-title"), [clean(p.get_text()) for p in card.select(".card-subtitle p")]
        if not title or len(meta) < 3 or fold(meta[-1]) != "istanbul":
            continue
        dates = re.findall(r"(\d\d)\.(\d\d)\.(\d{4})", meta[1])
        if not dates:
            continue
        d, mo, y = map(int, dates[0])
        clock = re.search(r"\b(\d\d):(\d\d)\b", meta[1])
        hh, mi = (int(clock.group(1)), int(clock.group(2))) if clock else (0, 0)
        session = {"start": local(y, mo, d, hh, mi)}
        ongoing = False
        if len(dates) > 1 and dates[-1] != dates[0]:
            dd, dm, dy = map(int, dates[-1])
            session.update(end=local(dy, dm, dd), date_only=True)
            ongoing = True
        elif not hh:
            session["date_only"] = True
        link = card.find_parent("a", href=True) or card.find("a", href=True)
        img = card.find("img")
        name = clean((img.get("alt") if img else "") or title.get_text())
        key = f"{fold(name)}|{session['start'][:10]}"
        out[key] = Raw(
            source="ifturquie", key=key, title=name,
            url=link["href"] if link else "https://www.ifturquie.org/etkinlik-takvimi/",
            sessions=[session], venue=meta[0], ongoing=ongoing, organizer="Institut français",
            category_hint=name.split("|")[0] if "|" in name else "kültür",
            image=img.get("src", "") if img else "")
    return list(out.values())


def fetch_ifturquie(f, today: date) -> list[Raw]:
    r = f.get("https://www.ifturquie.org/etkinlik-takvimi/")
    return parse_ifturquie(r.text) if r else []
