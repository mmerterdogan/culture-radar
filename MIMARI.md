# Mimari, kararlar ve durum (2026-12-12)

## Mimari

```
culture-radar (public)                               culture-radar-state (private)
  scan.yml → python -m radar run → data/ commit        state.json  (favori, katılım, ayarlar)
  deploy.yml → GitHub Pages (site + data)              sent_log.json (tekrar önleme)
  bot.yml (~10 dk) → Telegram getUpdates/send  ──────► notifications.json (geçmiş)
  reports.yml → Pzt / Cum / ayın 1'i         fine-grained PAT, yalnız bu repo
```

| Karar | Neden | Bedeli |
|---|---|---|
| Yalnız GitHub (Actions + Pages + private repo) | Yeni hesap ve ücret yok | Bot cevabı 10–15 dk; cron gecikebilir |
| Kişisel durum ayrı private repo | Public repoda kişisel veri olmasın | Bir PAT kurulumu |
| Puan ve sınıflandırma kuralla | Açıklanabilir, ücretsiz | Yanlış sınıflar elle kural ister |
| Sunucusuz, derlemesiz vanilla JS | Bakım az | Büyük veride istemci tarafı filtre |
| Rehberler önbellekli JSON | API ücreti yok | Her etkinliğe özel rehber yok |
| 7/24 bekleyen Actions işi yok | Kullanım koşullarına aykırı | Anlık yanıt yok |

## Puanlama

Python (`radar/scoring.py`) kişiden bağımsız alt puanları (0–1) ve her biri için gerekçe cümlesi üretir. `site/js/scoring.js` bunları kullanıcının ağırlıklarıyla 100'e çevirir: kültür 25, yeni deneyim 20, sosyal 15, kalite 15, özgünlük 10, fiyat 10, erişim 5. "Yeni deneyim" katılım işaretlerine göre düşer. Keşif dağılımı 50 ilgi / 30 denenmemiş / 20 sürpriz (ayarlanabilir). Veri güvenilirliği puandan ayrı gösterilir (kaynak katmanı, alan doluluğu, çoklu kaynak, çelişki, bayatlık).

Puanlar ölçülmüş bir kalite değil, açık kurallardır; "kaliteli" demek burada çoğunlukla "kurumsal resmî program" demektir.

## Kaynaklar

`kaynaklar.yaml`: 51 kayıt, 21'i otomatik. Kalanlar gerekçesiyle listeli: bot koruması ya da 403 veren bilet/kurum siteleri (aşılmadı), giriş isteyen platformlar, bakımda ya da zaman aşımına düşen siteler. Instagram, Facebook ve LinkedIn hesapsız ve koşullara uygun okunamadığı için kapsam dışı.

İlk tarama: 545 ham öğe → 515 güncel etkinlik, 30 birleştirme.

| Alan | Dolu |
|---|---|
| İlçe ya da çevrimiçi | 446 / 515 |
| Açıklama | 400 |
| Bilet bağlantısı | 318 |
| Fiyat ya da ücretsiz bilgisi | 187 |
| Dil | 128 |

## Benzer ürünler

Genel bilgiye ve erişim denemelerine dayanır; ayrıntılı pazar araştırması yapılmadı.

| Ürün | Güçlü yanı | Bu ihtiyaç için eksik |
|---|---|---|
| Biletix / Passo / Bubilet | Satış ve geniş katalog | Tek satıcı, popülerlik sırası |
| Bugece | Gece hayatı, açık akış | Tek tür |
| Meetup / Eventbrite | Topluluk | Kurumsal programı kapsamıyor |
| Kurum siteleri, kultur.istanbul | Güvenilir | Her biri ayrı, kişiselleştirme yok |

Fark: çok kaynak + tekrar birleştirme + gerekçeli puan + denenmemiş alana kota + katılım takibi.

## Güvenlik değerlendirmesi

