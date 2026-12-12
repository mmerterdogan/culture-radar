"""Registry: source id -> fetch function. Metadata for each id lives in kaynaklar.yaml."""
from . import museums, music, platforms, theatres, universities, venues_api, wordpress

FETCHERS = {
    "akm": venues_api.fetch_akm,
    "operabale": venues_api.fetch_operabale,
    "iksv": venues_api.fetch_iksv,
    "arter": venues_api.fetch_arter,
    "bugece": venues_api.fetch_bugece,
    "sehirtiyatrolari": theatres.fetch_ibb,
    "zorlu": theatres.fetch_zorlu,
    "salt": museums.fetch_salt,
    "pera": museums.fetch_pera,
    "istanbulmodern": museums.fetch_modern,
    "ssm": museums.fetch_ssm,
    "borusan": music.fetch_borusan,
    "issanat": music.fetch_issanat,
    "akbank": music.fetch_akbank,
    "ifturquie": music.fetch_ifturquie,
    "gazhane": wordpress.fetch_gazhane,
    "kulturistanbul": wordpress.fetch_kultur,
    "meetup": platforms.fetch_meetup,
    "eventbrite": platforms.fetch_eventbrite,
    "msgsu": universities.fetch_msgsu,
    "ytu": universities.fetch_ytu,
}
