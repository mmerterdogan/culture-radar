# Culture Radar — kurulum, kullanım, bakım

- Site: https://mmerterdogan.github.io/culture-radar/
- Kod: `mmerterdogan/culture-radar` (public) · Kişisel durum: `mmerterdogan/culture-radar-state` (private)

## Kurulum (bir kez, yaklaşık 10 dakika)

Tarama ve site hiçbir ayar istemez. Telegram ve eşitleme için üç adım:

Kolay yol: BotFather'dan token aldıktan sonra `python bot/kur.py` çalıştır; üç adımı sorarak yapar. Elle yapmak istersen:

### 1. Telegram botu
1. Telegram'da `@BotFather` → `/newbot` → ad ve kullanıcı adı ver.
2. Verdiği token'ı GitHub'a secret olarak ekle. Terminalde (token'ı komut satırına yazmadan, sorulunca yapıştır):
   ```
   gh secret set TELEGRAM_TOKEN -R mmerterdogan/culture-radar
   ```

### 2. Sahip kimliği (chat id)
1. Yeni botuna `/start` yaz.
2. Actions → **Telegram bot** → *Run workflow* (ya da ~10 dk bekle). Bot sana chat id'ni gönderir.
3. ```
   gh secret set TELEGRAM_CHAT_ID -R mmerterdogan/culture-radar
   ```
   Bundan sonra bot yalnız sana cevap verir.

### 3. Durum reposu erişimi (favori, hatırlatma, bildirim geçmişi)
1. GitHub → Settings → Developer settings → Fine-grained tokens → *Generate*.
   - Repository access: **Only select repositories** → `culture-radar-state`
   - Permissions → Repository → **Contents: Read and write** (başka hiçbir yetki verme)
   - Süre: 1 yıl (bitiş tarihini takvimine yaz)
2. ```
   gh secret set STATE_PAT -R mmerterdogan/culture-radar
   ```
3. İsteğe bağlı, cihaz eşitleme: site → Ayarlar → *Telegram ve cihazlar arası eşitleme* → repo `mmerterdogan/culture-radar-state` ve token.

`STATE_PAT` yoksa bot komutlara cevap verir ama favori/hatırlatma tutamaz ve anlık bildirim göndermez.

## Kullanım

### Telegram
`/bugun /yarin /hafta /haftasonu /ucretsiz /tiyatro /sinema /bale /opera /konser /sergi /topluluk /kesfet /favoriler /plan /ayarlar /yardim`

- **Favori / Hatırlat / İlgilenmiyorum** düğmeleri ve komutlar en erken ~10 dakikada işlenir (GitHub yoğunsa daha geç). İşlenince düğmede ✓ görünür.
- **Detay / Bilet al / Rehber / Benzerleri** bağlantıdır, hemen açılır.
- Hatırlatma: etkinlikten bir gün önce ve aynı gün.
- `/ayarlar 80` anlık bildirim eşiğini 80 yapar.
- Zamanlar: Pazartesi 09:00 haftalık, Cuma 17:00 hafta sonu, ayın 1'i 10:00 aylık plan. Sessiz saat 23:00–08:00 (değiştirilebilir).

### Site
Ana sayfa, Keşfet (liste, kart, takvim, harita), etkinlik sayfası (neden öneriliyor, alt puanlar, kaynaklar, rehber), Topluluklar, Planım, Bildirimler, Ayarlar (ilgi alanları, ağırlıklar, keşif oranı, bütçe, sessiz saat, yedek).

İlk açılışta ilgi alanları bir **tahmin** olarak dolu gelir (düşünce, bilim, tiyatro, görsel sanatlar, tarih). Ayarlar'dan kendine göre değiştir.

Kişisel gelişim yalnız senin **Katıldım** işaretlerinden hesaplanır.

## Bakım

| Ne | Nasıl |
|---|---|
| Elle tarama | Actions → Tarama → Run workflow |
| Elle rapor | Actions → Raporlar → tür seç |
| Kaynak sağlığı | Site → Ayarlar → Sistem durumu; CI'dan: Actions → Testler → `health` işaretli |
| Rehber / topluluk ekleme | `data/guides/<ad>.json`, `data/communities.json` (haftalık routine de ekler) |
| Token yenileme | Yeni fine-grained token → `gh secret set STATE_PAT` |

## Sorun giderme

- **Bot cevap vermiyor:** Actions → Telegram bot son koşusu. "TELEGRAM_TOKEN tanımlı değil" yazıyorsa adım 1. Koşu yeşil ama "0 işlendi" ise chat id yanlış.
- **"state repo okunamadı: HTTP 401/403":** token süresi dolmuş ya da yetkisi eksik.
- **Bir kaynak sürekli boş:** site yapısı değişmiş ya da Actions IP'si engellenmiş olabilir. Yerelde `python -m radar health <id>`; yerelde çalışıp CI'da çalışmıyorsa `kaynaklar.yaml`'a not düş.
- **Rapor gelmedi:** Actions → Raporlar. GitHub zamanlanmış işleri geciktirebilir; 1 saatten geç kalan rapor "gecikmeli" notuyla gider. Aynı hafta ikinci kez gitmez.
- **Zamanlanmış işler durdu:** GitHub, 60 gün hareketsiz repoda cron'u kapatır; Actions sekmesinden yeniden aç.