- Sırlar yalnız GitHub secrets; kodda ve repoda yok. `.env` gitignore'da.
- State PAT'i tek repoya, yalnız contents yetkili. Siteye girilirse `localStorage`'da durur → XSS'e karşı tüm dış metin escape edilir, URL'ler yalnız http(s), CSP `script-src 'self' unpkg` (Leaflet SRI ile).
- Bot yalnız `TELEGRAM_CHAT_ID`'ye cevap verir. Loglara mesaj metni, başlık, kimlik yazılmaz; hata mesajlarına token'lı URL girmez.
- Kaynak metinleri veridir: hiçbir aşamada LLM'e talimat olarak verilmez. Routine'ler web okuduğu için yalnız JSON ekler; çıktıları testlerden geçer.
- Bilet alma, ödeme, üyelik yok.
- Kalan risk: unpkg/Google Fonts üçüncü taraf; etkinlik görselleri kaynak sunucudan yüklenir (IP'n o siteye görünür); tarayıcındaki PAT, cihazına erişen birine açıktır; iki iş aynı anda yazarsa birleştirme kuralı "en yeni kazanır".

## Maliyet

| Senaryo | İçerik | Aylık |
|---|---|---|
| 1. Şu an | Actions + Pages + private repo, rehberler abonelikteki routine ile | $0 |
| 2. Dengeli | + Haiku API: belirsiz sınıflandırma, anında rehber (günlük token bütçesiyle) | ~1–3 $ (tahmin) |
| 3. Kapsamlı | + Cloudflare Worker (anında bot, ücretsiz kota) + Sonnet küratör notu | ~10–20 $ (tahmin) |

Ücretli hiçbir servis onaysız açılmaz.

## Ölçülecek göstergeler

Kaynak başarı oranı, taranan / birleştirilen / çelişkili sayısı (`data/run_log.json`), ilçe ve fiyat doluluğu, haftalık yeni etkinlik, gönderilen bildirim, favori ve "ilgilenmiyorum" oranı, aylık katılım ve ilk kez denenen alan (state repo; herkese açık değil).

## Test raporu (2026-12-12)

- `pytest` 19/19, `node --test` 16/16.
- Actions'ta elle tetiklenen tarama → veri commit'i → Pages yayını zinciri uçtan uca çalıştı. İlk denemede yayın adımı `workflow_call` ile iki kez düştü; yayın ayrı koşu olarak başlatılınca düzeldi.
- Topluluk keşfi routine'i elle çalıştırıldı ve repoya push edebildi. Rehber routine'i henüz hiç çalışmadı.
- 21 kaynaktan yerel canlı veri.
- 14 etkinlik resmî sayfasıyla karşılaştırıldı: iki hata bulundu ve düzeltildi (Eventbrite liste tarihi bir gün erken; SALT sergi turu aralık sanılmıştı). Rastgele örnek; hepsi doğru demek değildir.
- Site Chrome'da denendi: ana sayfa, keşif, takvim, harita, detay, rehber, topluluklar, plan, ayarlar; 390 px genişlikte yatay taşma yok.
- GitHub Actions'tan canlı kontrol: 19/21 kaynak veri döndürdü. Müze Gazhane (bağlantı kurulamıyor) ve Eventbrite (HTTP 405) Actions adreslerine kapalı; aşılmadı. Bu ikisi yalnız yerel `python -m radar run` ile güncellenir, 7 günden eski kayıtları düşer. Gazhane etkinliklerinin bir kısmı kultur.istanbul üzerinden gelmeye devam eder.
- Telegram botu canlı: komut cevabı, haftalık rapor (elle tetiklendi) ve durum reposuna yazma çalıştı.
- **Henüz doğrulanmadı:** zamanlanmış koşuların kendiliğinden çalışması, buton basışları, cihazlar arası eşitleme, rehber routine'i.

## Bilinen eksikler

- Fiyat çoğu etkinlikte yok; bütçe filtresi bu yüzden zayıf.
- Kayıt son tarihi ve "satış açılacak" bilgisi toplanmıyor; o iki bildirim yok.
- Web Push yok; web bildirimi site içi merkezdir.
- Elektronik müzik listenin dörtte biri (bugece açık akış veriyor); puanı düşük olduğu için öne çıkmıyor.
- Sınıflandırma kural tabanlı; "Diğer" ve genel "Atölye" altında yanlışlar kalabilir.
- Aynı etkinliğin çok farklı başlıklı iki ilanı birleşmeyebilir.
- Opera-Bale akışında İstanbul temsili az görünüyor; AKM programı boşluğu kısmen kapatıyor.
- Rehberlerin çoğu tür geneli; tarihsel ayrıntılar yapay zekâ bilgisine dayanır, kaynak bağlantıları erişim için kontrol edildi, cümle cümle doğrulama yapılmadı.
- Topluluk ücret ve sıklık bilgisi çoğunda boş.
- Çevrimiçi etkinliklerde kalite süzgeci zayıf.

## Yol haritası

1. Bot ve eşitleme canlı doğrulaması, ilk pazartesi raporu.
2. İki hafta kullanım: ağırlık ve sınıflandırma ayarı, "ilgilenmiyorum" verisinden kural.
3. Fiyat ayrıştırmayı kurum sayfalarından genişletme.
4. Kapalı kaynaklar için resmî RSS/bülten yolu arama.
5. İstenirse Web Push ve anında bot cevabı (Cloudflare Worker).
