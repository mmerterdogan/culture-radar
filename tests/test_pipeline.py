from datetime import datetime

from radar import dedup, scoring
from radar.classify import classify, is_child
from radar.models import Raw
from radar.pipeline import NOT_EVENT, track, upcoming
from radar.util import TZ, fold, from_aware, from_naive, parse_tr_date, parse_tr_range
from radar.venues import locate

AT = datetime(2026, 12, 12, 9, 0, tzinfo=TZ)
TODAY = AT.date()


def raw(source, title, venue="", start="2026-12-20T20:00+03:00", **kw):
    return Raw(source=source, key=title + venue + start, title=title, url="https://x",
               sessions=[{"start": start}], venue=venue, **kw)


def test_times():
    assert from_naive("2026-12-12T14:00:00Z") == "2026-12-12T14:00+03:00"  # wall time mislabelled Z
    assert from_aware("2026-12-12T11:00:00Z") == "2026-12-12T14:00+03:00"  # real UTC
    assert parse_tr_date("16 Ara, 20:00", TODAY) == ("2026-12-16T20:00+03:00", False)
    assert parse_tr_date("5 Ocak", TODAY)[0].startswith("2027-01-05")
    span = parse_tr_range("10-24 Aralık 2026", TODAY)
    assert span["start"][:10] == "2026-12-10" and span["end"][:10] == "2026-12-24"


def test_fold():
    assert fold("CINÉCOLLECTIVE İstanbul Şişli") == "cinecollective istanbul sisli"


def test_classify():
    assert classify("Kuğu Gölü Balesi") == "sahne.bale"
    assert classify("Fındıkkıran Müzikali") == "sahne.muzikal"
    assert classify("İstanbul Devlet Senfoni Orkestrası Konserleri", "Konser") == "muzik.klasik"
    assert classify("Çaça Dans Atölyesi") == "atolye.hareket"
    assert classify("Quiz Night: Dizi Film Müzik") == "sosyal.oyun"
    assert classify("Okuma Kulübü: Tatar Çölü") == "dusunce.edebiyat"
    assert classify("Akşam buluşması", "", "etkinlik tarihleri arasında", "meetup") != "dusunce.tarih"


def test_child_and_products():
    assert is_child("Minik Kuğular Bale Atölyesi")
    assert not is_child("Kuğu Gölü Balesi")
    assert NOT_EVENT.search(fold("Konser Hediye Kartı"))


def test_locate():
    assert locate("Müze Gazhane")["side"] == "anadolu"
    assert locate("Atatürk Kültür Merkezi")["district"] == "Beyoğlu"
    assert locate("Bilinmeyen Salon")["district"] == ""  # never guessed
    assert locate("x", online=True)["side"] == "online"


def test_dedup_across_sources():
    a = raw("zorlu", "Kid Francescoli", "Zorlu PSM")
    b = raw("bugece", "KID FRANCESCOLI", "Zorlu PSM - Studio", "2026-12-20T21:00+03:00")
    c = raw("akm", "Kid Francescoli", "Zorlu PSM", "2026-12-27T20:00+03:00")  # another day
    assert sorted(len(g) for g in dedup.group([a, b, c])) == [1, 2]


def test_dedup_missing_venue_same_source():
    assert len(dedup.group([raw("meetup", "Cumartesi Buluşmaları", "Zemin Art"),
                            raw("meetup", "Cumartesi Buluşmaları")])) == 1


def test_upcoming_keeps_running_exhibition():
    show = [{"start": "2026-06-01T00:00+03:00", "end": "2026-12-27T00:00+03:00", "date_only": True}]
    gone = [{"start": "2026-12-01T20:00+03:00"}]
    assert upcoming(show, AT) and not upcoming(gone, AT)


def event(**kw):
    base = {"id": "", "title": "Oyun", "category": "sahne.tiyatro", "sessions": [{"start": "2026-12-20T20:00+03:00"}],
            "ongoing": False, "status": "", "sources": [{"id": "akm", "key": "1"}], "confidence": 0.8}
    return {**base, **kw}


def test_track_records_date_change_and_vanished():
    old = [event(id="abc", first_seen="2026-12-01T00:00+03:00")]
    moved = track([event(sessions=[{"start": "2026-12-22T20:00+03:00"}])], old, AT, {"akm": ("", 0)})
    assert moved[0]["id"] == "abc" and moved[0]["changes"][0]["type"] == "tarih"
    vanished = track([], old, AT, {"akm": ("", 0)})
    assert vanished[0]["missing"] and vanished[0]["confidence"] < 0.8
    assert track([], old, AT, {}) == []  # source did not answer: nothing to conclude


def test_score_explains_itself():
    subs, reasons, tags = scoring.score(event(title="Hamlet - Shakespeare", venue="AKM", is_free=True), 1)
    assert all(0 <= v <= 1 for v in subs.values())
    assert {"culture", "value", "quality"} <= {r[0] for r in reasons}
    assert "ucretsiz" in tags
