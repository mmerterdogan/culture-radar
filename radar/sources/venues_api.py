"""Sources with public JSON endpoints: AKM, State Opera and Ballet, İKSV, Arter, bugece."""
from __future__ import annotations

import json
import re
from datetime import date
from urllib.parse import quote

from ..models import Raw
from ..util import clean, fold, from_aware, from_naive, iso, local, now, parse_tr_date, shorten

AKM_API = "https://cms-api.akmistanbul.gov.tr/core/akm/activity/filter-result?language=tr&pageIndex=1&pageSize=300"


def parse_akm(data: dict) -> list[Raw]:
    out = []
    for e in data.get("attributes", {}).get("list", []):
        slug = e.get("slug")
        starts = [s for s in (from_naive(x) for x in e.get("activityVariantDateCalendar") or []) if s]
        if not slug or not starts:
            continue
        dur = re.search(r"(\d+)\s*(?:dk|dakika|min)", fold(e.get("durationString")))
        img = (e.get("profileImageHorizontal") or {}).get("src") or ""
        place = clean(e.get("placeText"))
        out.append(Raw(
            source="akm", key=slug, title=clean(e.get("title")),
            url=f"https://akmistanbul.gov.tr/tr/etkinlik/{quote(slug)}",
            sessions=[{"start": s} for s in starts],
            venue="Atatürk Kültür Merkezi" + (f" - {place}" if place else ""),
            category_hint=clean((e.get("activityType") or {}).get("title")),
            description=shorten(clean(e.get("description") or e.get("shortDescription"))),
            ticket_url=e.get("ticketLink") or "",
            image=f"https://cdn.akmistanbul.gov.tr/{img}" if img else "",
            is_free=True if e.get("isFree") else None,
            duration_min=int(dur.group(1)) if dur else None,
        ))
    return out


def fetch_akm(f, today: date) -> list[Raw]:
    r = f.get(AKM_API)
    return parse_akm(r.json()) if r else []


DOB_API = "https://apimain.operabale.gov.tr/v1/web/temsil/listele"


def parse_operabale(data: list) -> list[Raw]:
    groups: dict[str, Raw] = {}
    for e in data:
        if fold(e.get("mudurlukAdi")) != "istanbul":
            continue
        start = from_naive(e.get("oyunTarihi"))
        slug = e.get("seoUrl")
        if not start or not slug:
            continue
        stage = clean(e.get("sahneAdi")).replace("AKM ", "Atatürk Kültür Merkezi ")
        key = f"{slug}|{fold(stage)}"
        if key not in groups:
            ticket = e.get("seoFullUrl") or ""
            groups[key] = Raw(
                source="operabale", key=key, title=clean(e.get("eserAdi")),
                url=f"https://www.operabale.gov.tr/shows/{slug}",
                venue=stage, category_hint=clean(e.get("eserGrupAdi")),
                description=shorten(clean(e.get("eserKonu"))),
                organizer="İstanbul Devlet Opera ve Balesi",
                ticket_url=ticket if ticket.startswith("https://") else "",
            )
        groups[key].sessions.append({"start": start})
    return list(groups.values())


def fetch_operabale(f, today: date) -> list[Raw]:
    r = f.get(DOB_API)
    return parse_operabale(r.json()) if r else []


IKSV_API = "https://www.iksv.org/plugins/iksv/plugins.ashx"
IKSV_CATEGORIES = {"programFilm": 32249, "programMusic": 734, "programCaz": 3142, "programTiyatro": 9194,
                   "programBienal": 22105, "programSalon": 4582, "programFilmEkimi": 36976,
                   "programOzel": 28713}


def parse_iksv(data: dict) -> list[Raw]:
    out = []
    for e in data.get("data", []):
        alias = e.get("alias") or ""
        url = alias if alias.startswith("https://") else f"https://{alias}" if alias else "https://www.iksv.org/tr"
        sessions = []
        for p in e.get("programs") or []:
            m = re.match(r"(\d\d)\.(\d\d)\.(\d{4})(?:\s+(\d\d):(\d\d))?", p.get("dateString") or "")
            if not m:
                continue
            d, mo, y, hh, mm = (int(x or 0) for x in m.groups())
            s = {"start": local(y, mo, d, hh, mm), "venue": clean(p.get("place"))}
            if not hh:
                s["date_only"] = True
            if p.get("ticketUrl"):
                s["ticket_url"] = p["ticketUrl"]
            sessions.append(s)
        if not sessions:
            continue
        section = " ".join(x.split(":")[0] for x in (e.get("section") or "").split(","))
        out.append(Raw(
            source="iksv", key=str(e.get("articleId")), title=clean(e.get("headline")), url=url,
            sessions=sessions, venue=sessions[0].get("venue") or clean(e.get("place")),
            category_hint=f"{clean(e.get('category'))} {section} {clean(e.get('zone'))}".strip(),
            description=shorten(clean(e.get("description"))), organizer="İKSV",
            ticket_url=sessions[0].get("ticket_url", ""),
        ))
    return out


