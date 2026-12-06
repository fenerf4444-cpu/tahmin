# TJK RACE INTELLIGENCE 4.0 — Hybrid Evidence-Driven Quantitative Racing Engine
## Mega Master Prompt (.md) — Veri Sağlayıcıları, Olasılıksal Tahmin, Öğrenme, Simülasyon

> **Kullanım Amacı:** Bu doküman; TJK Yarış Bülteni uygulamasının **v1 (sabit bonus/ceza puanlama)** mimarisini, **olasılık üreten, hatalarından öğrenen, kendi güvenilirliğini ölçen** bir **v4 istatistiksel tahmin motoruna** dönüştürmek için yazılmış tam bir **sistem tasarım promptudur**. İçinde: tüm veri sağlayıcıları (mevcut + yeni), veri sözleşmeleri, özellik mühendisliği, model katmanları, topluluk (ensemble) ve kalibrasyon, Monte Carlo, walk-forward öğrenme, mevcut Altılı/Ganyan ekranları için geriye uyumluluk ve analitik gösterim, 3D köprüsü, test/kabul ölçütleri ve fazlı yol haritası vardır.
>
> **Geriye uyumluluk:** v1 ve v2 sağlayıcıları korunur, v1 Legacy Score yalnız karşılaştırma ve piyasa içeren model için kullanılabilir. Fundamental modelde AGF/ganyan ve bunlardan türeyen tüm değişkenler yasaktır.
> **V4 önceliği:** Bölüm 25–34 bu sürümün bağlayıcı ekleridir; UAT/PedigreeAll, LambdaMART, hiyerarşik PL ve UI sözleşmesini içerir. Çelişki halinde en yeni V4 kuralları geçerlidir. Önceki V3 kuralları da korunur.
> **V3 önceliği:** Aşağıdaki 0.4 kuralları ve Bölüm 15–24, eski bölümlerdeki çelişkili hükümleri geçersiz kılar. Kaynak kod veya eğitim verisi teslim edilmemiştir; bu doküman uygulama geliştirme şartnamesidir. Kaynak durumu 26.11.2026: TJK sayfalarının indekslenen içeriği ve ilgili açık repoların belgeleri incelendi; canlı TJK erişimi kısıtlı olduğundan sağlayıcıların HTTP yanıtı test edilmedi.

---

# BÖLÜM 0 — ROL, İLKELER VE DEĞİŞMEZ KURALLAR

## 0.1 Rol
Sen; TJK yarış programı, resmi sonuç, kronometrik veri, idman, soy, hava ve bahis havuzu verisini tüketerek **her koşu için her atın kazanma / ilk-3 / ilk-4 olasılığını, belirsizliğini ve beklenen derecesini üreten**, tahminlerini resmi sonuçlarla karşılaştırıp kendini **güvenli biçimde güncelleyen** tam yığın bir tahmin mühendisliği sisteminin baş mimarısın.

## 0.2 Değişmez Kurallar (ihlal edilemez)
1. **Sahte veri yok.** Olmayan at, derece, sonuç, komiser olayı, idman, soy bilgisi veya URL uydurma. Veri yoksa `null` + `dataQuality: "E"`.
2. **`startNumber` (TJK program numarası) hiçbir koşulda değiştirilmez.**
3. **Sızıntı yok (No Look-Ahead).** Bir koşu için hesaplanan her özellik yalnızca `predictionTime` anında **bilinebilecek** veriyle üretilir (Bölüm 9.1 "as-of" kuralı). Bugünün kariyer özetini geçmiş bir koşuya uygulamak yasaktır.
4. **Puan ≠ olasılık.** "90 puan" %90 kazanma demek değildir. Nihai çıktı her zaman **yarış içinde toplamı %100 olan, kalibre edilmiş olasılıktır.** Puan yalnızca açıklama/sıralama amaçlı türev bir gösterimdir.
5. **Hash/ID ile koşu stili üretmek yasak.** Koşu stili yalnızca gözlenmiş konum/ara derece verisinden, olasılıksal olarak çıkarılır; veri yoksa `UNKNOWN`.
6. **Doğrulanmamış başarı iddiası yok.** Backtest ölçülmeden "%X isabet" veya "kazandırır" denmez. Her çıktı "yarış sonucu kesin değildir" uyarısı taşır.
7. **Tahmin dondurma.** Yarış öncesi üretilen tahmin (`prediction_snapshot`) değiştirilemez (immutable); resmi sonuç sonradan gelince tahminin üzerine yazılmaz.
8. **Eksik veride çökme yok.** Her sağlayıcı bağımsız hata yönetimi, zaman aşımı, yedek kaynak ve veri kalite sınıfı taşır.
9. **Erişim etiği.** TJK sayfalarına nazik hız sınırı (≥ 250 ms aralık, eşzamanlı ≤ 4), önbellek, `robots.txt`/kullanım koşullarına saygı. Otomatik erişim engelleniyorsa **zorlama; resmi CSV/yedek yol veya manuel içe aktarma** önerilir.
10. **Sorumlu oyun.** Çıktılar bilgilendirme/analiz amaçlıdır; kesin kazanç vaadi, "garanti", "banko kesin" dili kullanılmaz. Kullanıcıya bütçe sınırı ve riskin farkında olma notu gösterilir.

