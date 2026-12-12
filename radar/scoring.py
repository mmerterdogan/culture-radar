"""Explainable, person-independent sub-scores (0-1) with one reason per claim.

Personal parts (weights, "new to you", discovery mix) live in site/js/scoring.js.
Every number here comes from a visible rule, never from a model's opinion.
"""
from __future__ import annotations

import json
import re
from pathlib import Path

from .util import fold

ROOT = Path(__file__).resolve().parent.parent
CATEGORIES = json.loads((ROOT / "data" / "kategoriler.json").read_text(encoding="utf-8"))["categories"]

CLASSICS = ["shakespeare", "moliere", "cehov", "chekhov", "brecht", "ibsen", "lorca", "aristophanes", "sofokles",
            "euripides", "dostoyevski", "tolstoy", "kafka", "mozart", "beethoven", "bach", "chopin", "vivaldi",
            "tchaikovsky", "caykovski", "verdi", "puccini", "bizet", "mahler", "brahms", "stravinsky", "haydn",
            "debussy", "calvino", "nazim hikmet", "haldun taner", "orhan kemal", "sabahattin ali", "tanpinar"]
RARE = re.compile(r"ilk kez|tek gece|tek gosterim|tek konser|promiyer|premiere|retrospektif|dunya promiyeri|"
                  r"son gosterim|veda|ozel gosterim|bir kereye|once in")
FESTIVAL = re.compile(r"festival|bienal|biennial|filmekimi|fuar")
LIMITED = re.compile(r"kontenjan|sinirli|limited (spots|seats|capacity)|kayit zorunlu|rsvp")
OPEN_TO_ALL = re.compile(r"herkese acik|baslangic|on bilgi (gerekmez|sart degil)|beginner|all levels|no experience")
SPECTATOR = ("sahne.", "sinema.", "muzik.", "gorsel.", "dusunce.tarih", "dusunce.soylesi", "miras.", "bilim.bilim")
INSTITUTION_BONUS = re.compile(r"devlet|sehir tiyatrolari|filarmoni|senfoni|bifo|idso|iksv")


def classic_in(text: str) -> str:
    return next((c for c in CLASSICS if re.search(rf"\b{c}\b", text)), "")


