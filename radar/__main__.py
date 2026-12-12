"""Culture Radar command line.

python -m radar run [--priority] [--only a,b]   fetch sources and rebuild data/events.json
python -m radar rebuild                         rebuild from data/raw without any network
python -m radar health [a,b]                    try parsers live, print samples, write nothing
python -m radar site                            assemble _site/ (site + public data) for Pages
"""
from __future__ import annotations

import argparse
import logging
import shutil
import sys

from . import pipeline
from .http import Fetcher
from .sources import FETCHERS
from .util import now

PUBLIC_DATA = ["events.json", "kategoriler.json", "communities.json", "source_health.json", "run_log.json"]


def health(only: list[str]) -> int:
    bad = 0
    for sid, fn in FETCHERS.items():
        if only and sid not in only:
            continue
        try:
            items = fn(Fetcher(delay=1.0, retries=1), now().date())
        except Exception as exc:
            print(f"HATA  {sid:18} {type(exc).__name__}: {exc}")
            bad += 1
            continue
        if not items:
            print(f"BOŞ   {sid:18}")
            bad += 1
            continue
        x = items[0]
        print(f"OK    {sid:18} {len(items):4}  ör: {x.title[:50]} | {x.sessions[0]['start'][:16]} | {x.venue[:30]}")
    print(f"{bad} kaynak sorunlu" if bad else "tüm kaynaklar veri döndürdü")
    return 0


def site() -> int:
    out = pipeline.ROOT / "_site"
    if out.exists():
        shutil.rmtree(out)
    shutil.copytree(pipeline.ROOT / "site", out)
    (out / "data" / "guides").mkdir(parents=True)
    for name in PUBLIC_DATA:
        src = pipeline.DATA / name
        if src.exists():
            shutil.copy(src, out / "data" / name)
    guides = sorted((pipeline.DATA / "guides").glob("*.json"))
    index = []
    for g in guides:
        if g.name == "index.json":
            continue
        shutil.copy(g, out / "data" / "guides" / g.name)
        meta = pipeline.read_json(g, {})
        index.append({"slug": g.stem, "title": meta.get("title", g.stem), "match": meta.get("match", {})})
    pipeline.write_json(out / "data" / "guides" / "index.json", index)
    print(f"_site hazır: {len(index)} rehber")
    return 0


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    ap = argparse.ArgumentParser(prog="radar")
    ap.add_argument("command", choices=["run", "rebuild", "health", "site"])
    ap.add_argument("sources", nargs="?", default="")
    ap.add_argument("--only", default="")
    ap.add_argument("--priority", action="store_true")
    args = ap.parse_args()
    only = [s for s in (args.only or args.sources).split(",") if s]

    if args.command == "health":
        return health(only)
    if args.command == "site":
        return site()
    if args.command == "run":
        pipeline.fetch(only=only, priority=args.priority)
    out = pipeline.build()
    st = out["stats"]
    print(f"{st['events']} etkinlik · {st['raw_items']} ham öğe · {st['merged_duplicates']} birleştirildi · "
          f"{st['cross_source']} çok kaynaklı · {st['categories']} kategori · {st['free']} ücretsiz · "
          f"{st['sources_ok']}/{st['sources_total']} kaynak")
    for w in out["warnings"]:
        print("UYARI:", w)
    # a scan that yields nothing is a failure, so the workflow alarms instead of publishing an empty site
    return 0 if st["events"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
