"""Parser tests on trimmed excerpts of real responses (captured 2026-12-12)."""
import json
from datetime import date
from pathlib import Path

from radar.sources import museums, platforms, venues_api

FIX = Path(__file__).parent / "fixtures"
TODAY = date(2026, 12, 12)


def load(name):
    text = (FIX / name).read_text(encoding="utf-8")
    return json.loads(text) if name.endswith(".json") else text


def check(items):
    assert items
    for x in items:
        assert x.title and x.url.startswith("https://") and x.sessions
        assert x.sessions[0]["start"].endswith("+03:00")


def test_akm():
    check(venues_api.parse_akm(load("akm.json")))


def test_bugece():
    check(venues_api.parse_bugece(load("bugece.json")))


def test_arter():
    check(venues_api.parse_arter(load("arter.json"), TODAY))


def test_meetup():
    check(platforms.parse_meetup(load("meetup.json")))


def test_salt_reads_exhibition_end():
    items = museums.parse_salt(load("salt.html"), TODAY)
    check(items)
    assert items[0].ongoing and items[0].sessions[0]["end"].startswith("2027-02-14")


def test_salt_tour_dates():
    html = "<p>18 Ekim 2026, 16.00</p><p>17 Aralık 2026, 18.30</p>"
    assert museums.salt_dates(html) == ["2026-10-18T16:00+03:00", "2026-12-17T18:30+03:00"]


def test_eventbrite_detail_time_beats_list_date():
    item = platforms.parse_eventbrite(
        '<script type="application/ld+json">{"itemListElement":[{"item":{"name":"Show",'
        '"url":"https://x/show-1","startDate":"2027-01-21"}}]}</script>')[0]
    platforms.exact_time(item, '"startDate":"2027-01-22T21:00:00+03:00"')
    assert item.sessions == [{"start": "2027-01-22T21:00+03:00"}]
