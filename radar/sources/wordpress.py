"""WordPress-based venues with a REST endpoint: Müze Gazhane and kultur.istanbul (İBB)."""
from __future__ import annotations

import re
from datetime import date

from bs4 import BeautifulSoup

from ..models import Raw
from ..util import clean, fold, from_naive, local, shorten

GAZHANE_API = "https://muzegazhane.istanbul/wp-json/wp/v2/{kind}?per_page=100&orderby=date&order=desc"


def parse_gazhane(posts: list, today: date) -> list[Raw]:
    out = []
    for p in posts:
        acf = p.get("acf")
        if not isinstance(acf, dict):
            continue
        folded = {fold(k).replace("_", " ").strip(): v for k, v in acf.items()}

        def get(*words):
            return next((v for k, v in folded.items() if all(w in k for w in words) and v), "")

        start = from_naive(str(get("baslangic")))
        end = from_naive(str(get("bitis")))
        if not start or (end or start)[:10] < today.isoformat():
            continue
        session = {"start": start}
        ongoing = bool(end and end[:10] != start[:10])
        if end:
            session["end"] = end
        fee = fold(str(get("etkinlik ucreti") or get("ucret")))
        ticket = str(get("bilet satis") or get("kayit baglantisi"))
        out.append(Raw(
            source="gazhane", key=str(p.get("id")), title=clean((p.get("title") or {}).get("rendered")),
            url=p.get("link", ""), sessions=[session], ongoing=ongoing,
            venue="Müze Gazhane" + (f" - {clean(str(get('konumu')))}" if get("konumu") else ""),
            category_hint=clean(str(get("kategorisi"))) or ("Sergi" if p.get("type") == "sergiler" else ""),
            description=shorten(clean(str(get("aciklama")))), organizer="Müze Gazhane",
            ticket_url=ticket if ticket.startswith("https://") else "",
            is_free=True if "ucretsiz" in fee else False if "ucretli" in fee else None,
        ))
    return out


def fetch_gazhane(f, today: date) -> list[Raw]:
    posts = []
    for kind in ("etkinlikler", "sergiler"):
        r = f.get(GAZHANE_API.format(kind=kind))
        if r:
            posts += r.json()
    return parse_gazhane(posts, today)


KULTUR_API = "https://kultur.istanbul/wp-json/wp/v2/event_listing?per_page=60"


def _dmy(text: str) -> str | None:
    m = re.search(r"(\d\d)-(\d\d)-(\d{4})(?:\s+(\d\d):(\d\d))?", text)
    if not m:
        return None
    d, mo, y, hh, mi = (int(x or 0) for x in m.groups())
    return local(y, mo, d, hh, mi)


def parse_kultur_page(html: str, post: dict) -> Raw | None:
    soup = BeautifulSoup(html, "html.parser")
    times = [clean(x.get_text()) for x in soup.select(".wpem-event-date-time-text")]
    start = _dmy(times[0]) if times else None
    if not start:
        return None
    end = _dmy(times[1]) if len(times) > 1 else None
    session = {"start": start}
    ongoing = bool(end and end[:10] != start[:10])
    if ongoing:
        session["end"] = end
    if start[11:16] == "00:00":
        session["date_only"] = True
    # only the event's own label box; later boxes on the page repeat unrelated labels
    box = soup.select_one(".wpem-event-type")
    types = [clean(x.get_text()) for x in box.select(".wpem-event-type-text")] if box else []
    venue = soup.select_one(".wpem-event-category-text")
    body = soup.select_one(".wpem-single-event-body-content")
    img = soup.find("meta", property="og:image")
    return Raw(
        source="kulturistanbul", key=str(post.get("id")),
        title=clean((post.get("title") or {}).get("rendered")), url=post.get("link", ""),
        sessions=[session], ongoing=ongoing,
        venue=clean(venue.get_text()) if venue else "", category_hint=" ".join(types),
        description=shorten(clean(body.get_text(" "))) if body else "", organizer="İBB Kültür",
        is_free=True if any("ucretsiz" in fold(t) for t in types) else None,
        image=img.get("content", "") if img else "",
    )


def fetch_kultur(f, today: date) -> list[Raw]:
    r = f.get(KULTUR_API)
    if not r:
        return []
    out = []
    for post in r.json():
        page = f.get(post.get("link", ""))
        item = parse_kultur_page(page.text, post) if page else None
        if item and (item.sessions[0].get("end") or item.sessions[0]["start"])[:10] >= today.isoformat():
            out.append(item)
    return out
