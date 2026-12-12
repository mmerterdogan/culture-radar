"""Text and date helpers. All times are Europe/Istanbul (UTC+3, no DST)."""
from __future__ import annotations

import html
import re
import unicodedata
from datetime import date, datetime, timedelta, timezone

TZ = timezone(timedelta(hours=3))

_FOLD = str.maketrans("çğıöşüâîûİIÇĞÖŞÜÂÎÛ", "cgiosuaiuiicgosuaiu")
MONTHS = {"ocak": 1, "subat": 2, "mart": 3, "nisan": 4, "mayis": 5, "haziran": 6,
          "temmuz": 7, "agustos": 8, "eylul": 9, "ekim": 10, "kasim": 11, "aralik": 12,
          "oca": 1, "sub": 2, "mar": 3, "nis": 4, "may": 5, "haz": 6,
          "tem": 7, "agu": 8, "eyl": 9, "eki": 10, "kas": 11, "ara": 12}


def fold(s: str | None) -> str:
    """Lowercase ASCII form for matching Turkish text."""
    text = unicodedata.normalize("NFKD", (s or "").translate(_FOLD).lower())
    text = "".join(c for c in text if not unicodedata.combining(c))  # é, â and friends
    return re.sub(r"\s+", " ", text).strip()


def clean(s: str | None) -> str:
    """Strip tags and entities, collapse whitespace."""
    if not s:
        return ""
    s = re.sub(r"(?i)<br\s*/?>|</p>|</li>", " ", s)
    s = re.sub(r"<[^>]+>", "", s)
    return re.sub(r"\s+", " ", html.unescape(s)).strip()


def shorten(s: str, n: int = 700) -> str:
    s = s.strip()
    if len(s) <= n:
        return s
    return s[:n].rsplit(" ", 1)[0] + "…"


def now() -> datetime:
    return datetime.now(TZ)


def iso(dt: datetime) -> str:
    return dt.astimezone(TZ).isoformat(timespec="minutes")


def local(y: int, m: int, d: int, hh: int = 0, mm: int = 0) -> str:
    return iso(datetime(y, m, d, hh, mm, tzinfo=TZ))


def from_naive(s: str) -> str | None:
    """'2026-12-12T20:00:00[Z|+00:00]' that is really Istanbul wall time -> ISO +03:00."""
    m = re.match(r"(\d{4})-(\d\d)-(\d\d)[T ](\d\d):(\d\d)", s or "")
    if not m:
        return None
    return local(*map(int, m.groups()))


def from_aware(s: str) -> str | None:
    """A timestamp with a real offset (or Z meaning UTC) -> Istanbul ISO."""
    try:
        dt = datetime.fromisoformat((s or "").replace("Z", "+00:00"))
    except ValueError:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=TZ)
    return iso(dt)


def guess_year(month: int, day: int, today: date) -> int:
    """Listings often omit the year: pick the next occurrence (allow 60 days of past)."""
    y = today.year
    try:
        cand = date(y, month, day)
    except ValueError:
        return y
    if (today - cand).days > 60:
        return y + 1
    return y


def parse_tr_date(s: str, today: date, default_time: tuple[int, int] | None = None) -> tuple[str, bool] | None:
    """Parse '12 Aralık 2026, 20:00', '16 Ara', '12 Aralık Cumartesi, 15:00'.

    Returns (iso, date_only) or None.
    """
    f = fold(s)
    m = re.search(r"\b(\d{1,2})\s+([a-z]+)\.?(?:\s+(\d{4}))?", f)
    if not m or m.group(2) not in MONTHS:
        return None
    day, month = int(m.group(1)), MONTHS[m.group(2)]
    year = int(m.group(3)) if m.group(3) else guess_year(month, day, today)
    t = re.search(r"\b([01]?\d|2[0-3])[:.]([0-5]\d)\b", f[m.end():])
    try:
        if t:
            return local(year, month, day, int(t.group(1)), int(t.group(2))), False
        if default_time:
            return local(year, month, day, *default_time), False
        return local(year, month, day), True
    except ValueError:
        return None


def parse_tr_range(text: str, today: date) -> dict | None:
    """'25 Haziran - 27 Aralık 2026', '10-24 Aralık 2026', '9 Haziran 2026 - Devam Ediyor'.

    Returns {"start", "end"?, "date_only": True, "ongoing": bool} or None.
    """
    f = fold(text).replace("–", "-").replace("—", "-")
    f = re.sub(r"\b(\d{1,2})\s*-\s*(\d{1,2})\s+([a-z]+)", r"\1 \3 - \2 \3", f)
    parts = [p.strip() for p in f.split("-") if p.strip()]
    if not parts:
        return None
    if len(parts) == 1:
        one = parse_tr_date(parts[0], today)
        return {"start": one[0], "date_only": one[1], "ongoing": False} if one else None
    end = parse_tr_date(parts[1], today)
    year = re.search(r"\b(20\d\d)\b", parts[1])
    first = parts[0] if re.search(r"\b20\d\d\b", parts[0]) or not year else f"{parts[0]} {year.group(1)}"
    start = parse_tr_date(first, today)
    if not start:
        return None
    if not end:  # "Devam Ediyor"
        return {"start": start[0], "date_only": True, "ongoing": True}
    begin = start[0]
    if begin > end[0]:  # "20 Aralık - 5 Ocak 2027"
        begin = str(int(begin[:4]) - 1) + begin[4:]
    return {"start": begin, "end": end[0], "date_only": True, "ongoing": True}
