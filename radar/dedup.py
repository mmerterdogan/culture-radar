"""Group raw items that describe the same event (within a source and across platforms)."""
from __future__ import annotations

import re

from rapidfuzz import fuzz

from .models import Raw
from .util import fold

NOISE = re.compile(r"\b(konser|konseri|tiyatro|oyunu|istanbul|bilet|biletleri|etkinligi)\b")


def norm_title(title: str) -> str:
    t = re.sub(r"[^a-z0-9 ]+", " ", fold(title))
    stripped = re.sub(r"\s+", " ", NOISE.sub(" ", t)).strip()
    return stripped if len(stripped) >= 5 else re.sub(r"\s+", " ", t).strip()


def days(item: Raw) -> set[str]:
    return {s["start"][:10] for s in item.sessions}


def times(item: Raw) -> set[str]:
    return {s["start"][:16] for s in item.sessions if not s.get("date_only")}


def same_event(a: Raw, b: Raw, ta: str, tb: str) -> bool:
    """Cross-source match: similar title, a shared day, and a compatible venue or start time."""
    if not days(a) & days(b):
        return False
    close = fuzz.token_sort_ratio(ta, tb) >= 88
    contained = min(len(ta), len(tb)) >= 10 and len(min(ta, tb, key=len).split()) >= 2 \
        and fuzz.token_set_ratio(ta, tb) >= 96
    if not close and not contained:
        return False
    va, vb = fold(a.venue), fold(b.venue)
    return not va or not vb or bool(times(a) & times(b)) or fuzz.partial_ratio(va, vb) >= 70


def group(items: list[Raw]) -> list[list[Raw]]:
    parent = list(range(len(items)))

    def find(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    def union(i: int, j: int) -> None:
        parent[find(j)] = find(i)

    titles = [norm_title(x.title) for x in items]

    # 1) repeated instances inside one source (weekly meetups): identical title and venue
    seen: dict[tuple, int] = {}
    for i, x in enumerate(items):
        key = (x.source, titles[i], fold(x.venue))
        if key in seen:
            union(seen[key], i)
        else:
            seen[key] = i
    # the same listing sometimes arrives once with the venue and once without
    for (source, title, venue), i in seen.items():
        if venue:
            j = seen.get((source, title, ""))
            if j is not None and days(items[i]) & days(items[j]):
                union(i, j)

    # 2) across sources, compared only among items that share a day
    by_day: dict[str, list[int]] = {}
    for i, x in enumerate(items):
        for d in days(x):
            by_day.setdefault(d, []).append(i)
    checked: set[tuple[int, int]] = set()
    for bucket in by_day.values():
        for n, i in enumerate(bucket):
            for j in bucket[n + 1:]:
                if items[i].source == items[j].source or (i, j) in checked:
                    continue
                checked.add((i, j))
                if find(i) != find(j) and same_event(items[i], items[j], titles[i], titles[j]):
                    union(i, j)

    groups: dict[int, list[Raw]] = {}
    for i, x in enumerate(items):
        groups.setdefault(find(i), []).append(x)
    return list(groups.values())
