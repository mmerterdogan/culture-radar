"""Rule-based category assignment from the source's label, the title and the description."""
from __future__ import annotations

import re

from .util import fold

# (category, regex on folded text). Order breaks ties: specific before generic.
RULES: list[tuple[str, str]] = [
    ("sahne.kukla", r"\bkukla|golge oyunu|golge tiyatro|karagoz"),
    ("sahne.muzikal", r"\bmuzikal"),
    ("sahne.bale", r"\bbale\b|\bballet\b|kugu golu|findikkiran|giselle"),
    ("sahne.opera", r"\bopera\b(?! salonu| binasi| sahnesi)|\boperet"),
    ("sahne.dogaclama", r"dogaclama tiyatro|\bimpro\b|improv"),
    ("sahne.standup", r"stand[ -]?up|standup|open mic|acik mikrofon|komedi gecesi"),
    ("sahne.performans", r"\bperformans(?!i)|performance art"),
    ("sahne.dans", r"modern dans|dans tiyatrosu|dans gosterisi|halk danslari|\bdans toplulugu"),
    ("atolye.hareket", r"(dans|salsa|tango|bachata|swing|oyunculuk|drama|hareket|ritim)[^.]{0,25}(atolye|dersi|workshop|class|kursu)|dance class|salsa night"),
    ("atolye.yazarlik", r"yazarlik|yazi atolyesi|writing (workshop|club|circle)|siir atolyesi|creative writing"),
    ("atolye.sanat", r"seramik|ebru|kaligrafi|origami|resim atolye|heykel atolye|kolaj|linol|baski atolye|taki|ahsap|cam atolye|fotograf (atolye|yuruyus)|painting|pottery|sketch|drawing|photo ?walk|photography"),
    ("atolye.diger", r"atolye|workshop|masterclass|kursu\b"),
    ("sosyal.dil", r"language exchange|dil degisim|konusma kulubu|speaking club|tandem|conversation (club|practice)|(english|turkish|french|german|spanish|italian|russian) (practice|speaking|conversation)|(ispanyolca|ingilizce|fransizca|almanca|italyanca|japonca) (kulubu|klubu|pratik|konusma)"),
    ("sosyal.oyun", r"board ?game|masa oyun|satranc|chess|warhammer|\brpg\b|dungeons|quiz night|pub quiz|\bquiz\b|\bbingo\b|bilgi yarismasi|game night"),
    ("sosyal.gonullu", r"gonullu|volunteer|bagis kampanyasi|sosyal sorumluluk|cleanup"),
    ("doga.spor", r"hiking|trekking|doga yuruyus|kamp\b|yelken|kurek|tenis|eskrim|okculuk|tirmanis|climbing|binicilik|bisiklet|cycling|yoga|run(ning)? club|volleyball|football"),
    ("yasam.gastronomi", r"tadim|gastronomi|kahve atolye|cikolata (atolye|tadim|festival)|mutfak|yemek|coffee tasting|wine tasting|cooking"),
    ("miras.gezi", r"(tarihi|mimari|arkeoloji|semt)[^.]{0,20}(gezi|turu|yuruyus)|sehir turu|walking (history|heritage)|yapi gezisi|sarnic gezisi"),
    ("gorsel.tur", r"sergi turu|rehberli (tur|sergi|gezi)|kuratorlu|kurator(un)? (turu|esliginde)|sanatci (bulusmasi|konusmasi)|artist talk|exhibition tour"),
    ("dusunce.felsefe", r"felsefe|philosoph|stoa|socrates|sokrates cafe|nietzsche|spinoza"),
    ("dusunce.edebiyat", r"kitap (kulubu|bulusma|lansmani|fuari)|okuma (grubu|kulubu)|book club|edebiyat|literature|\bsiir\b|poetry|yazar[^.]{0,20}(soylesi|sohbet|bulusma)|imza gunu|\broman\b"),
    ("dusunce.tarih", r"\btarih(i|ce|ci|cisi)?\b|history|arkeoloji|osmanli|bizans|cumhuriyet|medeniyet"),
    ("dusunce.toplum", r"psikoloji|psychology|sosyoloji|sociology|ekonomi|finans|economics|politika|insan haklari|toplumsal"),
    ("bilim.bilim", r"astronomi|astronomy|gozlem|stargazing|\bbilim\b|science|fizik|physics|biyoloji|matematik"),
    ("bilim.girisim", r"startup|girisim|founder|entrepreneur|networking|investor|pitch|career|kariyer|business (mixer|meetup)"),
    ("bilim.teknoloji", r"yapay zeka|\bai\b|artificial intelligence|machine learning|robot|maker\b|3d (baski|print)|hackathon|teknoloji|tech\b|developer|software|yazilim|muhendis|engineering|data\b|cloud|blockchain|devops|python|innovation|inovasyon"),
    ("sinema.festival", r"film festivali|filmekimi|film festival|kisa film"),
    ("sinema.belgesel", r"belgesel|documentary"),
    ("sinema.film", r"\bfilm(ler|i|leri)?\b|sinema|film gosterimi|cinema|cinecollective|cine[- ]?club|screening|movie"),
    ("muzik.caz", r"\bcaz\b|\bjazz\b"),
    ("muzik.klasik", r"klasik muzik|senfoni|symphon|orchestr|istanbul muzik festivali|filarmoni|philharmon|resital|recital|oda muzigi|chamber music|orkestra|quartet|kuartet|trio\b|piyano|sonat|konserto|mozart|beethoven|bach\b|chopin|vivaldi|tchaikovsky|caykovski|bifo|idso"),
    ("muzik.turk", r"turk sanat muzigi|turk halk muzigi|klasik turk|\bfasil\b|meshk|turku|tasavvuf|sufi"),
    ("muzik.dunya", r"dunya muzi|world music|flamenko|flamenco|fado|tango konseri|balkan|klezmer|gamelan"),
    ("muzik.elektronik", r"elektronik|techno|\bhouse\b|\bdj\b|rave|afterparty|\bclub night"),
    ("sahne.tiyatro", r"tiyatro|tek perde|iki perde|theatre|theater|oyun(u)?\b(?! gecesi)|sahneleme|shakespeare|moliere|cehov"),
    ("gorsel.sergi", r"\bsergi|exhibition|bienal|biennial|galeri|enstalasyon|koleksiyon|exhibit"),
    ("muzik.populer", r"konser|concert|\blive\b|canli muzik|albu|pop\b|rock\b|rap\b|indie|akustik|jam\b"),
    ("dusunce.soylesi", r"soylesi|sohbet|konuk:|konferans|panel|seminer|sempozyum|talk\b|lecture|conference|forum|konusma|bulusma(lari)?\b|tedx"),
    ("sosyal.bulusma", r"mac gosterimi|sampiyonlar ligi|uefa|meet ?up|social|expat|mixer|tanisma|friends|community|topluluk|brunch|drinks|party|parti"),
]