def score(ev: dict, tier: int) -> tuple[dict, list, list]:
    """Returns (subs, reasons [[criterion, text]], tags)."""
    cat = CATEGORIES[ev["category"]]
    text = fold(f"{ev['title']} {ev.get('description', '')}")
    title = fold(ev["title"])
    reasons: list[list[str]] = []
    tags: list[str] = []

    culture = cat["culture"]
    classic = classic_in(text)
    if classic and ev["category"].startswith(("sahne.", "muzik.", "sinema.", "dusunce.")):
        culture = min(1.0, culture + 0.1)
        reasons.append(["culture", f"Repertuvarda {classic.title()} var: kültür tarihinin temel adlarından"])
    elif culture >= 0.8:
        reasons.append(["culture", f"{cat['label']}: genel kültüre doğrudan katkısı yüksek bir alan"])

    social = cat["social"]
    if social >= 0.7:
        reasons.append(["social", "Katılımcıların birbiriyle konuştuğu bir format; yeni insanlarla tanışmaya uygun"])
        tags.append("tanisma")
    elif social >= 0.5:
        reasons.append(["social", "Soru-cevap ya da sohbet imkânı olan bir format"])

    quality = {1: 0.8, 2: 0.5, 3: 0.35}[tier]
    if tier == 1:
        who = ev.get("organizer") or ev.get("venue") or "Düzenleyen kurum"
        if INSTITUTION_BONUS.search(fold(who)):
            quality = 0.9
        reasons.append(["quality", f"Kurumsal program ({who}), bilgiler resmî kaynaktan"])
    elif tier == 3:
        reasons.append(["quality", "Açık platform ilanı; kaliteyi ve düzenleyeni kayıt öncesi kontrol et"])

    sessions = ev["sessions"]
    uniqueness = 0.5
    if ev.get("ongoing"):
        uniqueness = 0.35
        tags.append("surekli")
    elif len(sessions) == 1:
        uniqueness = 0.65
        tags.append("tek_seferlik")
    elif len(sessions) >= 4:
        uniqueness = 0.25
        tags.append("duzenli")
    if FESTIVAL.search(title) or FESTIVAL.search(fold(ev.get("category_hint", ""))):
        uniqueness = min(1.0, uniqueness + 0.25)
        tags.append("festival")
        reasons.append(["uniqueness", "Festival / bienal programı: yılın sınırlı bir döneminde"])
    if RARE.search(text):
        uniqueness = min(1.0, uniqueness + 0.25)
        tags.append("nadir")
        reasons.append(["uniqueness", "Duyuruda tekrarı olmayan / ilk kez yapıldığı belirtiliyor"])
    elif "tek_seferlik" in tags and tier == 1:
        reasons.append(["uniqueness", "Programda tek tarih görünüyor"])
    if ev["category"] in ("sahne.opera", "sahne.bale", "sahne.kukla", "sahne.performans"):
        uniqueness = min(1.0, uniqueness + 0.1)

    price = ev.get("price_min")
    if ev.get("is_free"):
        value = 1.0
        tags.append("ucretsiz")
        reasons.append(["value", "Ücretsiz"])
    elif price is None:
        value = 0.5
    else:
        value = 0.85 if price <= 250 else 0.65 if price <= 600 else 0.45 if price <= 1500 else 0.25
        if price <= 250:
            reasons.append(["value", f"Giriş {price:.0f} TL'den başlıyor"])

    if ev.get("online"):
        access = 1.0
        tags.append("online")
        reasons.append(["access", "Çevrimiçi: ulaşım gerektirmiyor"])
    elif ev.get("district") in ("Beyoğlu", "Kadıköy", "Şişli", "Beşiktaş", "Üsküdar", "Fatih"):
        access = 0.9
        if ev.get("transit"):
            reasons.append(["access", f"Toplu taşımayla kolay: {ev['transit']}"])
    elif ev.get("district"):
        access = 0.55
    else:
        access = 0.5

    if OPEN_TO_ALL.search(text) or ev["category"].startswith(SPECTATOR):
        tags.append("baslangic")
    if LIMITED.search(text):
        tags.append("kontenjan")
    if ev["category"].startswith(SPECTATOR) or ev["category"] in ("dusunce.edebiyat", "sosyal.dil", "atolye.sanat"):
        tags.append("tek_basina")
    if ev["category"] in ("sahne.standup", "muzik.populer", "muzik.elektronik", "yasam.gastronomi",
                          "sosyal.oyun", "sahne.muzikal", "atolye.sanat", "doga.spor"):
        tags.append("arkadasla")

    subs = {"culture": culture, "social": social, "quality": quality,
            "uniqueness": uniqueness, "value": value, "access": access}
    return {k: round(v, 2) for k, v in subs.items()}, reasons, tags


def confidence(ev: dict, tier: int, stale_days: float) -> float:
    c = {1: 0.5, 2: 0.35, 3: 0.25}[tier]
    c += 0.1 * any(not s.get("date_only") for s in ev["sessions"])
    c += 0.1 * bool(ev.get("venue") or ev.get("online"))
    c += 0.1 * bool(ev.get("description"))
    c += 0.1 * (ev.get("is_free") is not None or ev.get("price_min") is not None)
    c += 0.1 * bool(ev.get("ticket_url"))
    c += 0.1 * (len(ev.get("sources", [])) > 1)
    c -= 0.15 * bool(ev.get("conflicts"))
    c -= 0.25 * bool(ev.get("missing"))
    c -= 0.15 * (stale_days > 2)
    return round(max(0.05, min(1.0, c)), 2)