def fetch_iksv(f, today: date) -> list[Raw]:
    form = {"lang": "tr", "plugin": "events", "itemCount": "300", "currentPage": "1", **IKSV_CATEGORIES}
    r = f.post(IKSV_API, data=form)
    return parse_iksv(r.json()) if r else []


ARTER_API = "https://www.arter.org.tr/EventType.aspx/"


def parse_arter(items: list, today: date) -> list[Raw]:
    out = []
    for e in items:
        text = clean(e.get("EventDates"))
        kind = "sergi" if e.get("EventCategoryID") == 1 else "etkinlik"
        slug, eid = e.get("EventHeaderURL"), e.get("EventID")
        if not slug or not eid:
            continue
        f_text = fold(text).replace("’", "'")
        until = "kadar" in f_text
        since = "itibaren" in f_text
        parsed = parse_tr_date(re.sub(r"['’].*", "", text), today)
        if not parsed:
            continue
        start, date_only = parsed
        session = {"start": start, "date_only": date_only}
        ongoing = kind == "sergi"
        if until:
            session = {"start": local(today.year, today.month, today.day), "end": start, "date_only": True}
        elif since:
            ongoing = True
        img = e.get("EventListImageFile") or ""
        out.append(Raw(
            source="arter", key=str(eid), title=clean(e.get("EventHeaderTR")),
            url=f"https://www.arter.org.tr/{kind}/{slug}/{eid}", sessions=[session], ongoing=ongoing,
            venue="Arter", category_hint=f"{clean(e.get('CategoryNameTR'))} {clean(e.get('SubCategoryNameTR'))}",
            description=shorten(clean(e.get("EventSubHeaderTR"))), organizer="Arter",
            image=f"https://www.arter.org.tr{img}" if img.startswith("/") else "",
        ))
    return out


def fetch_arter(f, today: date) -> list[Raw]:
    items = []
    for category in (1, 2):
        for method in ("LoadCurrentEvents", "LoadNextEvents"):
            r = f.post(ARTER_API + method, data=f"{{dataCount:60,CategoryID:{category}}}",
                       headers={"Content-Type": "application/json; charset=utf-8"})
            if not r:
                continue
            d = r.json().get("d") or []
            items += json.loads(d) if isinstance(d, str) else d
    return parse_arter(items, today)


BUGECE_FEED = "https://bugece.co/api/feeds/events/products"


def parse_bugece(data: dict) -> list[Raw]:
    out = []
    for p in data.get("products", []):
        title = clean(p.get("title"))
        desc = (p.get("description") or {}).get("plain") or ""
        parts = [x.strip() for x in desc.split("·")]
        when = next((x for x in parts if re.match(r"\d{4}-\d\d-\d\dT", x)), "")
        if "istanbul" not in fold(desc) or not when or "membership" in fold(title):
            continue
        start = from_aware(when)
        if not start:
            continue
        variants = p.get("variants") or []
        prices = [v["price"]["amount"] / 100 for v in variants if (v.get("price") or {}).get("amount")]
        sold = variants and all(not (v.get("availability") or {}).get("available", True) for v in variants)
        seller = ((variants[0].get("seller") or {}).get("name") if variants else "") or ""
        genres = parts[-1] if parts and parts[-1] != when else ""
        url = p.get("url") or ""
        out.append(Raw(
            source="bugece", key=str(p.get("id")), title=title, url=url, ticket_url=url,
            sessions=[{"start": start}], venue=clean(seller), category_hint=f"elektronik {genres}",
            description=shorten(clean(desc)), organizer=clean(seller),
            price_min=min(prices) if prices else None, price_max=max(prices) if prices else None,
            status="tukendi" if sold else "",
            image=((p.get("media") or [{}])[0]).get("url") or "",
        ))
    return out


def fetch_bugece(f, today: date) -> list[Raw]:
    r = f.get(BUGECE_FEED)
    return parse_bugece(r.json()) if r else []