COMPILED = [(c, re.compile(p)) for c, p in RULES]
COMPILED_BY = dict(COMPILED)

# labels the sources themselves use; these are the strongest signal
HINTS = {
    "tiyatro": "sahne.tiyatro", "opera": "sahne.opera", "bale": "sahne.bale", "modern dans": "sahne.dans",
    "dans": "sahne.dans", "muzikal": "sahne.muzikal", "sergi": "gorsel.sergi", "exhibition": "gorsel.sergi",
    "caz": "muzik.caz", "konser": "muzik.populer", "stand-up": "sahne.standup", "parti": "sosyal.bulusma", "film": "sinema.film", "sinema": "sinema.film",
}

CHILD = re.compile(r"\bcocuk|\bkids?\b|ailece|\(\s*\d{1,2}\s*-\s*\d{1,2}\s*(yas|ay)\)|bebek|\bminik|ilkokul|atta festival")


def classify(title: str, hint: str = "", description: str = "", source: str = "") -> str:
    t, h, d = fold(title), fold(hint), fold(description)[:500]
    scores: dict[str, float] = {}
    for order, (cat, rx) in enumerate(COMPILED):
        score = 0.0
        if rx.search(t):
            score += 3
        if rx.search(h):
            score += 2.5
        # one stray word in a long description is too weak for these
        if rx.search(d) and (score or cat not in ("doga.spor", "yasam.gastronomi", "dusunce.tarih")):
            score += 0.8
        if score:
            scores[cat] = score - order * 0.001
    for word, cat in HINTS.items():
        if h == word or h.startswith(word + " "):
            scores[cat] = scores.get(cat, 0) + 2
    # venues that only programme one thing
    default = {"sehirtiyatrolari": "sahne.tiyatro", "bugece": "muzik.elektronik",
               "borusan": "muzik.klasik"}.get(source)
    if default:
        scores[default] = scores.get(default, 0) + 3
    # a generic label loses to a specific one found in the same title
    specific = [k for k in scores if k.startswith("muzik.") and k != "muzik.populer" and COMPILED_BY[k].search(t)]
    if specific:
        scores.pop("muzik.populer", None)
    if "atolye.diger" in scores:
        for k in ("bilim.teknoloji", "bilim.girisim"):
            if k in scores and COMPILED_BY[k].search(t):
                scores.pop("atolye.diger", None)
                break
    # "Modern Dans Atölyesi" is something you take part in, not a show
    if re.search(r"atolye|workshop|ders", t) and COMPILED_BY["atolye.hareket"].search(t):
        return "atolye.hareket"
    if "sosyal.oyun" in scores and COMPILED_BY["sosyal.oyun"].search(t):
        return "sosyal.oyun"
    if re.search(r"mac gosterimi|sampiyonlar ligi|uefa", t):
        return "sosyal.bulusma"
    if not scores:
        return {"meetup": "sosyal.bulusma", "arter": "dusunce.soylesi", "ssm": "gorsel.sergi",
                "eventbrite": "diger"}.get(source, "diger")
    return max(scores, key=scores.get)


def is_child(title: str, hint: str = "") -> bool:
    return bool(CHILD.search(f"{fold(title)} {fold(hint)}"))