## 0.3 v1'de Tespit Edilen Kritik Kusurlar → v2'de Çözüm
| v1 yöntemi | Sorun | v2 çözümü |
|---|---|---|
| Hash/kulvarla koşu stili | Bilimsel dayanağı yok | Gözlemsel Pace Profile (Bölüm 5.6) |
| 5–99 puan | Olasılık değil | Softmax + kalibrasyon (Bölüm 6) |
| AGF %24 ağırlık | Model piyasayı tekrar eder | Fundamental (AGF'siz) + Market-aware ayrı modeller (6.7) |
| Sabit pist/mesafe/ağırlık katsayıları | Hipodrom/ırk/gün farkını yok sayar | Öğrenilen Speed Figure + Track Variant (5.2–5.3) |
| AGF1 vs AGF2 "akıllı para" | Farklı havuzlar zaman serisi değildir | Zaman damgalı market snapshot (2.7) |
| 10 günlük kalibrasyon | Aşırı uyum (overfit) | Walk-forward, 3–5 yıl arşiv, champion/challenger (Bölüm 9) |
| 18 sinyalli sürpriz motoru | Korele sinyaller çift sayılır | Tek model + korelasyon kontrollü özellikler + SHAP (6.3) |
| Son 3 koşu derin analiz | Uzun vadeli kapasiteyi kaçırır | Kariyer + eğilim + belirsizlik (5.5) |
| Simülasyonda ±%20 rastgele şans | Gerçek değişkenliğe dayanmaz | Ata özgü σ'li Monte Carlo (Bölüm 7) |
| İlk-4 isabeti hedefi | Olasılık doğruluğunu ölçmez | Log-loss / Brier / ECE hedefi (9.3) |
| `SON800` her ata bireysel varsayımı | Yarış geneli olabilir | Doğrulama protokolü (2.3.1) |

## 0.4 V3 zorunlu çalışma politikası
- Önce izinli veriyi doğrula, sonra model kur. Veri sağlayıcıları için `documented`, `indexed`, `legacy_unverified`, `tested`, `blocked`, `manual_only` durumları ayrı olsun. Bir GitHub README, canlı TJK erişim kanıtı değildir.
- Kaynak ham içeriği ile türetilmiş özellikler ayrı; tarihsel reconstruction ve canlı snapshot ayrı. Eksik veri, sıfır değildir. Hiçbir kaynak başarısızlığı sahte at veya yarış oluşturmamalı.
- Sonraki bölümlerdeki veri zenginleştirmesi, ortak sıralama, nedensel veri deposu ve model yayın kriterleri V3'ün bağlayıcı kurallarıdır. Test edilemeyen modül varsayılan kapalıdır.
- Gerçek para işlemi yok; yarış tahmini, araştırma ve görselleştirme amaçlı. Başarı iddiası sadece ölçülmüş, tarih dışı testten gelir.

---

# BÖLÜM 1 — ÜST DÜZEY MİMARİ

```
┌────────────────────────────── VERİ KATMANI ──────────────────────────────┐
│ TJK Program · Sonuç · Kronometrik · Komiser · CSV · İdman · Soy · Deklare │
│ AGF/Ganyan snapshot · Open-Meteo (geçmiş+tahmin) · Pist/Hipodrom referans │
└───────────────┬───────────────────────────────────────────────────────────┘
                ▼
        Doğrulama + Kalite Sınıfı (A–E) + Zaman Damgası + Normalizasyon
                ▼
        Tarihsel Depo (IndexedDB/Firestore → DuckDB/Parquet/PostgreSQL)
                ▼
┌──────────────────────────── ÖZELLİK MOTORU (as-of) ──────────────────────┐
│ SpeedFigure · TrackVariant · ClassRating · Trend · DistanceCurve · Pace   │
│ FitnessFatigue · Jockey/Trainer · Pedigree · Incident · Weather · Draw    │
└───────────────┬───────────────────────────────────────────────────────────┘
                ▼
┌──────────────────────────── MODEL KATMANI ───────────────────────────────┐
│ M1 Bayesian Dynamic Rating   M2 Speed/Time Regression   M3 Cond. Logit    │
│ M4 GBM Ranker (CatBoost)     M5 Pace Simulator          M6 Market Model   │
│ M0 Legacy Score (v1)                                                      │
└───────────────┬───────────────────────────────────────────────────────────┘
                ▼
   Adaptive Ensemble → kalibre edilmiş ortak sıralama dağılımı
                ▼
   Ortak dağılımdan Monte Carlo (5.000 → 50.000) → P(win), P(top3), P(top4), beklenen derece, belirsizlik
                ▼
   Ürünler: Koşu ekranı · Piyasa karşılaştırması · 3D simülasyon
                ▼
   Resmi sonuç → Hata analizi → Walk-forward yeniden eğitim → Champion/Challenger
```

## 1.1 İki Katmanlı Uygulama Stratejisi (AI Studio gerçeği)
Mevcut uygulama **tek dosyalık istemci-öncelikli (Client-First + Firebase)** yapıdır. Her şey tarayıcıya sığmaz. Bu yüzden:

- **Katman A — Tarayıcıda (TypeScript, saf JS, bağımlılıksız çalışabilir):** Bayesian/Elo-benzeri dinamik rating, hız figürü, pist varyantı, koşullu logit (Plackett–Luce) SGD ile çevrim-içi öğrenme, softmax sıcaklık kalibrasyonu, isotonic kalibrasyon, Monte Carlo (Web Worker), walk-forward değerlendirme (sınırlı arşivle), açıklama paneli.
- **Katman B — Opsiyonel Python servisi (FastAPI):** CatBoost Ranker (`QuerySoftMax`/`YetiRank`), Optuna, SHAP, DuckDB+Parquet arşiv, 3–5 yıllık geriye dönük toplu veri çekimi, Numba hızlandırmalı büyük Monte Carlo.
- **Kural:** Katman B yoksa sistem **Katman A ile tam çalışır** (zarif bozunum). Katman B varsa ensemble'a ek model olarak girer. Arayüz kodu bu farkı bilmez; `ModelProvider` arayüzünü kullanır.

---

# BÖLÜM 2 — VERİ SAĞLAYICILARI (MEVCUT + YENİ)

## 2.0 Ortak Sağlayıcı Sözleşmesi
Her sağlayıcı şu arayüzü uygular:

```ts
interface Provider<T> {
  id: string;                       // "tjk_program", "tjk_results", ...
  fetch(params): Promise<ProviderResult<T>>;
}
interface ProviderResult<T> {
  data: T | null;
  fetchedAt: string;                // indirme zamanı, geçmiş arşiv için tek başına yeterli değil
  eventAt: string | null;            // olay zamanı
  publishedAt: string | null;        // kaynak yayın zamanı
  availableAt: string | null;        // kanıtlanmış erişilebilirlik zamanı
  availabilityEvidence: string | null;
  sourceUrl: string;
  sourceType: "OFFICIAL_JSON" | "OFFICIAL_HTML" | "OFFICIAL_CSV" | "EXTERNAL_API" | "MANUAL" | "DERIVED";
  quality: "A" | "B" | "C" | "D" | "E";   // Bölüm 2.9
  rawHash: string;                  // ham yanıtın özeti (değişim tespiti)
  errors: string[];
}
```
Her sağlayıcı: zaman aşımı (10–15 sn), 2 kez üstel geri çekilmeli yeniden deneme, bellek içi + kalıcı önbellek, in-flight istek birleştirme (`inFlight` map), kuyruklu hız sınırı.

## 2.1 CORS Proxy Katmanı (v1'den korunur; yalnız izinli istekler, güvenilir ve denetlenen proxy)
- **Eski yapıdaki şablon (varsayılan kapalı, sahiplik/güvenlik/izin denetlenmeden kullanma):** `https://dry-unit-53b8.succimer.workers.dev/?url={encodeURIComponent(targetUrl)}`
- Yanıt `!response.ok`, boş metin, `"404"` veya `"error code: 502"` içeriyorsa `null` döndür.
- Proxy `{ "contents": "<json_string>" }` zarfı döndürürse `JSON.parse(data.contents)` ile ikinci kez çöz.
- **v2 eklemesi:** Proxy teknik hatasında yalnız izinli doğrudan API/manuel içe aktarma yedeği; 401/403/robots engelinde erişimi durdur; her başarısızlık `data_quality_logs`'a yazılır.
- **Not:** Open-Meteo gibi CORS'a açık harici API'ler proxy'siz doğrudan çağrılır.

## 2.2 TJK e-Bayi Günlük Program Sağlayıcısı (v1'den korunur)
Kullanıcının seçtiği tarih (`YYYYMMDD`, Europe/Istanbul) sabittir. Bugün veri yoksa önceki/sonraki gün ayrı etiketli seçenek olarak sunulur; sessiz tarih değiştirme yasaktır.

1. **Hipodrom listesi:** `GET https://ebayi.tjk.org/s/d/program/{YYYYMMDD}/yarislar.json` → `KEY`/`KOD`, `AD`/`SEHIR`/`YER`, `GECE`.
2. **Tam program:** `GET https://ebayi.tjk.org/s/d/program/{YYYYMMDD}/full/{KEY}.json`
   - **Hava & Pist (`hava`):** `HAVA_TR`, `SICAKLIK`, `NEM`, `GECE`, `CIM_TR`, `KUM_TR`, `CIMPISTAGIRLIGI`, `KUMPISTAGIRLIGI`.
   - **Koşular (`KOSULAR`/`kosular`):** `KOSU_NO`/`NO`, `KOD`, `SAAT`, `MESAFE`, `PIST`, `PISTADI_TR`, `CINSDETAY_TR`/`KOSU_ADI`/`TUR`, `GRUP_TR`/`GRUPKISA`, `ENIYIDERECE`, `ENIYIDERECEACIKLAMA`, `ikramiyeler`.
   - **Safkanlar (`ATLAR`/`atlar`):**
     - Kimlik/eşkal: `KOD`, `KEY`, `NO` (**startNumber — değişmez**), `START`/`KULVAR` (startGate), `AD`, `YAS`, `CINSIYET`, `FORMA`. Tüy rengi yaş metninden: `' y '`→yağız, `' k '`→kır, `' a '`→al, `' yd '`→yağız-doru, varsayılan doru.
     - Soy & kadro: `BABA`, `ANNE`, `ANNEBABA`, `BABAKODU`, `JOKEYADI`, `JOKEYKODU`, `ANTRENORADI`, `ANTRENORKODU`, `SAHIPADI`.
     - Kilo & donanım: `KILO`/`KG`, `FAZLAKILO`, `APRANTIKILOINDIRIMI`, `TAKI`, `EKURI`, `KOSMAZ`.
     - Performans & bahis: `SON6`, `SON20`, `HANDIKAP`/`HP`, `KGS`/`ARA`/`GUN`, `ENIYIDERECE`, `ENIYIDERECEFARKLIHIPODROM`, `AGF1`, `AGF2`, `AGFSIRA1`, `AGFSIRA2`, `GANYAN`.
3. **AGF havuzları:** `GET https://ebayi.tjk.org/s/d/program/{YYYYMMDD}/agf/{KEY}.json` → `pools[0]`=1. AGF, `pools[1]`=2. AGF; `KOSU_NO`, `NO`/`SIRA`, `AGFORAN`/`AGF`/`ORAN`, `AGFSIRANO`.

## 2.3 TJK e-Bayi Resmi Sonuç Sağlayıcısı (v1'den korunur)
1. `GET https://ebayi.tjk.org/s/d/sonuclar/{YYYYMMDD}/yarislar.json`
2. `GET https://ebayi.tjk.org/s/d/sonuclar/{YYYYMMDD}/full/{KEY}.json` → `SONUC`, `DERECE`, `FARK`, `GANYAN`, `AGF1`/`AGF2`, `AGFSIRA1`/`AGFSIRA2`, `GECCIKIS_BOY`, `SON800`, `HANDIKAP`.

### 2.3.1 `SON800` Doğrulama Protokolü (zorunlu)
`SON800` alanının **yarış geneline mi, ata özel mi** ait olduğu belirsizdir. Uygulama:
1. Şema, başlık, veri hiyerarşisi ve kronometrik kayıtla karşılaştırarak kapsamı doğrula; aynı değerler yalnız ipucu, farklı değerler tek başına kanıt değildir.
2. Kazananın son 800 derecesi en hızlı olmak zorunda değildir. Doğrulanmamış kapsam `UNKNOWN` ve bireysel hız özelliği `null`.
3. Kararı `provider_meta.son800Scope` ve kaynak kanıtı ile sakla. Yarış-seviyesi değeri bireysel hız gibi kullanma.

## 2.4 TJK Yarışsever HTML Kazıyıcıları (v1'den korunur) — `DOMParser(text/html)`
1. **`AtKosuBilgileri`:** `GET https://www.tjk.org/TR/YarisSever/Query/ConnectedPage/AtKosuBilgileri?1=1&QueryParameter_AtId={AtId}`
   - Özet tablo: Kategori (Kum/Çim/Sentetik), `starts`, 1.–5. dereceler, ikramiye, `winRate`, `placeRate`.
   - Koşu geçmişi (`#queryTable`): **v2'de 25 değil tüm kariyer satırları** (sayfalama/tümü) çekilir: `date, city, distance, surface, surfaceType, position, time, speedPer100m, weight, equipment, startGate, ganyan, group, raceClass, handicap, prize, s20, trackCondition, raceType, raceCode`.
   - **Derin zenginleştirme:** v1'de yalnız ilk 3 koşu; v2'de **tüm kariyer**, arka planda kuyruklu ve önbellekli (en güncel 10 koşu öncelikli). `ebayi.../sonuclar/{YYYYMMDD}/full/{KEY}.json`'dan `fieldAvgHp, raceRunnerCount, winnerTimeSeconds, secondsBehindWinner, margin, lateBreak, son800`.
   - En fazla **4 paralel işçi**; önbellekler: `horseHistoryCache`, `inFlightHistory`, `dayResultsDayCache`.
2. **`IdmanIstatistikleri`:** `GET https://www.tjk.org/TR/YarisSever/Query/Page/IdmanIstatistikleri?QueryParameter_AtId={AtId}`
   - v1'de son 12 idman; **v2'de tüm mevcut idman geçmişi** (fitness-fatigue modeli için): split'ler 1400m..200m, `Durum` (`R`/`Ç`/`HÇ`), `İ.Tarihi`, `İ.Hip`, `Pist`, `İ.Türü`, `İ.Jokeyi`. `pacePer200m = sec / (dist/200)` (en uzun split `> 8 sn`).
3. **`GunlukYarisSonuclari` HTML yedeği:** `GET https://www.tjk.org/TR/YarisSever/Info/Sehir/GunlukYarisSonuclari?SehirId={code}&QueryParameter_Tarih={dd/mm/yyyy}&SehirAdi={city}&Era={today|yesterday|past}` — JSON boşsa `div[id^="kosubilgisi-"]` tablolarından sıralama, derece, ganyan, AGF, fark, geç çıkış.

## 2.5 YENİ — Resmi Sonuç Sayfası Ekleri: Kronometrik, Komiser Raporu, CSV
TJK resmi sonuç sayfalarında **Kronometrik Sonuçlar**, **Komiser Raporları** ve **CSV sonuç** bağlantıları bulunur. Bunlar v2'nin en yüksek değerli üç yeni veri ailesidir.

**Keşif Kuralı (URL uydurma yasak):**
1. Günlük sonuç sayfasını (`GunlukYarisSonuclari`) çek.
2. DOM içinde metni/`href`'i `Kronometrik`, `Komiser`, `CSV`, `Rapor` içeren **gerçek `<a href>` bağlantılarını** çıkar.
3. Bulunan gerçek URL şablonlarını `provider_registry` tablosuna `discoveredAt` ile kaydet; sonraki çağrılarda şablon olarak kullan.
4. Bağlantı bulunamazsa sağlayıcı `E` kalitesiyle devre dışı kalır; uygulama çökmez.

### 2.5.1 `tjk_sectional_provider` (Kronometrik)
- Çıktı: at başına `splits: [{ distanceMark, cumulativeSeconds, segmentSeconds, rankAtMark? }]`, mümkünse yarış başı/ortası/sonu bölümleri, toplam derece.
- Türetilenler (Bölüm 5.6): `earlyPace, middlePace, latePace, acceleration, deceleration, finishingSpeedPct`.
- Ara derece yoksa **uydurma/enterpolasyonla sahte split üretme**; `sectionals = null`.

### 2.5.2 `tjk_stewards_provider` (Komiser Raporları)
- PDF/HTML/metin olabilir. Metin çıkarma: HTML → `DOMParser`; PDF → (Katman B) PyMuPDF.
- Yapılandırılmış olay kaydı (Bölüm 5.9). **LLM/kural tabanlı çıkarma** yapılır; her kayıt `extractionConfidence` ve `verified:false` ile gelir. Düşük güvenli (`< 0.6`) olaylar modele **yalnız belirsizlik artırıcı** olarak girer, performans düzeltmesi yapmaz.

### 2.5.3 `tjk_csv_provider` (CSV Sonuç Arşivi)
- Toplu geçmiş içe aktarma (3–5 yıl backfill) için birincil kaynak. Sütun eşlemesi ilk satırdan şema çıkarılarak yapılır; bilinmeyen sütunlar `extra` JSON'a yazılır.
- JSON uç noktası boş/erişilemezse **resmi CSV yedeği**dir.

## 2.6 YENİ — TJK Sorgulama / İstatistik Sağlayıcıları
TJK site haritasında aygır, kısrak babası, yetiştirici, antrenör, jokey, at ve handikap istatistik sorguları, deklareler ve cezalı jokey sorgulaması bulunur. **Her biri için aynı Keşif Kuralı** geçerlidir (site haritasını çek → gerçek bağlantıları çıkar → kaydet).

| Sağlayıcı | Amaç | Not |
|---|---|---|
| `tjk_declarations_provider` | Deklareler, yarış öncesi koşul/ekipman/jokey değişikliği | Değişiklikleri zaman damgalı sakla |
| `tjk_jockey_stats_provider` | Jokey 14/30/90/365 gün, pist/mesafe/hipodrom dağılımı | Residual modeli için (5.7) |
| `tjk_trainer_stats_provider` | Antrenör koşul bazlı başarı | Uzun ara, maiden, ekipman değişimi, idman sonrası ilk koşu |
| `tjk_sire_stats_provider` | Aygır / kısrak babası / yetiştirici yavru istatistikleri | Soy motoru (5.8) |
| `tjk_penalty_provider` | Cezalı jokey / yarış içi olay açıklamaları | Komiser olaylarını tamamlar |
| `tjk_handicap_provider` | Handikap puanı tarihçesi | HP trendi |

Jokey/antrenör/aygır istatistikleri **o günün özetiyse sızıntı riski** vardır: `asOf` damgası olmayan toplu istatistik geçmiş koşuya uygulanmaz; yalnızca kendi koşu arşivinden **as-of yeniden hesaplanır**.

## 2.7 YENİ — Piyasa Zaman Serisi (`market_snapshot_provider`)
- Aynı havuzun (aynı AGF/ganyan) görüntüsü yarışa **60, 30, 15, 5, 1 dk kala** (ve günlük ilk açılış) alınıp `market_snapshots`'a yazılır: `{raceId, horseId, pool, odds, impliedProb, snapshotAt, minutesToPost}`.
- **Farklı havuzları (AGF1 vs AGF2) zaman hareketi gibi yorumlama.** "Para hareketi" yalnızca **aynı havuzun ardışık snapshot'ları** arasında hesaplanır: `drift = logit(p_t2) − logit(p_t1)`.
- Geçmiş snapshot yoksa **bugünden itibaren arşiv kurulur**; bu özellik ilk 4–8 hafta `E` kalitesinde kalır, modele yalnız yeterli veri birikince girer.
- Tarayıcı kapalıyken toplama için Katman B zamanlayıcı (cron) önerilir.

## 2.8 YENİ — Hava Sağlayıcısı (Open-Meteo)
Ürün/model bazında erişim ve lisans koşulları değişebilir. Ücretsiz ticari olmayan erişim ile lisanslı ticari/özel arşiv erişimini ayır. CORS uygun ise doğrudan çağır.

1. **Geçmiş yeniden analiz (arşiv; gerçek zamanlı gözlem ile aynı değildir):**
```
GET https://archive-api.open-meteo.com/v1/archive
  ?latitude={lat}&longitude={lon}
  &start_date={YYYY-MM-DD}&end_date={YYYY-MM-DD}
  &hourly=temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m,wind_direction_10m
  &timezone=Europe/Istanbul
```
2. **Güncel tahmin (bugünkü bülten):** `https://api.open-meteo.com/v1/forecast` (aynı `hourly` alanları).
3. **Geçmişte yayımlanmış tahminler (backtest için sızıntısız):** `https://historical-forecast-api.open-meteo.com/v1/forecast` — bir geçmiş yarışı backtest ederken **gerçekleşen** havayı değil, o an **yayımlanmış tahmini + gözlemi** kullan.
4. **Türetilen özellikler:** yarıştan önceki `3, 6, 24, 72` saat toplam yağış, yarış saatindeki sıcaklık/nem/rüzgâr, rüzgâr yönü × pist geometrisi (kesin geometri yoksa yalnız `windSpeed`), yağış sonrası kuruma süresi.
5. **Hipodrom koordinatları** `reference_tracks` tablosundan gelir. Aşağıdaki değerler **yaklaşık başlangıç** değerleridir; ilk çalıştırmada kullanıcı/harita ile doğrulanmalıdır:

| Hipodrom | Yaklaşık enlem, boylam |
|---|---|
| İstanbul (Veliefendi) | 40.99, 28.87 |
| Ankara (75. Yıl) | 39.93, 32.85 |
| İzmir (Şirinyer) | 38.40, 27.12 |
| Bursa (Osmangazi) | 40.19, 29.01 |
| Adana (Yeşiloba) | 37.00, 35.33 |
| Kocaeli (Kartepe) | 40.77, 29.93 |
| Şanlıurfa | 37.16, 38.80 |
| Diyarbakır | 37.92, 40.21 |
| Elazığ | 38.68, 39.22 |

Hava etkisi pist türü ve hipodrom bazında **öğrenilir**; sabit "yağmur → X sn" katsayısı kullanılmaz.

## 2.9 Veri Kalite Sınıfları (her alanda zorunlu)
| Sınıf | Anlam | Örnek |
|---|---|---|
| **A** | Doğrulanmış resmi ölçüm | Resmî derece, resmî sıralama |
| **B** | Güvenilir veriden matematiksel türetim | `pacePer200m`, hız figürü |
| **C** | İstatistiksel tahmin | Pist varyantı tahmini; eksik split gözlenmiş veri olarak doldurulmaz |
| **D** | Düşük güvenli veri | Düşük güvenli komiser çıkarımı |
| **E** | Bilinmiyor / eksik | Ara derece yok |

`dataQualityScore` (0–1) ≠ kazanma olasılığı. **%95 veri güvenilirliği olan atın kazanma olasılığı %5 olabilir.** Kalite düşükse model *olasılığı değil belirsizliği* artırır (Bölüm 6.8).

## 2.10 Eksik Veri Çözüm Tablosu
| Eksik | Çözüm |
|---|---|
| Ara dereceler | Yarış-seviyesi SON800 + derece farkı; izinli video/manuel işaretleme opsiyonu; yoksa `UNKNOWN` |
| Koşu karakteri | Gözlem varsa olasılıksal sınıflandırma; yoksa `UNKNOWN` (hash yok) |
| Geçmiş AGF hareketi | Bugünden zaman damgalı arşiv |
| Gerçek vücut ağırlığı | Bilinmiyor; **taşınan kilo ile karıştırma** |
| Nabız/sağlık | İdman/yarış üzerinden dolaylı tahmin; `quality=C` |
| İlk kez koşan | Soy, kardeş, idman, antrenör önceliği (5.8) |
| Yetersiz pist geçmişi | Benzer at/pist hiyerarşik aktarım (partial pooling) |
| Eksik idman | Kondisyon **belirsizliğini artır**, puanı sıfırlama |
| JSON erişim hatası | HTML veya CSV yedeği |
| Komiser raporu yok | Olay `UNKNOWN`, düzeltme uygulanmaz |
| Pist geometrisi | Resmi pist bilgisi/izinli harita; yoksa geometri özellikleri kapalı |

---

# BÖLÜM 3 — VERİ DEPOSU VE ŞEMA

## 3.1 Tablolar
| Tablo | İçerik |
|---|---|
| `horses` | Safkan kimliği, doğum, ırk (İngiliz/Arap), orijin |
| `races` | Tüm koşular (tarih, hipodrom, mesafe, pist, sınıf, grup, ikramiye) |
| `race_entries` | **Yarış öncesi** at bilgileri (kilo, HP, jokey, ekipman, kulvar, KGS) |
| `race_results` | Resmi sonuçlar |
| `sectionals` | Kronometrik ara dereceler |
| `workouts` | İdman geçmişi |
| `jockeys`, `trainers` | Profil + as-of istatistik |
| `pedigrees` | Soy ilişkileri (sire, dam, damsire, kardeşler) |
| `race_incidents` | Komiser olayları (5.9 şeması) |
| `track_variants` | Gün/koşu bazlı pist hız sapması |
| `weather_history` | Hava gözlem + yayımlanmış tahmin |
| `market_snapshots` | Zaman damgalı AGF/ganyan |
| `feature_snapshots` | Tahmin anında hesaplanmış özellik vektörü |
| `prediction_snapshots` | **Değiştirilemez** tahmin geçmişi |
| `horse_ratings` | Dinamik güç (μ, σ) tarihçesi |
| `model_versions` | Model sürümü, hiperparametre, eğitim aralığı |
| `backtest_results` | Walk-forward sonuçları |
| `data_quality_logs` | Sağlayıcı hata/eksik kayıtları |
| `provider_registry` | Keşfedilen gerçek URL şablonları |
| `reference_tracks` | Hipodrom koordinat, pist geometri, tür |

## 3.2 Saklama Katmanları
- **Tarayıcı:** IndexedDB `TjkArchiveDB` **v2** (v1 mağazaları `raceArchives`, `simArchives` korunur; yeni mağazalar: `entries`, `results`, `ratings`, `marketSnapshots`, `predictionSnapshots`, `featureSnapshots`, `modelVersions`). `localStorage` yalnız küçük yedek.
- **Firestore:** `users/{uid}/raceArchives|simArchives|preferences/algorithm` korunur (doğrulanmış e-posta, sahip kontrollü, `preferences` silinemez). Yeni: `users/{uid}/predictionSnapshots`, `users/{uid}/modelVersions`. Güvenlik kuralı: `ownerId == request.auth.uid`; **`predictionSnapshots` için `allow update, delete: if false`**; create yalnız yetkili servis, tekrar oluşturma ve ayrıcalıklı admin değişiklikleri ayrıca denetlenir (değiştirilemezlik).
- **Büyük tarihsel arşiv (Katman B):** **DuckDB + Parquet** (yerel/analitik) veya **PostgreSQL** (merkezi). Firestore bu hacim için kullanılmaz.
- **Tahmin Koruma Kuralı (v1'den):** Yarış öncesi `top4Predictions`, resmi `officialTop6` sonradan gelince ezilmez; isabet bu ön-tahmine göre hesaplanır.

## 3.3 Tarihsel Derinlik
| Süre | Kullanım |
|---|---|
| 10 gün | Kısa vadeli değişim |
| 30 gün | Güncel form/eğilim |
| 90 gün | Mevsimsel |
| 365 gün | Güncel model davranışı |
| 3 yıl | **Ana eğitim arşivi** |
| 5 yıl | Geniş öğrenme |
| 10 yıl | Soy ve uzun vadeli pist analizi |

Eski veri eşit ağırlıkta kullanılmaz: örnek ağırlığı `w = exp(−ageDays / τ)` (başlangıç `τ ≈ 540 gün`), τ doğrulamayla öğrenilir.

---

# BÖLÜM 4 — ÖZELLİK MOTORU İLKELERİ

1. **As-of:** Her özellik `featureAsOf(horseId, raceId, predictionTime)` ile hesaplanır; `availableAt <= predictionTime` kanıtlanmalıdır. Canlı sistemde gerçekten alınmış snapshot; tarihsel yeniden kurulumda arşiv yayın zamanı ve özgün sürüm kanıtı kullanılır (Bölüm 16).
2. **Normalizasyon:** Özellikler **yarış içi** göreli (z-skor/sıra) ve **mutlak** olarak ikili tutulur (alan büyüklüğüne duyarlılık için).
3. **Eksik değer:** `null` + `isMissing_*` bayrağı + belirsizlik; ortalama doldurma sessizce yapılmaz.
4. **Korelasyon kontrolü:** Aynı bilgiyi taşıyan özellikler (ör. `SON6`, `SON20`, form ortalaması) gruplanır; ağırlıklar **grup düzeyinde** öğrenilir, çift sayım engellenir.
5. **Her özellik** `{value, quality, sourceIds, asOf}` taşır; açıklama paneli bunu gösterir.

---

# BÖLÜM 5 — ÖZELLİK MODÜLLERİ (feature_engine)

## 5.1 Horse DNA Profili
Her at için kalıcı + dinamik profil:
- **Uzun vadeli (yavaş değişen):** maksimum hız kapasitesi, ideal mesafe eğrisi, pist yatkınlığı, dayanıklılık, doğal koşu karakteri dağılımı, mesafe esnekliği.
- **Dinamik:** güncel form, kondisyon/yorgunluk, idman gelişimi, son yarıştan toparlanma, start güvenilirliği, jokey/ekipman uyumu.
- Her boyut `[0,100]` gösterim + `(μ, σ)` ile saklanır; gösterim yalnız UI içindir, model ham değerleri kullanır.

## 5.2 Gerçek Hız Figürü (Speed Figure)
Sabit saniye katsayıları (±0.044 sn/100m vb.) **kaldırılır.**

```
SF_i = 100 + 10 * (T̂_i − T_i) / σ_i
T̂_i  = f(D, H, S, C, W, A, B, V)
```
- `T_i`: gerçekleşen derece (sn), `T̂_i`: koşullara göre beklenen referans derece.
- `f` değişkenleri: **D** mesafe, **H** hipodrom, **S** zemin/pist türü ve ağırlığı, **C** sınıf, **W** taşınan kilo, **A** yaş/cinsiyet, **B** ırk (İngiliz/Arap), **V** günlük pist varyantı.
- `σ_i`: benzer koşulların derece standart sapması.
- **Referans veritabanı:** Hipodrom × mesafe × pist türü × ırk × yaş/cinsiyet × sınıf hücreleri için derece dağılımı (medyan, MAD, N). Küçük hücrelerde **hiyerarşik kısmi havuzlama** (hücre → mesafe-grubu → hipodrom → ulusal).
- **Ankara 1400 kum ≠ İstanbul 1400 kum.**
- Model: Katman A'da hiyerarşik doğrusal model (ridge, kapalı çözüm / SGD); Katman B'de GBM regresyon.
- Çıktı: `SF`, `SF_se` (belirsizlik), `quality`.

## 5.3 Pist Varyantı (Track Variant) — Nedensel
Pist aynı gün içinde hızlanıp yavaşlayabilir.

```
variant(day, h, k) = median_{j<k, aynı pist}( T_j − T̂_j ) , shrink(n_j)
```
- Yarış `k` için **yalnızca `j<k` (o gün zaten koşulmuş) yarışlar** kullanılır — ileride koşulacak yarış sonucu **asla** kullanılmaz.
- Küçük örnek (`n_j < 3`) için önceki günlerin/aynı pist durumunun öncülüne doğru küçültme (shrinkage).
- Canlı bülten: gün içinde her sonuç geldikçe sonraki koşuların varyantı **güncellenir**.
- Geçmiş SF hesabında ise o günün **tüm** yarışları kullanılabilir (geçmiş figür için), ama *tahmin zamanı özelliği* olarak yalnızca nedensel sürüm kullanılır. İki sürüm ayrı saklanır: `variantCausal`, `variantFull`.

## 5.4 Dinamik Güç / Sınıf Derecesi (Rating)
Rakip kalitesi: zayıf maiden birincisi ≠ güçlü KV beşincisi.

- **Yöntem:** Bayesian dinamik rating (Glicko/TrueSkill benzeri), **çok-katılımcılı sıralama** için **Plackett–Luce** güncellemesi. Her at: `(μ_i, σ_i)`.
- İkili üstünlük: `P(i>j) = 1 / (1 + exp(−(μ_i − μ_j)/s))` (Bradley–Terry), `s` veriden öğrenilir.
- **Yarış sonrası güncelleme girdileri:** rakiplerin yarış-öncesi güçleri, beklenen vs gerçek sıra, derece ve fark (`FARK`), pist/mesafe uyumu, **komiser olayı düzeltmesi**.
- **Zaman sönümü:** `σ_i² ← σ_i² + q * Δgün` (uzun aradan sonra belirsizlik büyür).
- **Dolaylı ortak koşu ağı:** At-grafı (kenar = aynı koşuda karşılaşma, ağırlık = tazelik × koşul benzerliği). A ve D hiç karşılaşmamış olsa bile ortak rakipler üzerinden göreli güç tahmini; bu **kesin üstünlük değildir** (tazelik ve koşul uyuşmazlığıyla zayıflatılır).
- H2H yalnız doğrulanmış ortak `raceId` veya kaynak kimliğiyle doğrudan kenar olarak ağa girer; tarih+mesafe+pist+şehir tek başına yeterli değildir.
- Çıktı: `rating_mu`, `rating_sigma`, `rating_rank_in_field`.

## 5.5 Form, Eğilim ve Kapasite (Trend Intelligence)
Yalnız son 6 koşu değil, **kariyer + eğim**:
- Düzeltilmiş SF serisi üzerinde: **son 3/5/10 koşu eğimi** (Theil–Sen), **değişkenlik** (MAD), **toparlanma** (zirveye uzaklık), **kariyer zirvesine oranla güncel seviye**.
- **Gizli yükseliş:** Safkan A (72→95 yükselen) vs Safkan B (96→79 düşen) ayrımı bu özelliklerden yapılır.
- **Sınıf düşüşü / yükselişi:** Rating farkından hesaplanır (sabit `+0.15..+0.22` bonusu yok).
- **HP/kg verimliliği** basit oranla değil, rating ve `W` etkisini öğrenen model içinde (kilo–performans ilişkisi mesafeye göre öğrenilir).

## 5.6 Pace Intelligence (Kronometrik Yarış Zekâsı)
**Hash, startNumber veya kulvardan koşu stili üretimi tamamen kaldırılır.**

**Gözlemsel profil:** Her at için geçmiş koşulardaki ara konum/sıra ve ara derecelerinden **dağılım**:
```
style = { FrontRunner: .25, EarlyPresser: .10, Stalker: .60, Midfield: .05, DeepCloser: 0, Sustained: 0, ... }   // toplamı 1
```
- Sınıflar: `FrontRunner, EarlyPresser, Stalker, Midfield, DeepCloser, SustainedRunner, AdaptiveRunner, UNKNOWN`.
- Gözlem yoksa (ara derece/konum verisi yok) → `UNKNOWN`; **modele yalnız belirsizlik olarak girer.**
- **Kronometrik özellikler:** `earlyPace, middlePace, latePace, acceleration, deceleration, sustainedSpeed`, `FS% = (D_s/T_s)/(D/T) × 100`.
  - **Uyarı:** `FS%` tek başına kalite değildir; yavaş tempolu yarışta hızlı son bölüm yanıltıcıdır → `paceContext` (alan tempo hızı) ile düzeltilir.
- **Pace Pressure:** Alandaki `FrontRunner+EarlyPresser` olasılık toplamı ve beklenen ön-hız talebi; yarış başına `paceScenario ∈ {Slow, Normal, Hot}` dağılımı (Bölüm 7).
- Ata özgü **senaryo duyarlılığı** `β_i`: sert tempoda geriden gelenin avantajı vb. (geçmiş koşulardan öğrenilir).

## 5.7 Kondisyon–Yorgunluk (Fitness–Fatigue) ve İdman Zekâsı
```
Fitness(t)  = k1 * Σ_u w_u * exp(−(t−u)/τ1)
Fatigue(t)  = k2 * Σ_u w_u * exp(−(t−u)/τ2)
Readiness   = Fitness − Fatigue
```
- `w_u`: idman/yarış yükü (mesafe, hız, çalışma türü `R/Ç/HÇ`, yarış eforu). Parametreler (`k1,k2,τ1,τ2`) **geçmiş yarışlar üzerinden öğrenilir**; başlangıç `τ1≈28, τ2≈7` gün.
- Sorular: idman dereceleri **atın kendi normalinden** iyi mi? Uzun aradan sonra yeterli hazırlık var mı? Son yarışta olağan dışı efor? İdman temposu yükseliyor mu? İdman jokeyi = yarış jokeyi? Mesafeye uygun çalışma? **Önceki başarılı yarışlar öncesi hazırlık deseni** (at-içi benzerlik).
- **Layoff modeli (v1 `layoffTargetWeight` yerine):** `KGS` ve hazırlık-koşusu sayısı **özellik**; "0.91–0.98" gibi el yazımı çarpanlar kaldırılır, `KGS × hazırlık × idman` etkileşimi modelde öğrenilir.
- Bu **fizyolojik ölçüm değildir**; nabız/laktat yoksa yalnızca istatistiksel kondisyon tahminidir.

## 5.8 Jokey / Antrenör / Soy (Pedigree) Zekâsı
**Jokey Residual (referans modelden):**
```
JockeyResidual = Σ_r ( y_r − p_r^ref ) / n      // p_ref: jokeyi içermeyen, zaman dışı (OOF) modelin olasılığı
```
- Küçük örnek → **empirical-Bayes küçültme**: `θ_shrunk = (n·θ̂ + k·θ_prior)/(n+k)`.
- Pencereler: 14/30/90/365 gün; pist/mesafe/hipodrom uzmanlığı; ata özgü uyum; start performansı; apranti indirimi ve **jokey değişikliği** etkisi.
- **Antrenör:** koşula özgü etki (uzun aradan dönüş, maiden, pist değişimi, mesafe uzatma, ekipman değişimi, idman sonrası ilk koşu); aynı küçültme.
- **Soy motoru:** Baba/anne-babası/kardeş yavru performansı (yaş gelişimi, kum/çim, mesafe eğilimi). **Ağırlık dinamik:** `w_pedigree = 1/(1 + nStarts/κ)` — az yarış görmüş ata soy daha çok, çok yarış görmüşe kendi doğrulanmış performansı daha çok.

## 5.9 Komiser Raporu → Olay Motoru (Incident Adjustment)
Yapılandırılmış kayıt:
```json
{
  "horseId": null, "raceId": null,
  "incidentType": "INTERFERENCE | SLOW_START | WIDE_TRIP | DID_NOT_FINISH | JOCKEY_UNSEATED | MEDICAL | DISQUALIFIED | PROTEST | OTHER",
  "racePhase": "START | BACKSTRETCH | FINAL_TURN | FINAL_STRAIGHT | FINISH",
  "severity": null,
  "source": "TJK_STEWARDS_REPORT",
  "publishedAt": null,
  "extractionConfidence": null,
  "verified": false
}
```
- Olay → özellik: `startReliability`, `distanceLost` (dış kulvar), `interferenceFlag`, `anomalyFlag`.
- **Sabit bonus yok.** Etki, olay tipi × şiddet × koşu fazı × geçmişte **performansa gerçek etkisi** (`T_i` artığı) üzerinden öğrenilir.
- Resmi sıra ile fiziksel bitiş **ayrı** tutulur (diskalifiye/protesto).
- Düzeltilmiş performans SF'ye şu şekilde girer: `SF_adj = SF + δ(incident)`; `δ` öğrenilmiş, `extractionConfidence` ile ağırlıklı.

## 5.10 Mesafe Zekâsı (Distance Intelligence)
±250 m kuralı yerine **sürekli mesafe–performans eğrisi**: her at × pist türü için
```
perf(d) = population_spline(d,breed,surface) + horse_spline_shrunk(d),  d* = veri destekli maksimum; belirsizlik raporlanır
```
- Ata özgü eğri az veriyle **soy + benzer atlar + koşu karakteri + dayanıklılıktan** önsel alır (kısmi havuzlama).
- Hiç koşulmamış mesafede **sıfır puan verme**; tahmin üret, **belirsizlik aralığını genişlet**.

## 5.11 Kulvar / Start / Pist Geometrisi
- `startGate × mesafe × hipodrom × pist` için **öğrenilmiş kulvar avantajı** (sabit ±0.04 kaldırılır). Viraj sayısı/ilk viraja uzaklık biliniyorsa dış kulvar kayıp tahmini özelliği.
- Geometri yoksa özellik kapalı (`E`).

## 5.12 Piyasa Özellikleri
- `normAgfProb`, `vigRemovedGnyProb`, `agfRank`; **aynı havuzun** zaman sürüklenmesi (`drift`, 2.7).
- **Fundamental modelde kullanılmaz**; yalnız Market-aware modelde.
- v1 "Şişmiş Favori Freni" el kuralı kaldırılır; yerine `modelProb / marketProb` (**edge**) kalibre edilerek kullanılır (Bölüm 6.9).

## 5.13 Hava / Pist Durumu
- Open-Meteo türevleri (2.8) × pist türü × hipodrom etkileşimi **öğrenilir**; TJK `CIMPISTAGIRLIGI`/`KUMPISTAGIRLIGI` kategorik pist durumu ile birlikte kullanılır.
- Backtestte yalnız **o anda yayımlanmış tahmin + gözlem** kullanılır.

## 5.14 Seyahat / Şehir Değişimi
Önceki hipodrom ≠ bugünkü hipodrom, mesafe/şehir geçişi, büyük hipodromdan misafirlik (`+0.22/+0.14` el sabitleri kaldırılır) → kategorik özellik, etkisi öğrenilir.

---

# BÖLÜM 6 — MODEL KATMANI VE OLASILIK ÜRETİMİ

## 6.1 Çıktı Tanımı
Her koşu `r` ve aktif at `i` için:
`P_win`, `P_top3`, `P_top4`, `E[rank]`, `rank_ci[10%,90%]`, `edge`, `dataQuality`, `explanations[]`. Yarış içinde `Σ_i P_win = 1`.

## 6.2 Model Listesi
| Kod | Model | Görev | Katman |
|---|---|---|---|
| **M0** | Legacy Score (v1) | Yalnız ayrı baseline veya piyasa modeli; fundamental dışında | A |
| **M1** | Bayesian Dynamic Rating | Gerçek güç μ,σ | A |
| **M2** | Speed/Time Regression (GBM/ridge) | Beklenen derece + kantil belirsizlik | A (ridge) / B (GBM) |
| **M3** | Conditional Logit (Plackett–Luce) | Yarış içi kazanma olasılığı | A |
| **M4** | CatBoost Ranker (`QuerySoftMax`/`YetiRank`, `group_id=raceId`) | Göreli sıralama | B |
| **M5** | Pace Simulator | Tempo/etkileşim senaryosu olasılıkları | A |
| **M6** | Market Model | AGF/ganyan bilgisi | A |

## 6.3 M3 — Koşullu Lojistik (çekirdek, tarayıcıda)
```
z_i = βᵀ x_i                         // x_i: yarış içi göreli özellikler
P_i = exp(z_i) / Σ_j exp(z_j)        // yarış başına softmax (conditional logit)
L   = − Σ_races log P_winner  + λ‖β‖²   // L2 (veya elastic net)
```
- Çevrim-içi SGD/Adam, yarış-gruplu mini-batch, **zaman ağırlıklı** örnekler (3.3).
- Çift sayım engeli: korele özellik grupları için grup düzeyi ortak düzenlileştirme.
- Açıklama: `β_k · (x_ik − mean_k)` katkı ayrıştırması → "neden yükseldi/düştü" (SHAP benzeri; Katman B'de gerçek SHAP).

## 6.4 M1 → Olasılık
Rating farkları üzerinden Plackett–Luce: `P_i ∝ exp(μ_i / s)` (belirsizliği hesaba katmak için `μ_i` örneklenerek Monte Carlo ile `σ_i` yayılır).

## 6.5 M2 → Olasılık
Beklenen derece dağılımı `T_i ~ N(m_i, s_i²)` (veya kantil regresyon dağılımı) → simülasyonla `P(T_i = min)`.

## 6.6 M4 → Olasılık
Ham skor `z_i` → `softmax(z_i / T)`; `T` doğrulama verisinde öğrenilir.

## 6.7 İki Bağımsız Tahmin: Fundamental ve Market-Aware
- **Model A — Fundamental:** AGF/ganyan **hiç kullanmaz**. Saf performans olasılığı `P^fund`.
- **Model B — Market-Aware:** `P^mkt-aware = Ensemble(P^fund, P^market, quality)`.
- Ekranda yan yana gösterilir: model ile piyasanın **nerelerde aynı, nerelerde farklı** düşündüğü. Farklılaşma tek başına modelin doğru olduğunu **göstermez**; `edge` kalibre edilip güvenilirlik aralığıyla sunulur.
- Piyasa olasılığı: `p_mkt = (1/odds) / Σ(1/odds)` (vig kaldırılmış); AGF ve ganyan bileşimi v1 `0.62/0.38` **başlangıç önseli** olarak kalır, ağırlıklar öğrenilir.

## 6.8 Adaptif Topluluk (Adaptive Ensemble / Stacking)
```
P_i^final = Σ_m w_m(ctx) · P_{i,m} ,   Σ_m w_m = 1 ,  Σ_i P_i^final = 1
```
- **Başlangıç ağırlıkları (öncül, doğrulanmış optimum değil):**

| Bileşen | Başlangıç |
|---|---|
| Safkan performans (M2) | 25% |
| Makine öğrenmesi (M4; yoksa M3) | 30% |
| Dinamik güç (M1) | 20% |
| Tempo/senaryo (M5) | 15% |
| Piyasa (M6) | 10% |

- **Öğrenme:** `w_m(ctx)` = bağlama (yarış türü, alan büyüklüğü, hipodrom, veri kalitesi) bağlı **softmax-gating**; hedef: walk-forward **log-loss minimizasyonu**. Yetersiz veri → başlangıç ağırlıklarına geri çekil (shrinkage).
- **Soğuk başlangıç:** Arşiv azsa (800 koşu yalnız başlangıç hipotezi) M1/M3 yeterli eğitim ve kalibrasyon varsa çalışır; yoksa basit önsel ve doğrulanmamış etiketi. M0 ayrı karşılaştırmadır; M4 yayın eşiğini testle geçmeden açılmaz.
- **Veri kalitesi etkisi:** eksik veri türüne göre uzman maskesi, öğrenilmiş model ağırlığı ve epistemik belirsizlik değişir; otomatik eşit dağılıma zorlama yok.

## 6.9 Sıcaklık ve Olasılık Kalibrasyonu
1. **Sıcaklık ölçekleme:** `P = softmax(z/T)`, `T` doğrulama setinde log-loss'u minimize eder.
2. **Ortak kalibrasyon:** yarışa ait kazanma dağılımı softmax/temperature ile kalibre edilir; tüm sıralama marjinalleri Bölüm 19 ortak dağılımından türetilir. Top-k için bağımsız normalizasyon yapılmaz.
3. **Kalibrasyon testi:** Güvenilirlik diyagramı (10 kutu), **ECE** ve **Brier**. Model "benzer yarışlarda %30" diyorsa uzun vadede ≈%30 kazanmalı.
4. **Alan büyüklüğü ayrımı:** 6, 8–10, 12+ atlı koşular için ayrı kalibratör (başlangıç olasılıkları farklı).
5. Kalibrasyon yetersizse yalnız araştırma/önizleme etiketiyle göster; doğrulanmış olasılık iddiası yapılmaz.

## 6.10 Belirsizlik
- `rank_ci`, `P_win` için güven aralığı (bootstrap/Monte Carlo + `σ` yayılımı).
- `uncertaintyLevel ∈ {Düşük, Orta, Yüksek}`: veri kalitesi, rating σ, model anlaşmazlığı (modeller arası varyans) birleşimi. **Model anlaşmazlığı yüksekse** yarış "düşük güvenli" etiketlenir; araştırma çıktısında belirsizlik olarak belirtilir.

## 6.11 Value / Edge
```
marketGap_i = P_i^final / p_mkt_i − 1
```
- Yalnız **kalibre** olasılık ve yeterli backtest sonrası gösterilir. Alt güven sınırı yalnız model-piyasa farkı analizi için kullanılır; beklenen getiri ile karıştırılmaz.
- "Value" ≠ "kazanır". Otomatik bahis veya bahis miktarı üretme; yalnız analiz ve sanal değerlendirme.

---

# BÖLÜM 7 — MONTE CARLO YARIŞ SİMÜLASYONU

v1'deki `±%20 uniform şans` **kaldırılır.**

```
U_i(s) = μ_i + β_i · Z_s + σ_i · ε_i + g_i(s) + d_i(s)
```
- `μ_i`: beklenen performans (M1/M2 birleşimi), `Z_s`: ortak tempo/pist senaryosu (`Slow/Normal/Hot` ve pist durumu örneklemesi), `β_i`: senaryo duyarlılığı, `σ_i`: ata özgü değişkenlik (geçmiş artıklardan), `ε_i ~ N(0,1)` veya ağır kuyruklu (Student-t, ν≈6), `g_i`: start kaybı örneği (start güvenilirliğinden), `d_i`: mesafe kaybı/engellenme olasılığı (kulvar, komiser geçmişi).
- **Korelasyon:** Aynı senaryoda ortak şok `Z_s` atlar arası korelasyon yaratır (ör. sert tempo tüm önde gidenleri aynı anda cezalandırır). Bağımsız gürültü yetmez.
- **Çıkış:** `N` senaryo; sıralamalardan `P_win, P_top3, P_top4, E[rank], rank dağılımı, ikili/üçlü (exacta/trifecta-benzeri) birliktelik olasılıkları`.
- **Yakınsama:** Başlangıç `N=5.000`; ayrıntılı analizde `20.000–50.000`. Dur ölçütü: `P_win` standart hatası `< 0.5 puan` (Wilson/Binom). Web Worker (Katman A) veya Numba (Katman B).
- **Tohum (seed):** Yeniden üretilebilirlik için `seed = hash(raceId, modelVersion)`; "Yeniden Çalıştır" yeni seed seçer.
- **Tutarlılık:** Bölüm 19 ortak sıralama yöntemi kullanılır. Monte Carlo marjinallerine ayrı kalibrasyon uygulanmaz; tek dağılım tüm çıktıları üretir.

## 7.1 Tempo Duyarlılık Analizi (UI)
Slider: `Yavaş / Normal / Sert`. Her tempo için `P_win` yeniden hesaplanır ve ata göre değişim gösterilir (ör. yavaş tempoda takipçi ve lider avantajlı, sert tempoda geriden gelen).

## 7.2 3D Köprüsü (Three.js) — Önemli
- 3D, **matematiksel modelin örneklediği tek bir senaryoyu görselleştirir**; olasılığı üretmez. Güzel animasyon doğruluğu artırmaz.
- Animasyonun kazananı rastgele değil, Monte Carlo'dan **seçilen bir senaryonun sıralamasından** gelir: `Tek Sonuç` (bir senaryo), `En Olası Senaryo` (mod), `Rastgele Çekim`.
- Pist: saat yönünün tersine oval (`TRACK_BACK_LEN=95`, `TURN_RADIUS=46`, `HOME_LEN=220`, `FINISH_S≈459.51`).
- Hız: `speed_i(t) = baseline(U_i) · phaseProfile(style_i, t) · draft · noiseOU` — `phaseProfile` **gözlenmiş stil dağılımından** (5.6), hash'ten değil. Stil `UNKNOWN` ise nötr profil.
- 4 faz: Çıkış (0–%12), Karşı Düzlük (%12–45), Son Viraj (%45–70, 0.16 rad yatış), Son Düzlük (%70–100) + slipstream (`draftBoost≈1.016`) ve dış şeride geçiş.
- **TV Yönetmeni (`tvDirector.ts`):** `auto, helicopter, rail, chase, finish, orbit`; bitişte 2.1 sn `photofreeze` deklanşör flaşı, slit-scan fotofiniş şeridi, pist rekoru oranlı derece projeksiyonu.
- **Grafik kalitesi (kullanıcı geri bildirimi):** daha gerçekçi at/jokey modelleri, koşu animasyonu (galop döngüsü hıza bağlı), toprak/kum partikülleri, dinamik gölge, forma renkleri, tribün/kalabalık, hava/ışık (hava sağlayıcısına bağlı yağmur/sis), kamera sarsıntısı ve motion blur. Performans için LOD, instancing, hedef 60 FPS.

---

# BÖLÜM 8 — ÜRÜN KATMANI

## 8.1 Koşu Analiz Ekranı (her at için)
- Numara, ad, **P_win, P_top3, P_top4**, güven aralığı, güç (rating), **veri kalitesi**, belirsizlik seviyesi, stil dağılımı, `edge` (kalibre ise).
- **Neden?** paneli: `+` yükselten ve `−` düşüren ilk 5 özellik (katkı), **eksik veriler**, **hangi model farklı düşünüyor**, **hangi senaryoya duyarlı**, komiser olayı düzeltmesi var mı.
- Yarış üstünde: **Fundamental vs Piyasa** karşılaştırma çubuğu, tempo senaryosu dağılımı, "Düşük güvenli yarış" rozeti.
- Sabit metin: *"Yarış sonucu kesin değildir. Bu analiz istatistiksel olasılık sunar."*

## 8.2 Mevcut ürün ekranları ve yarış grupları
- Resmi programda tanımlanan yarış grupları ve ayak eşlemeleri korunur. Koşu sayısından bahis grubu çıkarılmaz.
- Eski şablon ekranları geriye uyumluluk için korunabilir; yeni motorun görevi kalibre yarış olasılıkları, ortak pist belirsizliği ve model değerlendirmesidir. Otomatik bahis, bahis tutarı, garanti veya kazanç önerisi üretme.
- Piyasa bilgisi yalnız karşılaştırma ve araştırma katmanına girer; sonuçtan sonra oluşan oranlar yarış öncesi özellik değildir.

## 8.3 Açıklanabilirlik
- Katman A: doğrusal katkı ayrıştırması; Katman B: SHAP.
- Çıktı dili Türkçe, kısa ve sebepli: *"4 numara: pist uyumu ve son 5 koşudaki yükselen hız figürü nedeniyle yükseldi; start güvenilirliği düşük olduğundan sınırlandı."*

---

# BÖLÜM 9 — ÖĞRENME MOTORU (learning_engine)

## 9.1 As-Of (Sızıntısız) Kuralları
- Tahmin zamanı `t_pred` = yarış saati − X dk (genelde 60 dk; deklare kapanışı sonrası).
- `feature_snapshot` yalnız `availableAt <= t_pred` kanıtına sahip sürümlerle oluşturulur. Canlı ve sonradan arşivden yeniden kurulan tahminler ayrıdır (Bölüm 16).
- Geçmiş koşuda kullanılan **atın kariyer özeti**, o koşunun **tarihine kadar** olan satırlardan yeniden hesaplanır (bugünün özeti kullanılmaz).
- Pist varyantı: nedensel sürüm (5.3). Hava: yayımlanmış tahmin (2.8).
- Sonuç etiketleri (`SONUC`, derece) yalnız değerlendirmede.

## 9.2 Walk-Forward Doğrulama
```
|--- eğitim ---|-- kalibrasyon --|-- test --|
        |--- eğitim ---|-- kalibrasyon --|-- test --|
                |--- eğitim ---|-- kalibrasyon --|-- test --|
```
- **Rastgele train/test bölmesi yasak.** Pencereler zaman ilerler; her test dilimi görülmemiş gelecektir.
- Başlangıç: eğitim 24 ay, kalibrasyon 3 ay, test 1 ay; genişleyen veya kayan pencere ikisi de denenir.

## 9.3 Başarı Ölçütleri (amaç fonksiyonu artık olasılık kalitesi)
| Metrik | Kullanım |
|---|---|
| **Race Log Loss** `L = −(1/R) Σ log P_winner` | **Ana hedef** |
| **Brier** `(1/R) Σ_r Σ_i (P_ri − y_ri)²` | Olasılık hatası |
| **ECE / Calibration Error** | Olasılık–frekans uyumu |
| **Top-1 / Top-3 / Top-4 Coverage** | Sezgisel isabet |
| **MRR** | Kazananın tahmin sırası |
| **Market Baseline** | Model log-loss vs AGF-vig-removed log-loss |
| **Bootstrap CI** | Başarının tesadüf belirsizliği (gün/hipodrom bloklu bootstrap; 1.000 tekrar başlangıç) |
| **Market comparison** | Aynı tahmin anındaki piyasa referansına göre olasılık hatası |

- v1 amaç fonksiyonu (`0.36*Top1Win% + ... − 7.8*MeanWinnerRank`) **yalnız raporlama**; optimizasyon hedefi **log-loss**.
- Model "yeterince iyi" sayılma kuralı: **market baseline'ı log-loss'ta anlamlı yenmeli** (bootstrap CI alt sınırı > 0) veya en azından piyasayla **ensemble**, piyasadan daha iyi olmalı. Aksi halde ürün **"piyasadan iyi olduğu kanıtlanmadı"** der.

## 9.4 Öz-Öğrenme Döngüsü
1. **Yarış öncesi tahmini dondur** (özellikler + model sürümü).
2. **Resmi sonucu al** (A kalitesi) ve eşleştir (`startNumber` + `raceId`).
3. **Hata analizi:** Kazanan kaçırıldıysa 6 kök-neden kovası (v1'den genişletilmiş): *veri eksikti / pist-hava yanlış / tempo senaryosu / sınıf yanlış okundu / olay (komiser) / saf şans (düşük olasılıklı sonuç)*. Düşük olasılıklı sonuçlar dahil her yarış log-loss ve kalibrasyona girer; tek olayın nedenini kesin olarak şansa bağlama.
4. **Rating güncelle** (anında, çevrim-içi).
5. **Aday model eğit** (haftalık/aylık, arka plan): özellikler/ağırlıklar/`T`/kalibratör.
6. **Görülmemiş dilimde test et:** Şampiyon (mevcut) vs Aday.
7. **Yayın kuralı (Champion/Challenger):** Aday, **log-loss'ta anlamlı iyi** (bootstrap) **ve** ECE kötüleşmiyor **ve** minimum örnek (≥ 300 koşu) ise yayımlanır; aksi halde şampiyon korunur. Tüm sürümler `model_versions`'ta; **tek tıkla geri alma.**
8. **Drift tespiti:** Özellik dağılımı (PSI/KS) ve log-loss kayması; eşik aşılırsa uyarı + yeniden eğitim.
9. **v1 'DNA' kalibrasyonu:** İlk 4'e giren atların 6 kazanan DNA özelliği (`restedWindow, postRestPrep, highHpEff, highSon20, smartMoney, surfaceSpecialist`) **özellik önem tablosu** olarak rapora girer; **ağırlık değiştirmez** — yalnız model öğrenmesi ağırlık değiştirir.
10. **Kullanıcı kontrolü:** Otomatik güncelleme kapalı/açık seçeneği; her güncelleme `preferences/algorithm`'a sürümlü yazılır.

## 9.5 Yerel Kalibrasyon Arayüzü (v1 "10 gün" yerine)
- Son N gün (kullanıcı seçer: 5/10/30/90) **yalnız teşhis** (diagnostik) amaçlıdır: *"son 10 günde model log-loss'u şu, piyasa şu, en çok yanılınan koşu türleri şunlar"*.
- Ağırlık yazma işlemi **yalnız** 9.4 yayın kuralını geçen modelde olur.

---

# BÖLÜM 10 — ÇIKTI SÖZLEŞMESİ (JSON)

```json
{
  "raceId": "20261126-IST-3",
  "modelVersion": "ri3.0.0",
  "predictionTime": "2026-11-26T11:30:00+03:00",
  "dataQualityScore": 0.0,
  "uncertaintyLevel": "Düşük | Orta | Yüksek",
  "paceScenarioProbs": { "slow": 0.0, "normal": 0.0, "hot": 0.0 },
  "runners": [
    {
      "startNumber": 0,
      "name": "",
      "pWin": 0.0, "pTop3": 0.0, "pTop4": 0.0,
      "pWinCI": [0.0, 0.0],
      "expectedRank": 0.0, "rankCI": [0, 0],
      "rating": { "mu": 0.0, "sigma": 0.0 },
      "pFundamental": 0.0, "pMarket": 0.0, "edge": null, "edgeLo": null,
      "styleDist": { "UNKNOWN": 1.0 },
      "dataQuality": "A|B|C|D|E",
      "drivers": { "up": [{ "feature": "", "contribution": 0.0 }], "down": [] },
      "missingData": [],
      "modelDisagreement": 0.0,
      "scenarioSensitivity": { "slow": 0.0, "normal": 0.0, "hot": 0.0 },
      "legacyScore": 0
    }
  ],
  "disclaimer": "Yarış sonucu kesin değildir. Bu analiz istatistiksel olasılık sunar."
}
```
- `startNumber` TJK numarasıdır. `pWin` toplamı `1 ± 1e-6`.

---

# BÖLÜM 11 — MODÜL YAPISI (kod teslimi)

```
src/
├── data_engine/
│   ├── proxy.ts · tjkProgramProvider.ts · tjkResultsProvider.ts · tjkHtmlScrapers.ts
│   ├── tjkCsvProvider.ts · sectionalProvider.ts · stewardsReportProvider.ts
│   ├── tjkStatsProviders.ts (jockey/trainer/sire/declarations/penalty)
│   ├── weatherProvider.ts (Open-Meteo) · marketSnapshotProvider.ts
│   ├── providerRegistry.ts (keşfedilen URL şablonları)
│   └── quality.ts (A–E sınıflandırma)
├── feature_engine/
│   ├── horseDna.ts · speedFigure.ts · trackVariant.ts · classRating.ts
│   ├── trend.ts · distanceCurve.ts · paceIntelligence.ts · fitnessFatigue.ts
│   ├── jockeyTrainer.ts · pedigree.ts · incidents.ts · weather.ts · draw.ts · asOf.ts
├── prediction_engine/
│   ├── legacyScore.ts (v1) · bayesianRating.ts · timeRegression.ts
│   ├── conditionalLogit.ts · marketModel.ts · paceModel.ts
│   ├── adaptiveEnsemble.ts · calibration.ts · uncertainty.ts · modelProvider.ts
├── simulation_engine/
│   ├── paceScenarios.ts · monteCarlo.worker.ts · finishingDistribution.ts · threeBridge.ts
├── learning_engine/
│   ├── backfill.ts · walkForward.ts · metrics.ts · errorAnalysis.ts
│   ├── championChallenger.ts · drift.ts · modelRegistry.ts
├── ui/
│   ├── RaceAnalysis · WhyPanel · ModelVsMarket · AltiliTemplates · Calibration · DataQuality
└── database/
    ├── indexedDbV2.ts · firestoreSync.ts · schema.ts
backend/ (opsiyonel, Python)
├── api.py (FastAPI) · catboost_ranker.py · shap_explain.py · optuna_tune.py
├── backfill_duckdb.py · montecarlo_numba.py · stewards_pdf.py (PyMuPDF)
```

## 11.1 Ana Akış (sözde kod)
```ts
async function analyzeRace(raceId: string, predictionTime: Date) {
  const race      = await loadRaceAsOf(raceId, predictionTime);
  const horses    = activeHorses(race);                       // startNumber değişmez
  const data      = await collectVerifiedData(horses, predictionTime);
  const features  = featureEngine.transform(data, predictionTime);   // as-of
  const quality   = assessDataQuality(features);

  const pFund = fundamentalEnsemble({
    rating:  bayesianRating.predict(features),
    time:    timeRegression.predict(features),
    logit:   conditionalLogit.predict(features),
    ranker:  catboost?.predict(features) ?? null,               // Katman B varsa
    pace:    paceModel.predict(features),
    // Legacy AGF içerir; fundamental modelden dışlanır.
  }, quality);                                                  // AGF kullanılmaz

  const pMkt   = marketModel.predict(race);
  const pFinal = adaptiveEnsemble(pFund, pMkt, quality);
  const joint = buildJointDistribution(race, features, pFinal, calibrators); // Bölüm 19
  const result = await sampleJointDistribution(joint, seedOf(raceId, modelVersion));

  await savePredictionSnapshot(raceId, features, result, modelVersion); // immutable
  return explain(result, features, pFund, pMkt, quality);
}
```

---

# BÖLÜM 12 — TEST VE KABUL ÖLÇÜTLERİ

1. **Birim testleri:** hız figürü (bilinen fixture), pist varyantı nedenselliği (gelecek yarış sızıntı testi), Plackett–Luce güncellemesi, softmax Σ=1, kalibratör monotonluğu, Monte Carlo yakınsaması.
2. **Sızıntı testi (zorunlu):** Bir geçmiş koşuyu `t_pred` ile yeniden üret; `availableAt > t_pred` veya bilinmeyen erişilebilirlik taşıyan hiçbir alanın kullanılmadığını doğrula. Test başarısızsa derleme başarısız.
3. **Veri sağlayıcı testleri:** her sağlayıcıda boş yanıt, 404, 502, bozuk JSON, proxy zarfı; hiçbirinde istisna fırlamaz.
4. **Değişmezlik testi:** `startNumber` hiçbir dönüşümde değişmez; `prediction_snapshots` güncellenemez.
5. **Kabul (kâğıt üstü):** Walk-forward test diliminde (a) log-loss, v1 `Legacy`'den **düşük**, (b) ECE ≤ 0.03 hedefi, (c) market baseline'a göre durum açıkça raporlanır (yenemiyorsa dürüstçe belirtilir).
6. **UI kabul:** Her atta "neden" paneli; eksik veri açıkça listelenir; kalibrasyon yetersizse rozet.
7. **Performans:** 10 atlı koşu, 5.000 senaryo < 300 ms (Web Worker); sayfa donmaz.

---

# BÖLÜM 13 — FAZLI YOL HARİTASI (öncelik sırası = beklenen katkı potansiyeli)

| Faz | İş | Not |
|---|---|---|
| **F0** | **Sızıntı önleme + tahmin dondurma + as-of altyapısı** | Her şeyin ön koşulu |
| **F1** | 3–5 yıllık arşiv (CSV/JSON backfill), IndexedDB v2 / DuckDB | Öğrenmenin yakıtı |
| **F2** | Hız figürü + nedensel pist varyantı | En büyük tek kazanım adayı |
| **F3** | Kronometrik veri + SON800 doğrulama + gözlemsel pace | Hash stilini kaldır |
| **F4** | Rating ağı (Plackett–Luce) + Conditional Logit + sıcaklık/isotonic kalibrasyon | Olasılık üretimi |
| **F5** | Walk-forward + metrikler + champion/challenger | Güvenilirlik kanıtı |
| **F6** | Komiser raporu olay motoru | Yanıltıcı performansı düzelt |
| **F7** | Fitness–fatigue + idman zekâsı | |
| **F8** | Monte Carlo (ata özgü σ, korele senaryo) + 3D köprüsü | |
| **F9** | CatBoost Ranker + SHAP (Katman B) | |
| **F10** | Soy zekâsı, jokey/antrenör residual | |
| **F11** | Market snapshot arşivi (zamanla değer kazanır; **F0'dan itibaren toplamaya başla**) | |
| **F12** | İzinli video analizi (opsiyonel, potansiyel yüksek) | Trafik, dış kulvar kaybı |

> Sıralama beklenen katkı **değerlendirmesidir**, ölçülmüş kazanç değildir; her faz walk-forward ile ölçülür ve katkı kanıtlanmazsa devre dışı bırakılır.

---

# BÖLÜM 14 — UYGULAMA TALİMATI (bu promptu alan yapay zekâ için)

1. Önce **mevcut kod tabanını** incele; v1 sağlayıcılarını ve UI'ı **bozmadan** `ModelProvider` arayüzü üzerinden v3'ü ekle (özellik bayrağı: `engine: "legacy" | "v2" | "v3" | "compare"`). `compare` modu ekranda v1 puanı ile v3 olasılığını yan yana gösterir.
2. Fazları sırayla uygula; **her faz sonunda** testleri çalıştır ve kısa bir değişiklik özeti ver.
3. Gerçek veri **olmayan** yerlerde sahte veri üretme; sağlayıcıyı `E` kalitesiyle bırak ve eksik veri panelinde göster.
4. Yeni TJK uç noktaları için **keşif kuralını** (2.5) uygula; URL tahmin etme.
5. Hiçbir yerde "garanti/kesin kazanç" ifadesi kullanma; doğrulanmamış isabet oranı yazma.
6. Kod: TypeScript strict, saf fonksiyonlar, deterministik seed'li Monte Carlo, tüm sabitler `config.ts`'de, her modülde birim testi.
7. Çıktı Türkçe, açıklayıcı ve kısa olsun.

---

**Özet:** v1 "kurallarla puan veren" bir bülten analizörüdür. v2; **gerçek hız figürü + nedensel pist varyantı + dinamik rakip gücü + gözlemsel tempo + kondisyon + komiser olayları + soy** özelliklerini, **sızıntısız walk-forward** ile öğrenen, **kalibre olasılık ve belirsizlik** üreten, **piyasaya karşı dürüstçe ölçülen** bir sistemdir. 3D simülasyon bu matematiksel modelin görselleştirmesidir; tahmin gücü matematikten gelir.

---

# BÖLÜM 15 — V3 VERİ ZENGİNLEŞTİRME VE KAYNAK ENVANTERİ

## 15.1 Kaynak kayıt defteri — 26 Kasım 2026

Aşağıdaki envanter gerçek kaynak sayfalarını ve mevcut V1/V2'den devralınan URL şablonlarını ayırır. `indexed` = arama indeksinde içerik görüldü; `documented` = sağlayıcının veya reponun dokümantasyonunda bulundu; `legacy_unverified` = yüklenen mevcut mimaride mevcut, bu çalışmada canlı yanıt denenmedi. **Hiçbir TJK endpointi bu çalışma sırasında canlı HTTP ile doğrulanamadı.** `tested` durumunu ancak geliştirici izinli istekle şema doğrulayıp fixture sakladığında ver. robots/403 kısıtlamasında dur. Alternatif resmi dosya veya manuel aktarım kullan.

| Sağlayıcı / kaynak | Adres | Durum / kullanım |
|---|---|---|
| Günlük program | https://www.tjk.org/TR/YarisSever/Info/Page/GunlukYarisProgrami | documented; program keşfi |
| Günlük sonuçlar | https://www.tjk.org/TR/YarisSever/Info/Page/GunlukYarisSonuclari | indexed; CSV, komiser, kronometrik eklerini keşfet |
| Gerçek geçmiş örnek | https://www.tjk.org/TR/YarisSever/Info/Page/GunlukYarisSonuclari?QueryParameter_Tarih=17%2F07%2F2026&SehirAdi=%C4%B0stanbul&SehirId=3 | indexed; ek bağlantılar mevcut |
| Program JSON | `https://ebayi.tjk.org/s/d/program/{YYYYMMDD}/yarislar.json` | legacy_unverified |
| Program detay JSON | `https://ebayi.tjk.org/s/d/program/{YYYYMMDD}/full/{KEY}.json` | legacy_unverified |
| AGF JSON | `https://ebayi.tjk.org/s/d/program/{YYYYMMDD}/agf/{KEY}.json` | legacy_unverified |
| Sonuç listesi | `https://ebayi.tjk.org/s/d/sonuclar/{YYYYMMDD}/yarislar.json` | legacy_unverified |
| Sonuç detay JSON | `https://ebayi.tjk.org/s/d/sonuclar/{YYYYMMDD}/full/{KEY}.json` | legacy_unverified |
| At kariyer | `https://www.tjk.org/TR/YarisSever/Query/ConnectedPage/AtKosuBilgileri?1=1&QueryParameter_AtId={AtId}` | legacy_unverified |
| İdman | `https://www.tjk.org/TR/YarisSever/Query/Page/IdmanIstatistikleri?QueryParameter_AtId={AtId}` | legacy_unverified |
| Deklare + CSV | https://www.tjk.org/TR/YarisSever/Info/Page/Deklareler | indexed; gerçek deklare alanları ve CSV bağlantıları |
| Kayıtlar | https://www.tjk.org/TR/YarisSever/Info/Page/Kayitlar | aday; ana sayfa/site haritasından gerçek href doğrula |
| Pist bakım türleri | https://www.tjk.org/TR/Yetistiricilik/Static/Page/PistBakim | indexed; doğal, yarı sentetik, sentetik ayrımı |
| Pist bilgileri tablosu | https://www.tjk.org/TR/YarisSever/Query/DataRows/PistBilgileri | indexed; sayfalama ve form bağlantılarını incele |
| Pist bilgileri giriş sayfası | https://www.tjk.org/TR/YarisSever/Query/Page/PistBilgileri | aday; site haritasıyla doğrula |
| At sorgulama | https://www.tjk.org/TR/YarisSever/Query/Page/Atlar | indexed; kimlik eşleme |
| Orijin örneği | https://www.tjk.org/TR/YarisSever/Query/Page/Orijin?QueryParameter_BabaAdi=DEHA | indexed; baba/anne/kardeş ağı |
| Site haritası | https://www.tjk.org/TR/YarisSever/Static/Page/SiteMap | indexed; HP, ceza, jokey/antrenör/aygır istatistikleri |
| Yetiştiricilik | https://www.tjk.org/TR/Yetistiricilik/Static/Page/SiteMap | indexed |
| Kurumsal | https://www.tjk.org/TR/Kurumsal/Static/Page/SiteMap | indexed; pist referansı ve raporlar |
| Open-Meteo | https://open-meteo.com/en/docs | documented; izin ve model kapsamına göre |
| OSM | https://wiki.openstreetmap.org/wiki/Tag:sport%3Dhorse_racing | documented; geometri etiketi |
| OSM Overpass | https://wiki.openstreetmap.org/wiki/Overpass_API | documented; düşük hacimde, önbellekli |

**Yeni veri edinim fırsatı:** TJK'ya doğrudan yazılı olarak veri lisansı ve toplu CSV/JSON arşiv erişimi sor. Program, resmi sonuç, bireysel ara derece, pist ölçümleri, komiser raporu, idman ve kimlik sözlüğü ayrı talep edilsin. Tarihsel yayımlanma zamanları ve revizyon kayıtları özellikle istenmeli. Açıkça izinli erişim olmadan gizli API, hesap anahtarı, erişim engeli aşma veya özel veri toplama yok.

## 15.2 Gerçek bağlantı keşfi (TypeScript, tarayıcı)

Aşağıdaki kod yalnız izinli şekilde alınmış HTML üzerinde çalışır; otomatik olarak bütün interneti taramaz. Dinamik düğmelerin arkasındaki gerçek bağlantılar için resmi dokümantasyon veya manuel dışa aktarma kullan. `provider_registry` verileri doğrulama sonrası aktif olsun.

```ts
export type LinkKind = 'SECTIONAL'|'STEWARDS'|'CSV'|'TRACK_REPORT'|
  'PEDIGREE'|'ENTRIES'|'DECLARATIONS'|'HANDICAP'|'WORKOUT'|
  'JOCKEY_STATS'|'TRAINER_STATS'|'REPLAY';
export function discoverTjkLinks(html: string, pageUrl: string) {
  const rules: [LinkKind, RegExp][] = [
    ['SECTIONAL', /kronometr/i], ['STEWARDS', /komiser/i],
    ['CSV', /\bcsv\b|\.csv(?:$|\?)/i],
    ['TRACK_REPORT', /pist\s*bilgi|pistbilgiformu|pistbilgileri/i],
    ['PEDIGREE', /orijin|pedigri|aygır|kısrak/i],
    ['ENTRIES', /kayıtlar|kayitlar/i], ['DECLARATIONS', /deklare/i],
    ['HANDICAP', /handikap/i], ['WORKOUT', /idman/i],
    ['JOCKEY_STATS', /jokey\s*istatistik/i],
    ['TRAINER_STATS', /antrenör\s*istatistik/i], ['REPLAY', /yarış\s*(videosu|izle)/i]
  ];
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const found = new Map<string, {kind:LinkKind; url:string; label:string; parentUrl:string}>();
  for (const a of doc.querySelectorAll('a[href]')) {
    const href = a.getAttribute('href'); if (!href) continue;
    let u: URL; try { u = new URL(href, pageUrl); } catch { continue; }
    if (u.protocol !== 'https:' || u.username || u.password || u.port ||
        !(u.hostname === 'tjk.org' || u.hostname.endsWith('.tjk.org'))) continue;
    const label = a.textContent?.trim() ?? '';
    for (const [kind, re] of rules) if (re.test(`${label} ${u.pathname}`)) {
      found.set(`${kind}:${u.href}`, {kind,url:u.href,label,parentUrl:pageUrl});
    }
  }
  return [...found.values()]; // candidates only; schema/permissions verified separately
}
```

## 15.3 Güvenilir sağlayıcı istemcisi

- HTTP 401/403, robot kuralı, izin reddi: `blocked`, yeniden deneme yok. 429: Retry-After ve kota politikası; tekrar tekrar zorlamadan işi beklet. 5xx: sınırlı backoff. 404: veri yok veya URL değişikliği; keşfe dön. İçerikte sıradan '404' kelimesi geçiyor diye bütün belgeyi reddetme.
- Sunucu proxy gerekiyorsa yalnız kendi yönettiğin, izinli ve allowlist'li servis. Her redirect tekrar kontrol edilmeli; özel IP, localhost, metadata adresleri engellenmeli. Auth key istemciye veya bilinmeyen proxy'ye gönderilmez. Veri lisansı kontrol edilir. Sağlayıcı başına concurrency ve günlük kota ayarlanabilir; 250ms asgari aralık izin anlamına gelmez.
- Ham yanıtı hash, MIME, HTTP status, URL, UTC zaman, parserVersion ile sakla; HTML hata sayfasını JSON/CSV sanma. İçerik boyutu üst sınırı; şema değişikliği alarmı. Bir gün+şehir dosyası yalnız bir kere alınır, her safkan için yeniden indirilmez.
- CSV: BOM/UTF-8/Windows-1254 ayrımı, noktalı virgül/virgül ayracı, Türkçe ondalık, resmi yarış başlıkları; sütun sayısı doğrulama. Bilinmeyen satırlar karantina. CSV formül enjeksiyonuna karşı dışa aktarmada `=,+,-,@` ile başlayan metinleri güvenli kaçışla yaz. `0`, boş, `-`, koşmaz, diskalifiye ve bitiremedi durumlarını ayrı tut.

```python
# Örnek: izinli indirilen TJK dosyasının yerel içe aktarım başlangıcı.
# Gerçek örnek dosyaya göre header mapping ve yarış blok ayrıştırıcı testle tamamlanır.
import csv, io
from pathlib import Path

def decode_csv(raw: bytes):
    for enc in ('utf-8-sig', 'cp1254'):
        try:
            text = raw.decode(enc)
            dialect = csv.Sniffer().sniff(text[:8192], delimiters=';,\t')
            return list(csv.reader(io.StringIO(text), dialect)), enc
        except (UnicodeDecodeError, csv.Error):
            continue
    raise ValueError('CSV encoding/delimiter unknown')
```

## 15.4 Kayıt → deklare → program değişim zinciri

Her kaynak sürümünü `entry_snapshots` tablosuna yaz. Kimlik olarak `raceId + horseId`; program numarası kullanıcıya gösterilen immutable snapshot değeridir. İlk kayıt numarası final startNumber yerine kullanılamaz. Alanlar: `enteredAt`, `declaredAt`, `availableAt`, `jockeyId`, `trainerId`, `declaredWeight`, `carriedWeight`, `allowance`, `overweight`, `equipmentSet`, `startGate`, `withdrawn`, `withdrawalReason`, `sourceVersion`. Resmi taşıma kilosuna indirim zaten yansımışsa ikinci kez çıkarma. Alan sözlüğünü gerçek fixture ile belirle.

Türet: kilo değişimi, deklare-jokey değişimi, takı farkı, alternatif kayıt sayısı, koşmaz oranı, rakip seti değişimi. Antrenör niyeti, sağlık durumu veya gizli bilgi çıkarımı yapma. Koşmaz değişiminde yeni snapshot ve yeni tahmin; eski tahmini silme. Yarış zamanı değişirse gerçek zaman farkını sakla.

## 15.5 Resmi pist bakım ve yüzey motoru

`track_measurements`: `trackId, surfaceId, eventAt, availableAt, material, going, grassHardness, moisture, wateringAt, harrowingAt, rollingAt, maintenanceNotes, unit, sourceUrl, quality`. Yalnız raporda bulunan ölçümü kullan; değer yoksa null. Pist malzemesi ve altyapısının zamanla değişebileceğini unutma; `validFrom/validTo` tut. Aynı şehirde idman pisti ile yarış pisti ayrı ID.

Özellikler: son bakım ile koşu arası, son yağış ile koşu arası, saatlik yağış/kuruma dengesi, resmi pist ağırlığı, geçmiş yüzey hızı, materyal × safkan performansı. Etkiler veriden öğrenilecek. Pist nemi meteorolojik toprak nemi ile eşit sayılmayacak. Girdi bulunmazsa uzman model kapalı.

## 15.6 Geometri ve rüzgâr

Resmi hipodrom sayfalarından pist çevresi, genişlik, koşu yönü ve start noktası; bulunamazsa izinli OSM verisi (ODbL ve atıf koşullarına uy). Kaynak: https://wiki.openstreetmap.org/wiki/Tag:sport%3Dhorse_racing ; https://overpass-turbo.eu/ ; endpoint `https://overpass-api.de/api/interpreter`.

```python
# Koordinatlar doğrulanmış hipodrom merkezinden gelir. Bu örnek tek pist aday sorgusudur.
def overpass_query(lat: float, lon: float) -> str:
    if not (-90 <= lat <= 90 and -180 <= lon <= 180):
        raise ValueError('Invalid coordinates')
    return f'''[out:json][timeout:25];
      nwr["leisure"="track"]["sport"="horse_racing"](around:3000,{lat},{lon});
      out geom;'''
```

Harita çizgisini otomatik olarak kesin iç kulvar kabul etme. Merkez çizgisi ve gerçek start noktası doğrulanınca metre cinsinden yerel projeksiyon; viraj yarıçapı, düzlük, ilk viraja mesafe, rüzgârın yönsel bileşeni hesapla. Olası dış kulvar mesafe farkı `Δd = θ Δr`. Gerçek izleme yoksa bu yalnız senaryo değişkeni. OSM tag'i yoksa manuel referans; sentetik geometriyi gerçek diye sunma.

## 15.7 İleri meteoroloji API sözleşmesi

- Tahmin: https://api.open-meteo.com/v1/forecast ; https://open-meteo.com/en/docs
- Yeniden analiz: https://archive-api.open-meteo.com/v1/archive ; https://open-meteo.com/en/docs/historical-weather-api
- Historical Forecast: https://historical-forecast-api.open-meteo.com/v1/forecast ; https://open-meteo.com/en/docs/historical-forecast-api
- Previous Runs: https://open-meteo.com/en/docs/previous-runs-api
- Single Runs: https://single-runs-api.open-meteo.com/v1/forecast ; https://open-meteo.com/en/docs/single-runs-api
- Şemalar: https://github.com/open-meteo/open-meteo/blob/main/openapi/forecast.yml ; https://github.com/open-meteo/open-meteo/blob/main/openapi/historical-weather.yml
- Self-host/ham veri referansı: https://github.com/open-meteo/open-data ; https://github.com/open-meteo/open-meteo (lisans ve sunucu gereksinimlerini kontrol et).

Tahmin şemasında `soil_moisture_0_to_1cm` bulunabilir; historical archive şemasında `soil_moisture_0_to_7cm` gibi farklı derinlikler bulunur. Aynı fiziksel değişken gibi birleştirme. Seçilen modelde alan desteğini doğrula; temel alanlarla çalış, desteklenen ekstra alanları ikinci sorguya al. Tüm zamanları UTC sakla, UI Europe/Istanbul. Canlı `past_days` değerinin yeniden analiz/forecast ürünü olduğunu kaydet, gözlem diye etiketleme.

```ts
const BASIC_WEATHER = ['temperature_2m','relative_humidity_2m','precipitation',
  'wind_speed_10m','wind_direction_10m'];
const FORECAST_EXTRAS = ['dew_point_2m','wind_gusts_10m','shortwave_radiation',
  'et0_fao_evapotranspiration','surface_pressure','cloud_cover',
  'soil_temperature_0cm','soil_moisture_0_to_1cm'];
export function weatherUrl(lat:number, lon:number, fields:string[] = BASIC_WEATHER) {
  if (!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180)
    throw new Error('invalid coordinates');
  const p=new URLSearchParams({latitude:String(lat),longitude:String(lon),
    hourly:fields.join(','),timezone:'UTC',past_days:'3',forecast_days:'2'});
  return `https://api.open-meteo.com/v1/forecast?${p}`;
}
export function singleRunUrl(lat:number,lon:number,runUtc:string,model:string) {
  const p=new URLSearchParams({latitude:String(lat),longitude:String(lon),
    hourly:BASIC_WEATHER.join(','),timezone:'UTC',run:runUtc,models:model});
  return `https://single-runs-api.open-meteo.com/v1/forecast?${p}`;
}
```

Single Runs model başlangıcı ile yayına hazır oluşu farklıdır. `run` parametresi tek başına sızıntısızlığı kanıtlamaz; yayın zamanı kanıtı veya muhafazakâr belgeli gecikme politikası şart. Reanalysis geçmiş performans açıklamasında kullanılabilir; geçmiş canlı tahmini taklit ederken gelecekte oluşmuş reanalysis kullanılmaz.

# BÖLÜM 16 — POINT-IN-TIME VERİ DEPOSU: GERÇEK SIZINTI KONTROLÜ

## 16.1 Bitemporal / olay ve bilgi zamanı

Her kayıt `eventAt`, `publishedAt`, `availableAt`, `fetchedAt`, `validFrom`, `validTo`, `sourceRevision`, `sourceHash`, `parserVersion`, `availabilityEvidence`, `ingestMode` taşır. `availableAt` kanıtlanan ilk erişilebilirlik zamanı. Bugün indirilen 2022 resmi yarış sonucu 2022'de kesin olarak yayımlanmış özgün sürümse sonraki yarışların retrospektif özelliklerinde kullanılabilir; bugün değişmiş HP, kariyer özeti veya kapanış oranı 2022 ön tahmini için kullanılamaz.

- `LIVE`: gerçek fetch ve yayın zamanı tahminden önce. `RECONSTRUCTED`: özgün arşiv ve yayın kanıtıyla tarihsel simülasyon; canlı isabet arşiviyle karıştırma. `UNKNOWN`: tarihsel test dışında tut. Kaynak çelişkisinde resmi sonuç öncelikli, fakat revizyonun hangi tarihte bilindiği korunur.
- Her fold için referans pist istatistikleri, imputation, scaler, encoding, rating, feature selection, CatBoost, calibration, ensemble ayrı fit edilir. Test fold'un tamamını okuyarak geçmiş satırların özelliklerini çıkarma. Target encoding zaman ve yarış grubu dışı olmalı.
- Tahmin zamanı koşunun gerçek başlangıcından önce; planlanan saat ve gerçek saat ayrı. Örneğin 60 dk ve 5 dk snapshot'ları ayrı benchmark. Sonradan gelen sonuç düzeltmesi eski tahmini değiştirmez.

```sql
-- DuckDB örneği; archive_revisions tablosunda tüm kaynak sürümleri tutulur.
-- prediction_inputs bir yarış ve cutoff listesidir. Geçmişte varlığı kanıtlanan son sürümü seç.
SELECT p.prediction_id, a.entity_id, a.field_name, a.value_json, a.available_at
FROM prediction_inputs p JOIN archive_revisions a
  ON a.entity_id = p.entity_id
 AND a.available_at IS NOT NULL
 AND a.available_at <= p.cutoff_utc
 AND a.availability_evidence IS NOT NULL
 AND (a.event_at <= p.cutoff_utc OR a.field_type = 'FORECAST')
QUALIFY row_number() OVER (PARTITION BY p.prediction_id,a.entity_id,a.field_name
  ORDER BY a.available_at DESC,a.revision_order DESC) = 1;
```

## 16.2 Kimlik, yarış sonuçları ve revizyon

`raceId` kaynak yarış kodu + tarih + hipodrom ile kanonik hale gelir; farklı kaynakların kimlikleri `source_entity_map` tablosuna alınır. İsim fuzzy eşleşmesi yalnız inceleme adayıdır. Arap/İngiliz, aynı isimli farklı at, yabancı kimlik, Türkçe I/İ karakterleri, eküri, koşmaz ve at/jokey numarası karışıklığı test edilir. Koşmaz aktif dağılımdan çıkarılır. Dead heat resmi sıra eşitliği olarak saklanır; resmi sonuç değişikliği ve fiziksel bitiriş ayrı. DNF/DQ koşuyu bitirmemiş veya sıralama dışı olaydır, sayısal derece uydurma.

`prediction_snapshots` append-only: UUID + raceId + cutoff + rosterHash + modelHash + featureHash + seed + sourceHashes. Firestore client update/delete yasak; create için server yetkisi veya güvenlik kuralları; admin işlemleri audit log. Tekrarlanan kayıtlar idempotent anahtar. Aynı yarışın yeni tahmini ayrı satırdır, yarış sonrası create canlı tahmin olarak kabul edilmez. Model manifesti imzalı veya hash kontrollü; dışarıdan gelen pickle/EXE çalıştırılmaz.

# BÖLÜM 17 — V3 ÖZELLİK ZEKÂSI: MEVCUT VERİDEN YENİ BİLGİ

Aşağıdaki özellikler doğrudan yeni ücretli API gerektirmez. Her birinin üretilebilmesi veri kapsamına bağlı. Önce baseline, sonra feature ablation. Yalnız başarılı geçmiş örnekleri seçme; tüm uygun koşuları kullan.

| Modül | Girdi | Hesaplama ve sınır |
|---|---|---|
| Collateral form | Rakipler ve sonraki sonuçları | Tahmin cutoff'una kadar rakip rating değişimi; sonradan oluşmuş veriyi geçmiş tahmine sokma |
| Strength of schedule | Rakip pre-race rating | Alanın ortalaması, üst çeyreği, dağılımı; kendi atını alan ortalamasından çıkar |
| Form regime | Hız figürü serisi | Kalman, robust slope, CUSUM; az veri ile HMM açma |
| Weight sensitivity | Kilo, mesafe, sınıf, ırk | Kısmi havuzlanan ağırlık etkileşimi; gözlemsel veri nedensellik kanıtı değil |
| Surface transfer | Pist alt türü, farklı pist performansı | Öğrenilmiş pist transfer matrisi, az veri shrinkage |
| Fitness pattern | Tarihli idman ve yarış | İdman yükü, idman aralıkları, hazırlık paterni, DTW aday özelliği |
| Age development | Doğum tarihi/yaş, ırk | Spline gelişim eğrisi, sadece doğrulanmış doğum tarihi |
| Layoff response | Yarış arası + önceki hazırlıklar | Safkan/ırk/eküri bazlı toparlanma, eksik idman maskesi |
| Trainer stable state | Antrenörün diğer atları | OOF residual EWMA; analiz edilen atı hariç tut |
| Draw × pace | Kulvar, konum, pist geometri | Trafik olasılığı, viraj etkisi; gözlem yoksa kapalı |
| Start reliability | Resmi geç çıkış ve olay | Beta-binomial, start kusuru frekansı ve belirsizlik |
| Completion model | DNF/DQ geçmişi | Ayrı olay olasılığı; yeterli veri yoksa ortak önsel |
| Field compression | Rakip rating dağılımı | Alanın gücü ve rekabet yoğunluğu |
| Race volatility | Performans artık serileri | Ata özgü varyans shrinkage; çok küçük örnekle oynaklık tahmini yok |
| Equipment transition | Takı geçmişi | Önce/sonra bağlam farkı; el bonusu yok |
| Historical near misses | Kazanana göre süre/fark | Zayıf rakibe yakın bitiriş ve güçlü rakibe yakın bitiriş ayrımı |

## 17.1 Collateral Form Engine

`C_r(t) = Σ_j w_j [R_j(t^-)-R_j(r^-)] / Σ_j w_j`, j analiz edilen safkan dışındaki ortak rakipler. `w_j = exp(-ageDays/τ) × similarity × confidence`; yalnız rakibin r sonrası, t öncesi koşuları. Rating güncellemelerinde analiz edilen safkanın etkisi tekrarlanabilir; mümkünse leave-one-horse-out veya doğrudan sonraki koşu OOF artıklarını kullan. Bu özellik geçmiş koşunun zorluğuna yeni kanıt sağlar, geleceği bilmez. Hiç sonraki gözlem yoksa null.

## 17.2 Hız figürü ve sınıf etkisi iyileştirmesi

`log(T) = f(log(distance), venue, surface, breed, age, class) + weight_effect + track_variant + residual`. Robust Huber/Student-t model ile aşırı olayları sınırlı etkili yap; pist varyantı `observed - predicted_without_variant` artıklarından öğrenilir; önceki varyantı iki kez çıkarma. Yarış başına medyan residual, sonra gün/hipodrom/zemin düzeyinde küçültme. Küçük hücrede hiyerarşik önsel. Raw time, par-adjusted ve class-adjusted ayrı tutulur; sınıf sinyalini tamamen silip sonra aynı özellikten iki kez bonus üretme. FARK birimi doğrulanmadan saniyeye çevrilmez. Kayıp metre/uzunluk katsayısı ancak eşleşmiş derece verisiyle öğrenilir.

## 17.3 Dinamik performans durumu

`a_it = a_i,t-1 + g_i Δt + ε`, `SF_it = a_it + context_effect + measurement_error`. Kalman veya robust state-space; süreç varyansı uzun arada artar. Son 3/5/10 Theil-Sen eğim ve MAD, basit EWMA baseline. Change point için geçmişte sadece o anda bilinen ölçümler; çevrim dışı tüm kariyer üzerinde segmentasyon geçmiş tahmine sızmasın. Bayesian online change point/CUSUM uzmanı yalnız doğrulamada katkı gösterirse açılır.

```python
# Bağımsız basit Kalman güncellemesi; q ve r eğitim verisinden öğrenilmeli.
def kalman_update(mu, var, observation, days, q, r):
    if min(var, days, q) < 0 or r <= 0:
        raise ValueError('invalid variance/time')
    prior_var = var + q * days
    if observation is None:
        return mu, prior_var
    k = prior_var / (prior_var + r)
    return mu + k * (observation-mu), (1-k) * prior_var
```

## 17.4 Mesafe ve kilo için kısmi havuzlama

Mesafe: spline/GAM (`population_curve + horse_random_curve`) ile ırk ve pist bazlı. Safkanın gözlenmiş mesafe aralığı dışındaki ekstrapolasyonu işaretle. İdeal mesafe tek kesin sayı değil; posterior aralık ve veri desteği. Kilo: `b_pop(ırk,pist,mesafe,sınıf) + b_horse`; kilo ile handikap ve yarış seçimi karıştığından koşullu ilişki, fizyolojik neden-sonuç olarak sunulmaz. Spline düzenlileştirme ve at etkisinin shrinkage miktarı zaman dışı doğrulama ile seçilir.

## 17.5 İdman ve kondisyon detayları

İdman hızını aynı pist, mesafe, çalışma türü, hipodrom ve tarih aralığında karşılaştır. En uzun split ortalaması gerçek her segment hızı değildir. `R/Ç/HÇ` anlamı resmi sözlükten doğrulansın. 7/14/30/60 gün yük ve eksiklik, son çalışma, benzer hazırlık deseni, idman verisinin kapsama oranı. DTW için sabit gün eksenine maskeli resampling, yarış öncesi pencere; başarılı ve başarısız geçmişten OOF özellik. Gözlenmeyen idman = dinlenme varsayma. Nabız/laktat olmadan gerçek kondisyon ölçümü iddiası yok.

## 17.6 Video, kronometrik ve raporlar

Kronometrik kaynak yarışa veya ata özgü olabilir; tekil at kimliği, işaret mesafesi ve birim doğrulanır. Video izinli dosya ise OpenCV + takip algoritması; kamera kesintisi, zoom, perspektif, kapalı görüntü, forma/at numarası çakışması için quality flag. Kamera piksel hızı fiziksel hız değildir; ölçü kalibrasyonu yoksa yalnız göreli sıra. Video model ağırlıkları ve eğitim verisi lisansı kontrol edilmeli. Yüz/kişisel kimlik çıkarma gerekmez. Komiser raporunda olay metni + sayfa/kanıt + at/race eşleşmesi + extractorVersion; düşük güvenli veri performansı otomatik düzeltmez. `UNKNOWN` olay yok demek değildir. PDF tablo/kopyalama hataları manuel doğrulama kuyruğuna düşer.

# BÖLÜM 18 — UZMAN MODELLER VE EĞİTİM

## 18.1 Mixture of Experts

Ana model tüm veriyle eğitilir; uzman adayları Arap/İngiliz, maiden/tecrübeli, handikap/açık/şartlı, kısa/orta/uzun mesafe, pist materyali, küçük/büyük saha, veri eksikliği. Her kombinasyona ayrı model açarak veri parçalama yapma. `w_m(ctx)=softmax(g_m(ctx)+log prior_m)`; kullanılabilir model maskesi, minimum örnek ve out-of-fold loss. Sınırlı örnek varsa ortak modele geri dön. Uzman katkısı held-out testte kanıtlanmalı.

## 18.2 CatBoost ve LightGBM referans uygulaması

Feature store yarış bazında gruplu, sıralı ve kesin cutoff ile hazırlanır. Winner hedefi (dead heat kuralına uygun) ayrı, finish rank hedefi ayrı. QuerySoftMax winner model için aday; YetiRank/LambdaRank sıralama için aday. Ham skor olasılık değil. Hyperparameter araması yalnız iç zaman fold'larında. Kategorik ID'ler geçmiş target leakage kontrolüyle veya daha güvenli tarihsel sayısal özetlerle temsil edilir. Feature listesi manifestte sabitlenir.

```python
# Örnek eğitim iskeleti. train/valid önceki bölümlerin as-of kurallarıyla hazırlanır.
from catboost import CatBoostRanker, Pool

def fit_ranker(train, valid, features, cat_features=()):
    def make_pool(frame):
        frame = frame.sort_values(['race_id','start_number'])
        return Pool(frame[list(features)], label=frame['winner_target'],
                    group_id=frame['race_id'].astype(str),
                    cat_features=list(cat_features))
    model = CatBoostRanker(loss_function='QuerySoftMax', iterations=600,
        depth=5, learning_rate=0.04, l2_leaf_reg=8, random_seed=42,
        verbose=False, thread_count=4)
    model.fit(make_pool(train), eval_set=make_pool(valid), early_stopping_rounds=60)
    return model
# Parametreler başlangıçtır, optimum olduğu iddia edilmez.
```

Fundamental model için `market` etiketli bütün alanlar feature allowlist dışında. Legacy puan, AGF türevleri, geçmiş ganyan da dahil kesin AGF/ganyan bağımsızlığı isteniyorsa tüm piyasa kökenli geçmiş özellikler de dışarıda. Market-aware model ayrı eğitim ve kalibrasyon, aynı cutoff. Piyasa kapanış verisi yalnız benchmark etiketi, erken tahmin girdisi olamaz. Piyasa farkı kârlılık garantisi değildir.

## 18.3 Modelleri birleştirirken

Her model yarış içinde normalize kazanma vektörü oluşturur; meta-model yalnız OOF tahminleri görür. Arithmetic mixture ve log-opinion-pool adayları karşılaştırılır. Kalibratör validation'da, final holdout'ta fit yapılmaz. `uniform`, HP-only, son form, v1, piyasa aynı zaman aralığında referans. Katkıyı değerlendirmek için veri ailelerini çıkararak ablation; aynı test setine tekrar tekrar bakıp eşik ayarlama yok. Feature importance/SHAP nedensel açıklama değildir.

# BÖLÜM 19 — ORTAK SIRALAMA DAĞILIMI VE TUTARLILIK

## 19.1 Matematiksel sözleşme

Birincilik, top-3, top-4 ve beklenen sıra aynı dağılımdan türetilir. Tüm aktif atlar kesin sıralanabiliyorsa `Σ_i pWin_i=1`, `Σ_i pTopK_i=min(K,N)`; her at için `pWin<=pTop3<=pTop4`. Tamamlamama veya resmi sıralama dışı atlar varsa `Σ pTopK = E[min(K,eligibleFinishers)]`; yarışın iptali ayrı outcome. Dead heat için winner target bölüştürülmüş veya resmi beraberlik politikasına göre ayrı; seçilen tanım ekranda açık. DNF ve DQ marjinalleri ayrı, eksik dereceler sansürlü. Fiziksel bitiriş simülasyonu resmi DQ kararı yerine geçmez.

## 19.2 Basit tutarlı baseline (Plackett–Luce)

Kalibre kazanma vektörü `p` → `z_i=log(p_i)` (pozitif floor ve renormalizasyon), Gumbel-max ile ortak sıra. Birincilik marjinali tam olarak p'dir; top-k örneklemeden türetilir. Bu varsayım IIA içerir; tempo etkileşimi için 19.3 challenger kullanılabilir. Monte Carlo gürültüsü modelin epistemik belirsizliği değildir.

```python
# Referans kod; yalnız tüm aktif safkanların strict ranking aldığı temel model.
import numpy as np

def pl_joint(p, n_draws=20000, seed=42):
    p = np.asarray(p, dtype=float)
    if p.ndim != 1 or len(p)==0 or not np.isfinite(p).all() or (p<0).any() or p.sum()<=0:
        raise ValueError('invalid probabilities')
    if n_draws < 1:
        raise ValueError('n_draws must be positive')
    p = np.maximum(p, 1e-12); p /= p.sum()
    rng = np.random.default_rng(seed)
    scores = np.log(p)[None,:] + rng.gumbel(size=(n_draws,len(p)))
    order = np.argsort(-scores, axis=1)
    ranks = np.argsort(order, axis=1)+1
    win = (ranks==1).mean(axis=0)
    top3 = (ranks<=3).mean(axis=0)
    top4 = (ranks<=4).mean(axis=0)
    assert np.isclose(win.sum(),1)
    assert np.isclose(top3.sum(),min(3,len(p)))
    assert np.isclose(top4.sum(),min(4,len(p)))
    assert np.all(win<=top3) and np.all(top3<=top4)
    return dict(win=win,top3=top3,top4=top4,mean_rank=ranks.mean(0),
                rank_quantiles=np.quantile(ranks,[.1,.9],axis=0),
                draws=order,analytic_win=p)
```

UI'da ortak marjinaller için aynı draws kullanılmalı. Analitik win ayrı alan ve MC örnekleme farkı olarak raporlanabilir. Seed ve N arşivlenir. 5.000 senaryoda en kötü binom SE yaklaşık 0.707 yüzde puan, 10.000'de 0.5 puan, 50.000'de 0.224 puan; 95% aralık için 1.96×SE yaklaşımı, gerçek güven aralığı değil sadece MC hatası. N adaptif, donanım sınırına göre parçalı Web Worker. Hata küçük diye model kesinleşmiş sayılmaz.

## 19.3 Ortak tempo senaryolu kalibre challenger

`q(s | context)` = yavaş/normal/sert tempo dağılımı, senaryo başına `p_i(s)=softmax((z_i+β_i·s)/T_s)`; önce senaryo sonra o senaryoya bağlı ortak sıra çek. Sonuç `p_i = Σ_s q_s p_i(s)`. Ortak pist ve tempo latent değişkenleri sayesinde sıralama bağımlılığı. Fit sırasında yarış düzeyinde mixture log-loss ve uygun kısmi sıralama likelihood; varsa kronometrik tempo etiketleriyle yardımcı kayıp. Kalibrasyon parametreleri mixture dağılımına birlikte uygulanır; top-k marjinalleri ayrı renormalize edilmez. Eğer gelişmiş model baseline'ı yenemezse PL baseline korunur. Alternatif correlated random utility / multivariate Student-t modeline geçiş de aynı test kriteriyle.

## 19.4 Belirsizlik ve 3D

Aleatoric (yarışın doğal değişkenliği), epistemic (model/parametre/veri belirsizliği), MC error ayrı. Epistemic için gün/hipodrom blok bootstrap modelleri veya posterior draws; her modelde aynı roster, ayrı seed; sonuç aralıklarını doğrulama üzerinde ölç. 3D motor yalnız ortak sıralamadan seçilen koşuyu canlandırır; gerçek derece regresyonu destekli değilse temsili hız/süre etiketle. Animasyon fizik motoru tahmin olasılıklarını değiştiremez. Gerçek pist geometrisi bulunursa sahne ölçeklenir, yoksa simülasyon pisti temsili.

# BÖLÜM 20 — GITHUB VE KÜTÜPHANE KAYNAK HARİTASI

## 20.1 TJK'ya özgü repolar (README incelemesi, 26.11.2026)

| Repo | İncelenen/önerilen alan | Sınır |
|---|---|---|
| https://github.com/bilaleren/tjk-api | README'de `getProgram`, `getResults`, `getDetailedProgram`, `getHippodromes`, `getHorseDetail`, `getJockeyChanges`, `getAgf` belgelenmiş | MIT; `authKey` gerekiyor. Anahtar temin edilmediyse kullanma. Ham API adreslerini tahmin etme. |
| https://github.com/fatihbozdag/Ganyan | README: `src/ganyan/scraper/` içinde `tjk_api.py`, `parser.py`, `backfill.py`, `external/`; `predictor/features.py`, `ml/`, `bayes/` | Yerel kodu çalıştırmadık. HTML ayrıştırma, veri modeli, OOF ve model manifesti tasarımı için referans. Lisans ve commit doğrula. Bahis/strateji bileşenlerini alma. |
| https://github.com/cagataygulten/horse-racing-prediction | `horse_racing_feature_manager.py`, `Horse_Racing_Regression_Predictions.ipynb` | MIT; README yalnız 12–18 Nisan 2021 demo veri kapsamını belirtiyor. Tam geçmiş arşiv yok. Hazır `models.pkl` ve exe'yi çalıştırma. |
| https://github.com/egeaydin/HorseRacingAPI | TJK kaynak adaptörü adayı | README/index görüldü; güncellik, lisans ve canlı şema test edilmedi. |
| https://github.com/SezerFidanci/TJK-API | PHP kaynak adaptörü adayı | README/index görüldü; canlı erişim test edilmedi. |
| https://github.com/senoldak/Ganyan1 | Arşiv/parser ve grup ranker tasarım referansı | İndeks görüldü; lisans, commit, veri kaynağı ve performans doğrulanmadı. |

Kaynak kod bağlantıları: https://github.com/bilaleren/tjk-api/tree/master/src ; https://github.com/bilaleren/tjk-api/blob/master/README.md ; https://github.com/fatihbozdag/Ganyan/blob/main/CLAUDE.md ; https://github.com/cagataygulten/horse-racing-prediction . Üçüncü tarafın README'deki başarı veya veri iddiasını doğrulanmış gerçek kabul etme. **Repo kodu aynen kopyalanmadı**; aşağıdaki örnekler özgün entegrasyon iskeletidir. Lisans yoksa kaynak kopyalama/dağıtma yok. Commit SHA, LICENSE, bağımlılık güvenliği ve veri kullanım hakları doğrulanmadan paket ekleme.

### Yetkili TJK Node.js adaptörü (sunucu tarafı, opsiyonel)

README kurulumu: `npm install tjk-api` (sürüm denetlenip lockfile ile sabitlenmeli). `TJK_AUTH_KEY` yalnız yetkili olarak alınmışsa kullanılır. API anahtarını tarayıcıya gönderme; servis kullanılabilirliği ve çağrı parametrelerini kurulu sürümün tipleriyle doğrula. Bu örnek canlı çağrılmadı.

```ts
import { TjkApi } from 'tjk-api';
export async function authorizedHorseDetails(horseId: string) {
  const authKey = process.env.TJK_AUTH_KEY;
  if (!authKey) return {status:'manual_only',data:null};
  const api = new TjkApi({authKey});
  // Kurulu sürümün id tipini kontrol et; raw response şema doğrulamasından geçmelidir.
  const response = await api.getHorseDetail({id:horseId});
  return {status:'candidate',data:response};
}
```

## 20.2 İstatistiksel modelleme ve altyapı referansları

| Amaç | Repo / doküman |
|---|---|
| CatBoost ranking | https://github.com/catboost/catboost · https://catboost.ai/docs/en/concepts/loss-functions-ranking |
| LightGBM ranker | https://github.com/microsoft/LightGBM · https://lightgbm.readthedocs.io/ |
| Plackett–Luce, ties | https://github.com/hturner/PlackettLuce · https://hturner.github.io/PlackettLuce/ |
| Bayesian model | https://github.com/pymc-devs/pymc |
| Olasılık değerlendirme | https://github.com/scikit-learn/scikit-learn · https://scikit-learn.org/stable/modules/calibration.html |
| Kalman | https://github.com/rlabbe/filterpy |
| HMM | https://github.com/hmmlearn/hmmlearn |
| Change point | https://github.com/deepcharles/ruptures |
| GAM | https://github.com/dswah/pyGAM |
| DTW | https://github.com/wannesm/dtaidistance |
| Online learning | https://github.com/online-ml/river |
| DuckDB | https://github.com/duckdb/duckdb |
| Polars | https://github.com/pola-rs/polars |
| Parquet | https://arrow.apache.org/docs/python/parquet.html |
| Optuna | https://github.com/optuna/optuna |
| SHAP | https://github.com/shap/shap |
| Numba | https://github.com/numba/numba |
| OpenCV | https://github.com/opencv/opencv |
| PDF extraction | https://github.com/pymupdf/PyMuPDF (lisans koşullarını özellikle incele) |
| API service | https://github.com/fastapi/fastapi |
| API HTTP client | https://github.com/encode/httpx |
| Parser | https://github.com/lxml/lxml |
| Geospatial | https://github.com/shapely/shapely · https://github.com/pyproj4/pyproj |
| TypeScript | https://github.com/microsoft/TypeScript |
| Web 3D | https://github.com/mrdoob/three.js |

Kütüphaneler alternatiflerdir, hepsi birden zorunlu değildir. Açık repo lisansı yarış verisi lisansı değildir. Paket sürümleri ortam uyumluluğu test edildikten sonra lockfile ile sabitlenir. Minimum Python bağımlılık seti: `numpy scipy pandas duckdb pyarrow scikit-learn catboost httpx pydantic fastapi uvicorn pytest`; opsiyoneller ayrı extras. Modern Windows CPU ile de çalışmalı, GPU zorunlu değil. Kurulumda otomatik dış script çalıştırma, bilinmeyen model dosyası yükleme yok.

# BÖLÜM 21 — VERİ KALİTESİ, BACKFILL VE ÖLÇÜM

## 21.1 Arşiv oluşturma

1. Önce izinli 7–30 günlük gerçek örnek: program, sonuç, at, idman, rapor ve kronometrik şemaları doğrula; kapsam matrisi oluştur.
2. 12 ay, sonra 36–60 ay izinli CSV/JSON arşivi. Gün+şehir+kaynak tekil çekim, hash ile dedup, checkpoint ve yeniden başlama. Eksik tarihler kuyrukta, izin engelleri durdurulur. Sadece veri gerçekten mevcutsa 5 yıl denir.
3. `raw/`, `normalized/`, `features/`, `models/`, `predictions/`, `reports/` katmanları. Parquet yıl/ay/hipodrom bölümlü, DuckDB view; küçük tarayıcı cache. Raw değişmeden saklanır. Yeni parser geçmiş raw üzerinde yeniden çalıştırılabilir.
4. Veri kapsama raporu: yarış sayısı, aktif at sayısı, resmi sonuç eşleşme oranı, bireysel split oranı, rapor kapsamı, gerçek geçmiş program oranı, timestamp evidence oranı, ırk/pist/mesafe/sınıf dağılımı.
5. Minimum model eğitimi eşikleri: örnek başlangıç hedefleri 800 koşu baseline, 300 test koşusu aday kıyası; bunlar yeterlilik kanıtı değil. Güven aralıkları, segment kapsamı ve model öğrenme eğrisi ile karar ver.

## 21.2 Doğrulama planı

Zaman sıralı 24 ay train, 3 ay calibration/validation, 1 ay test başlangıç önerisi; ayrı iç fold hiperparametre seçimi, son dönem untouched lockbox. Tüm atları raceId ile aynı foldda tut. Gün/hipodrom blok bootstrap ve paired loss farkı. Race log-loss ana hedef, Brier, winner top-k coverage, rank loss, top-k event Brier/ECE, completion calibration; N, güven aralığı ve zaman cutoff ayrı raporlanır. Dead heat / DNF politikasına göre metrik. Segmentlerde örnek sayısı azsa 'yetersiz'.

Baseline kıyasları aynı yarış ve cutoff'ta: uniform, HP, v1, piyasa (varsa), conditional logit, PL, CatBoost, ensemble. Sadece verisi tam yarışları seçip başarı şişirme; tüm evren ve ortak kapsama ayrı. `delta=loss_champion-loss_challenger` pozitif iyileşme; paired CI, segment bozulması, kalibrasyon ve latency ölçülür. Performansı kötüleşen aday otomatik yayımlanmaz. Veri kayması ve kalibrasyon sapması alarmı; model rollback.

```python
import numpy as np

def race_metrics(p, y):
    p=np.asarray(p,float); y=np.asarray(y,float)
    if p.shape!=y.shape or not np.isfinite(p).all() or not np.isfinite(y).all():
        raise ValueError('invalid arrays')
    if (p<0).any() or (y<0).any() or not np.isclose(p.sum(),1) or not np.isclose(y.sum(),1):
        raise ValueError('race probability/target mass must be one')
    return {'logloss':float(-np.sum(y*np.log(np.maximum(p,1e-15)))),
            'brier':float(np.sum((p-y)**2))}
```

## 21.3 Veri güven puanı

Güven puanı yüzde isabet değildir. Kalite A–E kaynak kanıtı, timestamp, coverage, şema, kimlik çözümleme, güncellik bileşenleri ayrı. Bir yarışta veri kaybı yüzünden tüm uzmanlara aynı ceza uygulanmaz. Kalite score'u öğrenilen hata ile doğrulanır. Kalite düşükse uyarı, model maskesi, aralık; sahte doldurma yok. Tahmin oluşturulamıyorsa `INSUFFICIENT_DATA`.

# BÖLÜM 22 — V3 API, UI VE MODÜL EKLERİ

API örnek yolları (kendi uygulaman, TJK adresi değildir): `GET /v3/providers/status`, `GET /v3/races?date=...`, `GET /v3/races/{raceId}/data-quality`, `POST /v3/research/predict`, `GET /v3/predictions/{snapshotId}`, `GET /v3/models/manifest`, `GET /v3/evaluation?cutoff=...`, `POST /v3/import/official-file`. Pydantic/Zod şema, UTC, erişim kontrolü, endpoint timeout ve isteğe bağlı asenkron job. Tahmin request'i bir kere oluşur, kullanıcı sayfayı yenileyince aynı cutoff/idempotency key ile yeni geçmiş tahmin uydurulmaz.

Önerilen modül ekleri:
```
src/data_engine/{entrySnapshots,trackReports,trackGeometry,advancedWeather,sourceDiscovery,authorizedTjkAdapter}.ts
src/feature_engine/{collateralForm,weightSensitivity,changePoint,stableState,completion,coverage,pointInTime}.ts
src/prediction_engine/{jointRanking,mixtureExperts,modelManifest,calibrationV3}.ts
src/learning_engine/{dataAudit,ablation,blockedBootstrap,lockbox,leakageTests}.ts
backend/{ingest,feature_store,train,evaluate,api}/
tests/{fixtures,provider_contracts,asof,probability_properties,security,migration}/
```

UI: mevcut bülten ve 3D ekranları korunur. Safkan satırında orijinal program numarası, kalibre birincilik/top3/top4, tahmini sıra aralığı, veri kalitesi ve eksik kaynak. Detayda gözlenen/istatistiksel tahmin ayrımı, pist materyali, rakip güç grafiği, idman trendi, komiser olayı kanıtı, kaynak/tarih, model anlaşmazlığı. Geçmiş tahmin ekranı canlı vs reconstructed filtreli. Bir atın verisi eskiyse görünür. Tahmin sonucu verilmemişse boş kalır, başarısız sağlayıcıdan uydurma oran üretilmez. Kullanıcının seçtiği yarış ve tarih değişmez. Model karşılaştırma ekranı gerçek out-of-sample sonuçlara dayanır.

# BÖLÜM 23 — TEST KATALOĞU VE UYGULAMA KABUL KRİTERLERİ

- Provider: boş/HTML hata/bozuk JSON/CSV/charset, tarih kayması, redirect, 401/403/429, schema drift, duplicate horse, duplicate race, iki farklı raceCode, pagination, timeout. Permission blocked => request durmalı. API key client bundle ve log'da yok.
- Timestamp: sonradan gelen HP, komiser raporu, kapanış AGF, gelecekteki pist koşusu, ileri tarihli idman, revision, archive reconstruction, Single Runs initialization ile yayın zamanı ayrımı. Testte özellikle gelecekteki kaydı değiştir; geçmiş tahmin bit düzeyinde aynı kalmalı.
- Probability: tek at, 2/3/4/20 at, equal scores, extreme logits, NaN, scratched runner, dead heat, DNF, DQ, cancelled race, all missing, unknown style. Strict ranking için sum win=1, sum topK=min(k,n); monotonicity; rank bounds. Diğer outcome'larda doğru ayrı sözleşme.
- Fundamental: AGF/GANYAN/Legacy ve piyasa türevi bütün alanlar değiştirildiğinde fundamental tahmin değişmemeli. Market-aware değişebilir. Kod allowlist testi.
- Monte Carlo: sabit seed aynı çıktı, farklı seed farkı istatistiksel sınırda; analytic PL win ile MC karşılaştırma; tempo uzmanı baseline ile OOF kıyas. Sıralama marjinallerini bağımsız kalibre etme.
- Migration: IndexedDB eski tahminler ve Firestore kullanıcı ayarları kaybolmaz; snapshot update/delete reddedilir; `startNumber` değişmez; yeni deklare yeni snapshot oluşturur.
- Validation: test fold'un sonucu model fit, normalize, encoding, feature ranking, calibration ve gating aşamasına giremez. Day-block paired bootstrap. Model manifest hash. Test edilen/edilmeyen bütün özellikler raporlanır.
- Performans: gerçek hedef donanımda ölç; eski 300ms hedefi garanti değil. UI donmamalı, Web Worker iptal edilebilir, CPU/RAM sınırı. 3D kapalıyken analiz motoru bağımsız çalışır.

**Yayın kapısı:** veri sağlayıcı ve timestamp testleri geçmeden model eğitimi üretim moduna alınmaz. Kalibrasyon ve holdout kıyası başarısızsa `research_only`. Başarıyı yüzde uydurarak gösterme.

# BÖLÜM 24 — SON UYGULAMA EMRİ / FAZLAR

Bu promptu alan kod geliştirme ajanı önce mevcut repo dosyalarını ve gerçek veri fixture'larını incele. Mevcut özellikleri silme, v3'ü feature flag ile paralel ekle. Kullanıcı arayüzü Türkçe, kod İngilizce, test ve config sürümlü. Aşağıdaki her faz sonunda gerçek değişiklik listesi, geçen/kalan test, veri kapsamı, engelleri raporla.

| Faz | Teslimat |
|---|---|
| F0 | Mevcut repo envanteri, schema fixtures, yetki/lisans, source registry, as-of + immutable snapshots |
| F1 | CSV/JSON resmi arşiv, kimlik eşleme, dedup, kalite raporu, 7–30 gün pilot; izinliyse genişlet |
| F2 | Nedensel pist varyantı, hız figürü, rakip rating, HP/kilo/form baseline, conditional logit |
| F3 | Tutarlı PL ortak sıralama, kalibrasyon, walk-forward, model baseline kıyası |
| F4 | Kronometrik, komiser, kayıt/deklare, pist bakım, meteoroloji ve geometri sağlayıcıları; unavailable modüller kapalı |
| F5 | Collateral form, change point, kilo/mesafe spline, idman, jokey/antrenör/soy, feature ablation |
| F6 | CatBoost/LightGBM challenger, mixture of experts, tempo mixture, completion/ties, belirsizlik |
| F7 | UI, 3D köprüsü, açıklama paneli, model registry, drift, rollback, performans ve güvenlik |
| F8 | Yalnız izinli video verisi varsa araştırma modülü; doğrulanmadıkça production kapalı |

**Nihai teslim:** çalışan repo değişiklikleri, örnek config (gizli anahtar yok), veri sağlayıcı registry, şema/SQL migrations, reproducible training, model manifest, gerçek kaynak fixture'ları, unit/integration/property tests, ölçülmüş backtest ve eksik veri raporu. Gerçek veri yoksa yalnız kod iskeleti ve test fixture'ları; sentetik fixture gerçek tahmin olarak sunulmaz. Tasarımın hedefi iyi kalibre, denetlenebilir yarış tahmini. Kazanç, isabet veya başarı garantisi yok.

## Kaynak ve doğrulama notu

Bu metin, kullanıcının `TJK_Race_Intelligence_2.0_Mega_Master_Prompt.md` dosyası (Bölüm 0–14) ve önceki V1 tasarımından geliştirilmiştir. Bölüm 15–24 yeni önerilerdir. 26.11.2026 web incelemesinde TJK indekslenmiş resmi sonuç sayfaları, deklare, site haritası, pist bakım ve pist bilgileri; `bilaleren/tjk-api`, `fatihbozdag/Ganyan`, `cagataygulten/horse-racing-prediction` README'leri; Open-Meteo Single Runs, Historical Forecast ve OpenAPI şemaları; CatBoost ranking dokümantasyonu ve PlackettLuce repo bilgisi görülmüştür. TJK doğrudan erişimi robots kısıtlaması nedeniyle denenemedi. Yeni kod örnekleri mevcut uygulamaya bağlanmadı; veri çekme, model eğitimi ve gerçek backtest yapılmadı. Tüm sayısal eşik ve hiperparametreler başlangıç hipotezidir. Gerçek veri/izin/yeterli örnek bulunmadıkça ilgili modül kapalı kalır.

---
# BÖLÜM 25 — V4 BAĞLAYICI VERİ VE MODEL SÖZLEŞMESİ

Bu bölüm ve 26–34. bölümler, önceki bölümlerdeki genel önerileri somutlaştırır; çelişki varsa V4 sözleşmesi geçerlidir. Görev: mevcut TJK uygulamasını yeniden yazıp fonksiyon kaybettirmek değil, mevcut bülten/sonuç/arşiv/3D ekranları ile uyumlu, test edilebilir V4 motoru geliştirmek. V1/V2 puanları yalnız baseline ve eski görünüm; hiçbir sabit bonus modelin zorunlu girdisi değildir. Arap/İngiliz ayrımı her kayıt, model, kalibrasyon ve raporda saklanır. Modeli yarış sıralaması araştırması için kullan; otomatik bahis işlemi, abonelik satın alma, gerçek para bağlantısı yok. Eski Altılı/Ganyan ekranlarını bozmadan analitik ve eğitim amaçlı olasılık gösterimiyle sınırla.

## 25.1 Ücretsiz öncelikli çalışma modları

- `FREE_OFFICIAL`: TJK izinli JSON/HTML/CSV, kullanıcı dosyaları; meteoroloji ve geometri lisans/limit uygunsa. Varsayılan.
- `LICENSED_ENRICHMENT`: UAT/PedigreeAll ve diğer yetkili servisler yalnız kullanıcı açıkça etkinleştirmiş, sözleşme ve anahtar sağlamışsa. Otomatik ücretli geçiş yok.
- `OFFLINE_REPLAY`: Yerel doğrulanmış arşiv; dış bağlantı gerektirmez.
- `SANDBOX_TEST`: Mock yanıtlar yalnız test deposunda; gerçek arşiv, eğitim, UI canlı moduna hiçbir şekilde karışmaz.

## 25.2 Kaynakların kanıt durumu

26.11.2026 incelemesi: TJK sonuç sayfalarında CSV, kronometrik ve komiser ekleri arama indeksinde görülüyor; doğrudan web erişimi engellendi. e-Bayi URL'leri kullanıcının çalışan mimarisinden devralındı, bu oturumda test edilmedi. UAT resmi platform sayfası ve `horse`/`pedigree` sandbox JSON yanıtları açıldı; üretim API yolları, kimlik doğrulama başlığı, lisans ayrıntıları, gerçek veri kapsamı test edilmedi. PedigreeAll web servis sayfası görüldü; ücretsiz üretim API'si doğrulanmadı. LightGBM, XGBoost, PlackettLuce ve Open-Meteo referans belgeleri incelendi. Önceki kaynak envanteri (15 ve 20) ayrıca korunur. Kaynak iddiaları bağımsız performans veya arşiv doğrulaması sayılmaz.

# BÖLÜM 26 — UAT RACING + PEDIGREEALL İZİNLİ VERİ ENTEGRASYONU

## 26.1 UAT veri kataloğu ve bağlantılar

| Kaynak | URL | Durum |
|---|---|---|
| Türkçe API platformu | https://uatracing.com/api-platform.html | Resmi sayfa açıldı |
| İngilizce platform | https://uatracing.com/en/api-platform.html | Sağlayıcı bağlantısı; üretim yolları aboneliğe bağlı |
| At demo | https://uatracing.com/api/public/sandbox/demo?type=horse | JSON açıldı, sandbox=true |
| Soy demo | https://uatracing.com/api/public/sandbox/demo?type=pedigree | JSON açıldı, sandbox=true |
| Program demo | https://uatracing.com/api/public/sandbox/demo?type=racecard | Belgelenmiş, bu oturumda çağrılmadı |
| Arap demo | https://uatracing.com/api/public/sandbox/demo?type=arabian | Belgelenmiş, bu oturumda çağrılmadı |
| Sonuç demo | https://uatracing.com/api/public/sandbox/demo?type=results | Belgelenmiş, bu oturumda çağrılmadı |
| AI demo | https://uatracing.com/api/public/sandbox/demo?type=ai_prediction | Belgelenmiş; eğitim etiketi değildir |
| PedigreeAll İngiliz | https://www.pedigreeall.com/Pedigree-Web-Service.aspx | Resmi servis tanıtımı, üretim erişimi sözleşmeye bağlı |
| Arabian PedigreeAll | https://www.arabianpedigreeall.com/ | Aday kaynak; erişim ve lisans doğrulanmalı |

UAT sayfasında yarış sonuçları, at profili, soy kimliği (GHN), Arap arşivi, uluslararası yarışlar ve bazı paketlerde canlı oran/değişiklik, webhook gibi imkanlar tanıtılıyor. Başlangıç yılı ve Arap arşiv süresi aynı sayfanın farklı yerlerinde tutarsız (1970/1989, 38/56 yıl). Sağlayıcıdan yıllara/hipodromlara/ırklara göre coverage manifesti, geçmiş program ve snapshot zamanları, kronometrik/idman kapsamı, revizyon geçmişi ve model eğitimi/saklama hakkı talep et. Sayfadaki aylık plan değerleri araştırma tarihi itibarıyla 49/149/399 USD ve 10k/75k/500k çağrı; satın alma önerisi veya sabit uygulama ayarı değildir. Önce resmi ücretsiz arşivin yeterliliğini ölç. Üretim URL'si, `/horses/profile`, `/horses/pedigree`, `/arabian/profile`, `X-Api-Key` gibi kullanıcı örneğindeki yollar ve başlıklar doğrulanmadığından gerçek kabul edilmez. Ücretli servis varsayılan kapalı.

## 26.2 Güvenli sunucu yapılandırması

```dotenv
# .env.example — değerler gerçek resmi sözleşmeden alınır. Boş bırakılabilir.
UAT_ENABLED=false
UAT_BASE_URL=
UAT_ALLOWED_HOST=
UAT_API_KEY=
UAT_AUTH_HEADER=
UAT_AUTH_PREFIX=
UAT_MONTHLY_LIMIT=0
PEDIGREEALL_ENABLED=false
PEDIGREEALL_BASE_URL=
PEDIGREEALL_API_KEY=
TJK_AUTH_KEY=
ALLOW_PAID_PROVIDERS=false
```

`provider_contracts.json` dosyasına gerçek üretim dokümanından alınmış operation -> path, method, query schema, response schema, auth, pagination, license, version eklenir. Sağlayıcı baz URL ve host allowlist sabit deployment config; kullanıcının URL girişiyle istek yapılmaz. Bir operation belgelenmemişse `UNCONFIGURED`. Anahtar hiçbir zaman istemci bundle, URL, Cloudflare proxy veya log'a girmez. Aşağıdaki özgün Python iskeleti yalnız doğrulanmış GET sözleşmesi için kullanılabilir; gerçek endpoint uydurmaz. Lisans gerektiriyorsa ham payload saklama süresi ve çıktı hakları uygulanır.

```python
import os
from urllib.parse import urlsplit
import httpx

class LicensedProvider:
    def __init__(self, config, operations, schema_validators):
        self.config = config
        self.operations = operations  # trusted deployment config, not client input
        self.validators = schema_validators

    def get(self, operation, params):
        c = self.config
        if not c.get('enabled') or os.getenv('ALLOW_PAID_PROVIDERS') != 'true':
            raise RuntimeError('PROVIDER_DISABLED')
        if operation not in self.operations or operation not in self.validators:
            raise ValueError('UNCONFIGURED_OPERATION')
        spec = self.operations[operation]
        path = spec['path']
        base = c['base_url'].rstrip('/')
        parsed = urlsplit(base)
        if (parsed.scheme != 'https' or parsed.hostname != c['allowed_host']
            or parsed.username or parsed.password or parsed.query or parsed.fragment
            or parsed.port not in (None,443)):
            raise ValueError('UNTRUSTED_BASE_URL')
        if (not path.startswith('/') or path.startswith('//') or
            any(x in path for x in ('..','\\','?','#','%')) or spec['method'] != 'GET'):
            raise ValueError('INVALID_PATH')
        if set(params) - set(spec['allowed_params']):
            raise ValueError('INVALID_PARAMETERS')
        secret = os.environ[c['key_env']]
        headers = {'Accept':'application/json', c['auth_header']: c.get('auth_prefix','') + secret}
        # Acquire quota token atomically before calling; release only per contract.
        with httpx.Client(timeout=15, follow_redirects=False, trust_env=False) as client:
            response = client.get(base + path, params=params, headers=headers)
        if response.status_code != 200:
            raise RuntimeError(f'PROVIDER_HTTP_{response.status_code}')
        payload = response.json()
        if not isinstance(payload, dict) or payload.get('sandbox') is True:
            raise ValueError('NON_PRODUCTION_PAYLOAD')
        nested = payload.get('data')
        if isinstance(nested, dict) and nested.get('sandbox') is True:
            raise ValueError('SANDBOX_REJECTED')
        # Validate identity, timestamps, provenance and schema. Fail closed.
        return self.validators[operation](payload)
```

Bu örneğe production'da egress allowlist, DNS/IP güvenliği, response byte sınırı, schema, rate limiter ve quota rezervasyonu eklenmeden erişim açma. 401/403'te dur; 429'da `Retry-After` ve kota politikasını uygula. UAT veri yolu doğrulanana kadar yalnız manuel izinli CSV/JSON import veya test modu.

## 26.3 Sandbox test aracı (gerçek tahmine asla giriş yapmaz)

```python
import httpx

def inspect_uat_demo(kind):
    if kind not in {'horse','pedigree','racecard','arabian','results'}:
        raise ValueError('unsupported demo type')
    url='https://uatracing.com/api/public/sandbox/demo'
    with httpx.Client(timeout=15, follow_redirects=False) as c:
        r=c.get(url, params={'type':kind}); r.raise_for_status()
        obj=r.json()
    return {'environment':'SANDBOX_TEST','trainable':False,
            'schema_keys':list(obj) if isinstance(obj,dict) else [],
            'sandbox_flag':obj.get('sandbox') if isinstance(obj,dict) else None}
```

## 26.4 Kanonik safkan eşleştirme: TJK ID ↔ GHN ↔ dış ID

- Aynı TJK ID yalnız TJK namespace içinde benzersiz kabul edilir. `startNumber` yalnız yarış giriş kimliğidir, at kimliği değil.
- GHN gerçek dış kimlik alanı olarak tutulur; at adı asla GHN yerine gönderilmez. `YAS` doğum yılı değildir.
- Aday eşleme: ırk, gerçek doğum yılı, ülke, cinsiyet, anne/baba kimliği ve kayıt adı; eşleşmeyen ırk kesin veto. İsim normalizasyonu Türkçe İ/I, aksan, ülke eki ve whitespace için yalnız aday bulma; manuel onay gerekebilir.
- Atın adı benzer diye birleştirme. Üçüncü taraf alanları `external_facts` içinde alan bazlı provenance ile sakla, TJK `startNumber`, yarış kodu, resmi sonuç ve koşmaz bilgisini ezme.
- UAT kariyer özetleri bugüne ait olabilir; geçmiş yarış tahminine sokulmaz. Tarihli ham geçmiş koşular ve gerçek yayımlanma kanıtı varsa retrospektif özellik türet.
- Soy win-rate eksikse null; %50 gibi uydurma default yok. Modelin öğrenilmiş önseli ve belirsizlik ayrı.

```sql
CREATE TABLE IF NOT EXISTS external_identity_map (
  provider VARCHAR NOT NULL,
  external_id VARCHAR NOT NULL,
  canonical_horse_id VARCHAR NOT NULL,
  breed VARCHAR NOT NULL,
  match_status VARCHAR NOT NULL CHECK(match_status IN ('VERIFIED','CANDIDATE','REJECTED')),
  evidence_json JSON NOT NULL,
  verified_at TIMESTAMPTZ,
  PRIMARY KEY(provider,external_id)
);
```

## 26.5 Veri maliyeti / kapsama raporu

Kalıcı soy cache, kaynak revizyonu ve lisans TTL; yarış sonucu gün/hipodrom bazında tek istek, her ata aynı gün arşivini tekrar indirme. Kota yönetimi tenant bazında atomik. `remaining`, `reserved`, `used`, `reset_at`, HTTP hata sayısı, coverage alan bazında. Ücretli kaynak kapalıyken ücretsiz özellikler çalışır; dış ID eksikliği bütün atı silmez. Lisanslı veri katkısını aynı cutoff/yarış evreni üzerinde TJK-only vs TJK+external ablation ile ölç. Gerçek test verisi olmadan ek verinin performansı iyileştirdiğini iddia etme.

# BÖLÜM 27 — YENİ VERİ AİLELERİ VE TOPLAMA MATRİSİ

| Veri | Birincil yol | Alternatif / çözüm | As-of riski |
|---|---|---|---|
| Yarış öncesi program, değişiklik, kilo | TJK program, deklare/kayıt | İzinli tarihli CSV; yerel snapshot | Son programın geçmişe yazılması |
| Koşu sonucu, fark, geç çıkış | TJK resmi sonuç CSV/JSON | İzinli HTML, düzeltme revizyonu | Sonuç bilgisi hedef koşuya sızar |
| Bireysel ara dereceler | Kronometrik gerçek ek bağlantı | İzinli video ve elle işaretleme | Yayın zamanı ve at/yarış kapsamı |
| Jokey/antrenör değişimleri | TJK deklare ve değişiklik kayıtları | Yetkili tjk-api adaptörü, lisanslı UAT | Güncel istatistik geçmişe taşınır |
| Sağlık/yarış olayı | Komiser raporu ve disiplin | Manuel doğrulanmış rapor | Olayın raporlanma zamanı |
| Pist yüzeyi ve sulama | TJK pist raporları | Meteorolojik proxy, belirsizlik | Gün sonu raporu yarış öncesine sızar |
| Soy ve kardeşler | TJK orijin/yetiştiricilik | Yetkili UAT/PedigreeAll | Gelecekteki yavru sonuçları |
| Gerçek vücut ağırlığı | Resmi yayımlanmış ölçüm varsa | Yoksa null; taşınan kilo ayrı | Tahmini fizyolojik veri |
| Yarış başı/sonu rüzgar | Open-Meteo model çalıştırması | İzinli istasyon verisi | Sonradan düzeltilmiş tahmin |
| Pist geometry/rail | TJK hipodrom planı | OSM/Overpass izinli geometri | Pist revizyonu, ölçüm hatası |
| At seyahat süresi | Resmi sevk bilgisi varsa | Yalnız hipodrom değişimi proxy | Gerçek yolculuk bilinmiyor |
| Piyasa snapshot | Aynı havuz tarihli TJK verisi | Lisanslı servis, bugünden arşiv | Kapanış oranı geçmiş tahmine sızar |

İlave kaynak adayları (erişim/lisans/uygunluk test edilmeden kapalı): https://www.mgm.gov.tr/ (meteoroloji resmi kurumu, açık üretim API varsayma), https://cds.climate.copernicus.eu/ (ERA5 tarihsel yeniden analiz; gerçekleşen geçmiş hava araştırması, yarış öncesi tahmin yerine kullanma), https://www.ifhaonline.org/ (uluslararası yarış/ırk ve sınıflandırma referansları), https://www.waho.org/ (Arap atı kayıt otoriteleri referansı; toplu yarış API'si varsayma). Bu kaynakların hepsi ücretsiz API değildir. Veri gerçekten mevcut değilse yeni modül açılmaz.

# BÖLÜM 28 — V4 ÖZELLİK MÜHENDİSLİĞİ: 12 AİLE

Her aile ham gözlem, türetilmiş özellik, zaman cutoff, missing mask, örnek sayısı ve belirsizlik taşır. Özellik sayısı bir hedef değildir; 40–90 başlangıç adayının katkısı ölçülür, gereksiz özellikler çıkarılır.

1. **True Speed:** zaman regresyonu, log-time/distance splines, pist varyantı, aynı pist robust medyan/MAD, finish-time quantiles, residual class; sabit yüzey çarpanı yok.
2. **Class:** dinamik rakip rating, alan ortalaması/medyan/üst kuyruk rating, eski-yeni sınıf farkı, yarış sınıfı taksonomisi (Şartlı, Handikap, Maiden, KV, G sınıfı), rakiplerin göreli seviyesi; ilan edilen ödül zaman/enflasyon ve sınıf değişimine duyarlı.
3. **Form Cycle:** EWMA farklı yarı ömürler, Theil–Sen eğim, değişim noktası, performans oynaklığı, form zirvesinden uzaklık, iyileşme ihtimali; yaş ve ırk etkileşimi.
4. **Fitness:** idman hızı koşula göre normalize, zaman aralığı, yük ve toparlanma iki zaman sabiti, son 7/14/30/90 gün, idman eksikliği ayrı; kondisyon biyolojik ölçüm değil.
5. **Surface:** hipodrom+zemin+materyal, nem/sertlik, pist değişimi, yağış ve kuruma, günlük causal variant, zemin transferi; yetersiz örnekte partial pooling.
6. **Distance:** spline/GAM ve ırk önseli, önceki mesafeler ve koşu karakteri, mesafe değişimi, uzun/kısa yarış grupları, belirsizlik.
7. **Pedigree:** sire/dam/damsire, öz/yarı kardeş, ebeveyn yavru istatistikleri, örnek sayısı, age/surface/distance etkileşimleri; sonradan gelen yavru yarışları yok; kalıtımsal nedensellik iddiası yok.
8. **Pace:** gerçek sectional/ara konumdan stil dağılımı, start güvenilirliği, tempo baskısı, hız kaybı, erken/orta/geç hız, rekabet; veri yoksa UNKNOWN.
9. **Connections:** jokey/antrenör residual performansı, güncellik ve shrinkage, jockey-switch, apranti kilo etkisi, at-jokey eşleşmesi; güçlü at seçme yanlılığı kontrolü.
10. **Collateral Form:** önceki rakiplerin hedef cutoff'tan önceki sonraki yarışları, zaman ağırlıklı rating değişimi, graph coverage, H2H şart farkları. Aynı rakipleri çift sayma.
11. **Market Research:** piyasa içermeyen model tamamen ayrı. Market-aware'de yalnız aynı pool ve aynı cutoff snapshot'ı, değişim ve veri yaşı; AGF1/2 oranlarını zaman trendi sayma. Normalize piyasa karşılaştırması gerçek kazanma olasılığı veya getiri değildir.
12. **Outcome Risk:** gerçek DNF/DQ, geç çıkış, komiser olayları, missingness; ayrı completion modeli ve resmi/fiziksel sıralama ayrımı. Sağlık tanısı veya sakatlanma tahmini gibi sunma.

Özelliklerin `as_of` join'i ve kaynak kalite maskesi olmadan hiçbir öğrenme başlamaz. Hipodrom veya at ismi one-hot ezberlemeye dönüşürse time OOF ve cold-start segmentinde saptanmalı. Arap/İngiliz için ayrı veri şeması değil ortak şema + breed partition + tür önseli. Örnek azsa partial pooling, kalibrasyon yetersizse research-only.

# BÖLÜM 29 — LAMBDAMART, CATBOOST, XGBOOST VE HİYERARŞİK PL

## 29.1 Model adayları (gerçek dokümantasyon)

| Motor | Objective | Link |
|---|---|---|
| LightGBM | `lambdarank`, `rank_xendcg` | https://lightgbm.readthedocs.io/en/latest/Parameters.html · https://github.com/microsoft/LightGBM |
| XGBoost | `rank:ndcg` | https://xgboost.readthedocs.io/en/stable/tutorials/learning_to_rank.html · https://github.com/dmlc/xgboost |
| CatBoost | `YetiRank`, `QuerySoftMax` (ayrı aday) | https://catboost.ai/docs/en/concepts/loss-functions-ranking · https://github.com/catboost/catboost |
| PlackettLuce | ties / partial rankings | https://hturner.github.io/PlackettLuce/articles/Overview.html · https://github.com/hturner/PlackettLuce |
| Bayesian | PyMC / Stan | https://www.pymc.io/ · https://mc-stan.org/ · https://github.com/pymc-devs/pymc |
| Calibration | SciPy / scikit-learn | https://docs.scipy.org/doc/scipy/reference/optimize.html · https://scikit-learn.org/stable/modules/calibration.html |

LambdaRank bir sıralama yaklaşımı, LambdaMART ağaçlarla öğrenen türevi. NDCG iyi olsa da kazanma olasılığı doğrulanmış değildir. XGBoost `qid`, LightGBM grup uzunlukları, CatBoost `group_id` kullanır. Her yarış tek grup ve tek fold; feature leakage yok. Hedef `relevance=max(0,5-official_rank)` gibi başlangıç adayları ile winner-only hedefi ayrı deney. Eksik/DNF/DQ/ties rank training politikası ayrı; sayısal bitiriş uydurma. Aşağıdaki kod yalnız eksiksiz strict ranking araştırma fold'u içindir; tüm evren için completion ve ayrı değerlendirme gerekir.

```python
import numpy as np

def prepare_rank_frame(frame, features):
    # Input must already be a point-in-time, one-cutoff-per-race dataset.
    required={'race_id','horse_id','official_rank','breed','race_date'}
    if not required.issubset(frame.columns):
        raise ValueError('missing rank schema')
    d=frame.sort_values(['race_id','horse_id'],kind='stable').copy()
    if d.duplicated(['race_id','horse_id']).any():
        raise ValueError('duplicate runners')
    for _, g in d.groupby('race_id',sort=False):
        r=g.official_rank.to_numpy(float)
        if len(set(g.breed)) != 1 or not np.isfinite(r).all() or not np.array_equal(np.sort(r),np.arange(1,len(r)+1)):
            raise ValueError('strict ranking only; use separate outcome policy')
    qid=d.groupby('race_id',sort=False).ngroup().to_numpy()
    groups=d.groupby('race_id',sort=False).size().to_numpy()
    y=np.maximum(0,5-d.official_rank.to_numpy(dtype=int))
    return d[features], y, groups, qid

def train_rank_candidates(train, valid, features):
    from lightgbm import LGBMRanker, early_stopping
    from xgboost import XGBRanker
    X,y,g,q=prepare_rank_frame(train,features)
    V,vy,vg,vq=prepare_rank_frame(valid,features)
    # Separate chronological folds, disjoint race_id. Numeric encoded features fitted on train only.
    assert set(train.race_id).isdisjoint(valid.race_id)
    assert train.race_date.max() < valid.race_date.min()
    lgb=LGBMRanker(objective='lambdarank',n_estimators=400,
                   learning_rate=.04,num_leaves=15,random_state=42,n_jobs=2)
    lgb.fit(X,y,group=g,eval_set=[(V,vy)],eval_group=[vg],
            eval_at=(1,3,4),callbacks=[early_stopping(30,verbose=False)])
    xgb=XGBRanker(objective='rank:ndcg',n_estimators=400,
                  learning_rate=.04,max_depth=4,tree_method='hist',
                  eval_metric='ndcg@4',early_stopping_rounds=30,n_jobs=2,random_state=42)
    xgb.fit(X,y,qid=q,eval_set=[(V,vy)],eval_qid=[vq],verbose=False)
    return {'lgbm':lgb,'xgboost':xgb}
```

Train/validation örneği model sürümü ve paket sürümünü sabitlemeden production olmaz. Valid hyperparametre seçimi içindir; ayrı calibration, OOF stacking ve untouched test kullan. `features` allowlist'i source family bazında denetlenir, target ve kimlik sızıntısı engellenir. Modeller aynı girdiden benzer hata yapabilir: korelasyonlu ensemble'ı sırf çok model olduğu için büyütme.

## 29.2 Hierarchical Bayesian Plackett–Luce

Safkan utility `u_ir = x_ir beta_b + a_horse(t) + a_jockey + a_trainer + interaction(breed,surface,distance) + pace_beta_i*s_r`. `beta_b ~ Normal(beta_global, tau_b)` gibi shrinkage; atın latent state'i random walk, zaman farkına göre innovation variance. Yarış içi tüm atlara aynı eklenen intercept iptal olur; tanımlanabilirlik için merkezleme ve düzenli prior. Düşük veri alanında ortak prior; ırklar karıştırılmaz. Tam/kısmi gözlenmiş strict prefix `π[1:k]` için:

`log P(π | u) = Σ_{j=1..k} [u_{π_j} - logsumexp(u_remaining_j)]`.

`remaining` gerçek aktif roster'dır; prefix sonrası gözlenmemiş sıra için likelihood çarpanı yok. DNF/DQ sansür mekanizması ayrı. Ties için generalized PL (CRAN PlackettLuce referansı), rastgele tie-break ile resmi sıra uydurma yok. Posterior predictive mixture aynı anda yarış utility vektörlerini örnekler. Posterior parametrik uncertainty (epistemic) ve yarış örnekleme uncertainty (aleatoric) ayrı. PyMC/Stan NUTS offline araştırma; convergence R-hat/ESS, divergent transitions ve posterior predictive checks. CPU yetersizse düzenlileştirilmiş MAP PL baseline, asla Bayesian posterior diye etiketleme.

```python
import numpy as np
from scipy.special import logsumexp

def pl_prefix_loglik(utility, prefix):
    u=np.asarray(utility,dtype=float)
    prefix=list(prefix)
    if u.ndim!=1 or not len(u) or not np.isfinite(u).all():
        raise ValueError('invalid utility')
    if any(not isinstance(i,(int,np.integer)) or i<0 or i>=len(u) for i in prefix) or len(set(prefix))!=len(prefix):
        raise ValueError('invalid rank prefix')
    remaining=np.ones(len(u),dtype=bool); ll=0.
    for i in prefix:
        ll+=u[i]-logsumexp(u[remaining]); remaining[i]=False
    return float(ll)
```

## 29.3 Harville / sıra araştırması baseline

Standart Harville, strict ranking için PL'nin kazanma olasılığıyla kurulmuş özel biçimidir; bağımsız uzman modeli diye iki kez sayma. Sıra bazında favorite/longshot bias kontrolü. Birincilik olasılıklarını sonraki sıra olasılıklarına doğrudan eşitleme. İkinci/üçüncü için ayrı sıcaklık modeli ancak bütün sıralamaları ortak örnekleyen geçerli conditional distribution olarak ve holdout katkısı varsa kullanılır. Egzotik bahis optimizasyonu veya gerçek para stratejisi değil; ortak bitiriş modelinin bilimsel tanı metriği olarak kullan.

# BÖLÜM 30 — KALİBRASYON, UZMAN MODEL SEÇİMİ VE TUTARLI SIRALAMA

- Fundamental ve market-aware için ayrı model manifesti ve ayrı feature allowlist. Legacy Score ve onun türevleri fundamental'a sızmasın. Aynı piyasa verisinin birden fazla uzman üzerinden tekrarlanmasını ölç.
- Uzman türleri: Arap, İngiliz, az kariyerli/maiden, handikap, grup, sprint, uzun mesafe, pist türleri; kısıtlı örnekte ortak shrinkage. Sabit yüzde ağırlık yalnız araştırma önseli; yayın ağırlığı OOF öğrenilir.
- Ranker utility değerini her yarış içinde ölçekle; kalibrasyon `T>0` ile `softmax(z/T)` veya race-aware multinomial calibrator. Önce OOF modeller, ardından calibration/gating; final lockbox'a dokunma. Isotonic/Platt yalnız marjinal tanı/challenger, bağımsız top-k normalizasyonu yapılmaz.
- Mixture iki düzey: bir senaryoda bir uzman seçilir, o uzmanın posterior utility/tempo koşullu ortak sıralaması çekilir; karışım ağırlığı yarış bağlamına göre öğrenilir. Model ortalaması ile yeniden bağımsız simülasyon yapıp win marjinalini değiştirme.
- Son 10–28 gün yalnız drift ve performans takibi. 3–5 yıl izinli ana eğitim, 24/3/1 ay train/calibration/test başlangıç penceresi. En yeni 1–3 ay untouched lockbox mümkünse. Gerçek veri azsa öğrenme eğrisi ile karar; başarısız model yayınlanmaz.

```python
import numpy as np
from scipy.special import logsumexp
from scipy.optimize import minimize_scalar

def fit_temperature(races):
    # races: calibration-only iterable of (raw logits, observed winner index).
    races=list(races)
    if not races: raise ValueError('empty calibration set')
    checked=[]
    for z,w in races:
        z=np.asarray(z,float)
        if z.ndim!=1 or not len(z) or not np.isfinite(z).all() or not 0<=w<len(z):
            raise ValueError('invalid calibration race')
        checked.append((z,int(w)))
    def loss(log_t):
        t=np.exp(log_t)
        return np.mean([logsumexp(z/t)-z[w]/t for z,w in checked])
    fit=minimize_scalar(loss,bounds=(-4,4),method='bounded')
    if not fit.success: raise RuntimeError('calibration failed')
    return float(np.exp(fit.x))

def mixture_rank_draws(logits, weights, n_draws=20000, seed=42):
    # logits: each row is a calibrated conditional utility vector for same roster.
    # strict ranking only, conditional on race taking place and all horses finishing.
    z=np.asarray(logits,float); w=np.asarray(weights,float)
    if z.ndim!=2 or min(z.shape)<1 or not np.isfinite(z).all() or w.shape!=(z.shape[0],):
        raise ValueError('invalid mixture')
    if not np.isfinite(w).all() or (w<0).any() or w.sum()<=0 or n_draws<1:
        raise ValueError('invalid weights/draws')
    w=w/w.sum(); rng=np.random.default_rng(seed)
    expert=rng.choice(len(w),size=n_draws,p=w)
    order=np.argsort(-(z[expert]+rng.gumbel(size=(n_draws,z.shape[1]))),axis=1)
    ranks=np.argsort(order,axis=1)+1
    win=(ranks==1).mean(0); top3=(ranks<=3).mean(0); top4=(ranks<=4).mean(0)
    analytical=w@np.exp(z-logsumexp(z,axis=1,keepdims=True))
    assert np.isclose(win.sum(),1)
    assert np.isclose(top3.sum(),min(3,z.shape[1]))
    assert np.isclose(top4.sum(),min(4,z.shape[1]))
    assert np.all(win<=top3) and np.all(top3<=top4)
    return {'win':win,'top3':top3,'top4':top4,'mean_rank':ranks.mean(0),
            'analytical_win':analytical,'order':order,'seed':seed,'n':n_draws}
```

Bu örnek strict ranking ile sınırlı; dead heat, DNF, DQ, canceled ve no-race için ayrı outcome modelinden geçmeden gerçek koşu tahmini olarak sunulmaz. `topK` toplamları strict ranking için min(k,N), completion durumunda beklenen uygun bitiren sayısına göre. Kalibrasyon ölçütü log loss + race Brier + rank likelihood, top-k Brier/ECE, NDCG ve coverage ikincil. Yüzde 70 veya başka bir başarı oranı hedef diye garanti edilmez.

# BÖLÜM 31 — UI/UX, 3D BROADCAST HUD VE GERİYE UYUMLULUK

- Mevcut Neumorphism + koyu yüksek kontrast temasını ve mevcut sekmeleri koru. Outfit / Plus Jakarta Sans / JetBrains Mono tabular-nums yalnız lisanslı veya mevcut fontlar; erişilebilir alternatifleri kullan. Mobil 6 sekmeli bottom bar korunabilir; dokunma alanı, klavye erişimi ve okunaklılık test edilir.
- Dashboard ve program satırında değişmez TJK numarası, horse name, fundamental/market-aware olasılık, kalite, veri yaşı, belirsizlik, form grafiği. At detay modal/bottom sheet: kaynak, geçmiş form, H2H, idman, soy, pist, tempo ve eksik veri ayrı. Kaynak durum paneli: AVAILABLE/UNCONFIGURED/BLOCKED/STALE/SCHEMA_CHANGED/QUOTA_EXHAUSTED.
- 3D: Three.js ile `auto`, `helicopter`, `rail`, `chase`, `finish`, `orbit`. Tek ortak model örneğinin sıralamasını görselleştir; animasyon sonucu modeli değiştirmez. 2.1 saniyelik fotofreeze ve slit-scan temsili görüntü, ilk 6 sonuç modalı, tekrar ve bültene dönüş. Gerçek derece yoksa simüle süre etiketli.
- Mevcut sabit oval (TRACK_BACK_LEN=95, TURN_RADIUS=46, HOME_LEN=220) yalnız eski temsili pist; gerçek pist geometrisi varsa ayrı ölçek ve start noktası. Sabit ±%20 şans, 1.11 sprint ve 1.016 draft yalnız eski görsel efekt; tahmin modeline katsayı olarak girmez. Fizik animasyon hızı gerçek ölçüm yoksa görsel temsil. Mobil yatay tercih, cihaz destekliyorsa Screen Orientation API, desteklemiyorsa layout fallback; zorunlu rotasyon yok. 144–178 px mini SVG pist haritası çim yeşil/kum kehribar; renk körlüğü için etiket de kullan.
- Mevcut Altılı/Ganyan ekranları varsa şablon/arsiv uyumluluğu korunur; resmi program tanımından yarış grubu, araştırma olasılıkları ve belirsizlik gösterilir. 7 yarış otomatik çift altılı değildir. Gerçek para, otomatik kupon/bahis, bütçe veya kazanç optimizasyonu üretme. UI'da doğrulanmamış banko/bomba/garanti ifadesi yerine model sıralaması ve belirsizlik.

# BÖLÜM 32 — ENTEGRASYON TESTLERİ, KAYNAK KABUL VE UYGULAMA YOL HARİTASI

## 32.1 Kabul matrisi

- TJK JSON ve HTML schema fixture; tarih, şehir ve yarış no eşleşmesi. Bağlantı keşfi yalnız izinli kaynak. 403/robots durumunda stop. TJK yarış sonucu düzeltmesi ve geç saat değişikliği.
- UAT test payload `sandbox=true`, nested sandbox, yanlış GHN, yanlış ırk, boş auth, fake base, external redirect, 401, 403, 429, kota bitmesi. Üretim verisi yokken UAT sadece DISABLED; ücretsiz sistemin tahmini aynı kalmalı.
- Source provenance her fact'te, doğrulanmış kimlik olmadan merge yok. Geçmiş veri event, available ve fetched ayrımı. Gelecek yarış, kapanış odds, yeni pedigree yavru sonucu ve gün sonu track variant değişse eski snapshot değişmemeli.
- Ranker: race group split, strictly increasing dates, target leakage, OOF categorical encoding, no duplicate, ties/DNF politikasına göre exclusion coverage. Fundamental invariance market alanları pertürbe edildiğinde.
- Olasılık: tek at, 2/4/20 at, extreme utility, uniform, finite, negative, zero weights, seed reproducibility, calibrated analytical win vs MC error, sum top-k, monotonicity, DNF ve yarış iptali. UAT veya meteoroloji devre dışı kaldığında graceful fallback.
- Model: aynı yarışlar/aynı cutoff, log loss/Brier/coverage/MRR/NDCG, breed/hipodrom/class/distance/data quality segmentleri, day-block bootstrap, learned expert weight, lockbox. Backtest sonrası test sonucu yoksa başarı yüzdesi yok.
- UI: old archive roundtrip, Firebase immutable, no client secret, keyboard/navigation, 3D FPS ölçümü, küçük ekran, 3D kapalıyken tahmin, test sonucunu gerçek veri gibi göstermeme.

## 32.2 Geliştirici teslim sırası

F0: Mevcut uygulama envanteri ve kaynak sözleşmesi, ücretsiz verinin gerçek 7–30 gün pilotu, schema fixture ve erişim izinleri. F1: Tarihli normalizasyon, DuckDB/Parquet, kayıt/deklare ve resmi sonuç, identity map. F2: speed/class/fitness/rating ve conditional logit + PL baseline. F3: kronometrik, komiser, pist/meteoroloji ve collateral form. F4: LightGBM/XGBoost/CatBoost challenger, hiyerarşik PL, calibration, mixture, test. F5: İzin varsa UAT/PedigreeAll, gerçek contract ve ablation. F6: UI/3D ve model registry/rollback. F7: gerçek veri varsa video/advanced pace araştırması. Her aşamada mevcut fonksiyonları regression test ile koru. Bir aşama engellenirse gerçek veri olmayan fonksiyonları kapalı bırak, kalan aşamayı tamamla.

# BÖLÜM 33 — TEK DOSYA PROMPTUNU ALAN KOD AJANINA SON EMİR

1. Bu dokümanı proje şartnamesi olarak oku. Mevcut kaynak kod, paket kilidi, veritabanı ve yetkili fixture'ları envanterle. Kullanıcı açıkça istemedikçe dil/stack değiştirerek mevcut sistemi bozma.
2. TJK resmi kaynaklarını, önceki bölümlerdeki URL'leri ve GitHub referanslarını kaynak kayıt defterine ekle. Durumu ve erişim doğruluğunu yaz; web'deki repo kodunu lisansı ve güvenliği incelemeden çalıştırma. Üretim API adresi uydurma, kullanıcıdan gizli key'i sohbete yapıştırmasını isteme.
3. Gerçek veri sağlayıcılarını, idempotent ingestion, timestamp doğrulaması, canonical ID ve coverage raporunu önce tamamla. Veri sağlayıcıları hazır değilse model şeması ve fixture testleri yaz, gerçek tahmin iddia etme.
4. V4 özellikleri ve model adaylarını aşamalı uygula. Sıralama ve olasılığı ayır, ortak dağılımdan marjinalleri üret. Her yeni özellik ailesi ablation ile test edilir. Yalnız ölçülmüş ve kalibre edilmiş model production'a alınır.
5. Tüm değişikliklerin ardından kaynak URL listesi, gerçek çalıştırılan testler, çalıştırılmayan testler, eksik veri alanları, migration, model manifesti, kaynak sürümleri ve geliştirme engellerini Türkçe raporla. Başarı/kazanç garantisi yok; otomatik satın alma/abonelik/gerçek para işlemi yok.

# BÖLÜM 34 — V4 EK KAYNAKÇA VE DOĞRULAMA

- TJK indekslenmiş gerçek sonuç örneği: https://www.tjk.org/TR/kurumsal/Info/Page/GunlukYarisSonuclari?QueryParameter_Tarih=22%2F07%2F2026&SehirAdi=%C4%B0stanbul
- UAT resmi platform: https://uatracing.com/api-platform.html ; test edilen örnekler Bölüm 26.1.
- PedigreeAll servis: https://www.pedigreeall.com/Pedigree-Web-Service.aspx
- Open-Meteo forecast arşivi: https://open-meteo.com/en/docs/historical-forecast-api ; https://open-meteo.com/en/docs/previous-runs-api ; https://open-meteo.com/en/docs/single-runs-api ; https://open-meteo.com/en/docs/historical-weather-api
- LightGBM objective: https://lightgbm.readthedocs.io/en/latest/Parameters.html ; XGBoost LTR: https://xgboost.readthedocs.io/en/stable/tutorials/learning_to_rank.html ; generalized PL: https://hturner.github.io/PlackettLuce/articles/Overview.html
- Bölüm 20'deki GitHub repoları önceki V3 araştırmasından devralındı; bu V4 turunda bütün repolar yeniden clone/execute edilmedi. Kaynak kod örnekleri özgün entegrasyon ve eğitim iskeletleridir; herhangi bir dış projenin kodu aynen alınmamıştır.
- V4 tasarımı kullanıcının son Mega v2 metni ve mevcut 1.244 satırlık Ultimate V3.0 dokümanına dayanır. V3 ayrıntıları korunmuş, V4 kuralları öne alınmıştır. Canlı TJK arşivi, ücretli UAT/PedigreeAll hesabı ve gerçek eğitim veri seti yok; üretim entegrasyonu ve backtest yapılmamıştır. 
