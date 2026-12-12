"""Raw event as produced by a source module."""
from __future__ import annotations

from dataclasses import asdict, dataclass, field


@dataclass
class Raw:
    source: str
    key: str                      # stable id within the source
    title: str
    url: str
    sessions: list = field(default_factory=list)   # [{"start", "end"?, "venue"?, "status"?, "ticket_url"?, "date_only"?}]
    venue: str = ""
    address: str = ""
    category_hint: str = ""       # the source's own category label(s)
    description: str = ""
    organizer: str = ""
    ticket_url: str = ""
    image: str = ""
    price_min: float | None = None
    price_max: float | None = None
    is_free: bool | None = None
    status: str = ""              # "", "tukendi", "iptal", "ertelendi"
    ongoing: bool = False         # exhibition-like: open during a date range, not a single seance
    age_limit: str = ""
    duration_min: int | None = None
    language: str = ""
    online: bool = False
    registration: bool | None = None

    def to_dict(self) -> dict:
        return {k: v for k, v in asdict(self).items()
                if k in ("source", "key", "title", "url") or v not in ("", None, False, [])}

    @classmethod
    def from_dict(cls, d: dict) -> "Raw":
        return cls(**d)
