# Culture Radar

İstanbul kültür, sanat, düşünce ve topluluk etkinliklerini toplayıp açıklanabilir puanla sıralayan kişisel sistem. Kurulum ve kullanım: [KURULUM.md](KURULUM.md). Kararlar, güvenlik, maliyet, eksikler: [MIMARI.md](MIMARI.md).

## Akış

`scan.yml` (05:40 tam, 13:10 ve 19:10 öncelikli): testler → `python -m radar run` → `data/` commit → `deploy.yml` (Pages).
`bot.yml` (~10 dk): Telegram komutları, butonlar, anlık bildirimler. `reports.yml`: Pzt 09:00, Cum 17:00, ayın 1'i.
Kişisel durum yalnız **private** `culture-radar-state` reposunda (`state.json`, `sent_log.json`, `notifications.json`).

## Kod haritası

- `radar/sources/` — kaynak modülleri (`FETCHERS` sözlüğü); `parse_*` saf fonksiyonlar. Envanter: `kaynaklar.yaml`
- `radar/pipeline.py` — çek → birleştir → puanla → değişiklik takibi → `data/events.json`
- `radar/classify.py`, `dedup.py`, `scoring.py`, `venues.py` (+ `data/mekanlar.json`)
- `site/js/scoring.js` — kişisel puan, keşif oranı, özel listeler, aylık plan. **Site ve bot aynı dosyayı kullanır.**
- `bot/` — `poll.mjs`, `commands.mjs`, `notify.mjs`, `report.mjs`, `lib.mjs` (state repo + Telegram)
- `data/communities.json`, `data/guides/*.json` — elle ve routine ile büyür

## Komutlar

```
python -m pytest tests -q
node --test tests/js/*.test.js
python -m radar run [--only akm,salt] [--priority]   # tara
python -m radar rebuild                              # kural değişikliğinden sonra
python -m radar health [kaynak]                      # canlı kaynak kontrolü
python -m radar site                                 # _site/ üret
```

Yerelde bot denemesi: `STATE_DIR=.state-local` ile (GitHub'a yazmaz).

## Kurallar

- Public repo ve Actions loglarına kişisel veri, mesaj metni, chat id yazılmaz.
- Bilinmeyen alan boş bırakılır; tahmin edilip doldurulmaz (fiyat, ilçe, saat).
- CAPTCHA / giriş / bot koruması aşılmaz; engelleyen kaynak `kaynaklar.yaml`'da gerekçesiyle durur.
- Yeni bağımlılık eklemeden önce sor.
- Yeni kaynak: modül + `FETCHERS` + `kaynaklar.yaml` + fixture testi + `radar health`.
- `data/` bot tarafından commit'lenir; çalışmaya başlamadan `git pull`.
