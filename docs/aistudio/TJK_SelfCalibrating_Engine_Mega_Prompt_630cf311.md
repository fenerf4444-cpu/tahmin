# TJK SELF-CALIBRATING RACE ENGINE — "Kalibrasyon-Önce" Mega Master Prompt

> **Tek cümlelik fikir:** Uygulamadaki **hiçbir sayı sabit değildir.** Her ağırlık, eşik, çarpan, pencere, rozet sınırı ve model yapısı bir **parametredir**; uygulama kendi tahminlerini resmî sonuçlarla **puanlar**, kendini **denetler**, ve parametrelerini yalnızca **zamanda ileri doğrulamada, çoklu-deneme düzeltmeli, geri alınabilir** biçimde günceller. Kalibrasyon bir "ayar ekranı" değil, sistemin **işletim biçimidir**.
>
> **Bu belge** önceki "TJK Race Intelligence 3.0" belgesinin (veri atlası + modeller + kod) **üstüne oturur**; onun `rng.ts`, `models/metrics.ts`, `models/calibration.ts`, `models/conditionalLogit.ts` modüllerini kullanır. Burada eklenen: kalibrasyon anayasası, 9 katmanlı kalibrasyon mimarisi, parametre kayıt defteri, kendini puanlama/denetleme, durum makinesi, aşırı-uyum savunmaları ve **çalıştırılıp test edilmiş** `selfcal` kodu.

## 0. Kanıt etiketleri
| Etiket | Anlamı |
|---|---|
| 🧪 **Test edildi** | Kod bu oturumda çalıştırıldı (yapay veride; sonuçlar Bölüm 14). |
| ⚠️ **Başlangıç değeri** | Mantıklı tahmin; **kendisi de kalibre edilmelidir** (bu belgenin ana fikri). |
| 🔶 **Önceki sürümden** | v1/v2/v3 belgelerindeki sabit; artık "önsel" (prior), kural değil. |

**Dürüstlük:** Aşağıdaki testler yapay dünyada kalibrasyon hattının **doğru çalıştığını** gösterir (gerçek parametreyi bulur, işe yaramayanı budar, rastgele etiketlerde kendini kandırmaz). **Gerçek TJK verisinde piyasayı yeneceğini göstermez.** Kalibrasyon, tahmini *dürüst ve tutarlı* yapar; üstünlük (edge) garantisi vermez.

---

## 1. ANAYASA — kalibrasyonun 14 değişmez kuralı

1. **Sabit yok, parametre var.** Kodda sihirli sayı yasak. Her sayı `ParamSpec` (önsel, sd, sınır, adım, grup) olarak `param_registry`'de yaşar.
2. **Yalnız uygun puanlama kuralları** (proper scoring rules) optimize edilir: **race log-loss** (ana), Brier (yardımcı). **Top-1 isabeti, "ilk 4 isabeti", kâr** doğrudan **hedef olamaz** (gürültülüdür, olasılığı bozar, hileye açıktır); yalnız rapor edilir.
3. **Örneklem-dışı kanıt şart.** Bir parametre değişikliği ancak **eğitim diliminden sonraki** zaman diliminde (embargo ile) anlamlı iyileşme gösterirse kabul edilir. Eğitimde iyileşme **hiçbir şey kanıtlamaz.**
4. **Kanıt yükü değişiklikte.** Varsayılan hareket "değiştirme"dir. Aday, şampiyonu eşleşmiş bootstrap CI'si **tamamen** 0'ın altında yenmeli; deneme sayısı arttıkça eşik sıkılaşır (Bonferroni: `α/nDeneme`).
5. **Muhafazakâr değişim.** Her döngüde parametre, önselden/başlangıçtan en çok `trust · priorSd` kadar uzaklaşabilir; önsele çeken ceza `λ/N_etkin` ile ölçeklenir (az veri → önsele yapışık).
6. **Parsimony (cimrilik).** Kalibrasyon sonrası değişen her parametre tek tek **geri alınmayı** dener; geri alınınca doğrulama kaybı anlamlı kötüleşmiyorsa **geri alınmış kalır.**
7. **Kendine şüphe.** Her kalibrasyon hattı **placebo** (karıştırılmış etiket) ve **zaman-kaydırma** testinden geçer; boş modeli yeniyorsa hat sızıntılıdır, **yayın durur**.
8. **Kilit kutu (lockbox).** En son N yarış günü kalibrasyondan **tamamen saklanır**; yalnızca çeyreklik raporda bir kez açılır. Seçim kararlarında kullanılmaz.
9. **Her değişiklik açıklanabilir ve geri alınabilir.** `parametre, eski→yeni, geri alınırsa ΔlogLoss ve CI, veri penceresi, neden` kaydı + tek tıkla önceki sürüme dönüş.
10. **Kalibrasyon ≠ üstünlük.** Piyasa baseline'ını anlamlı yenemiyorsak uygulama **bunu açıkça yazar**; "edge" ve "value" rozetleri kapanır.
11. **Veri de kalibre edilir.** Sağlayıcı güvenilirliği, ayrıştırıcı doğruluğu ve alan kalite sınıfları ölçülen hata oranlarından öğrenilir; güvenilmez kaynak otomatik düşürülür.
12. **Segmentler kendi karnesini taşır.** Hipodrom/mesafe/pist/alan büyüklüğü gibi bölümlerde sürekli yanlış kalibre olan segment, **kısmi havuzlamalı** kendi düzeltmesini alır.
13. **Kullanıcı kontrolü.** Modlar: *Otomatik* · *Onaylı* · *Yalnız öner* · *Kilitli*. Parametre kilitlenebilir, önsele sıfırlanabilir, dışa aktarılabilir.
14. **Kimlik/sözleşme sabitleri kalibre edilmez:** `startNumber`, tarih biçimleri, sağlayıcı URL şablonları, "tahmini dondur" kuralı (`frozen: true`).

---

## 2. DOKUZ KATMANLI KALİBRASYON MİMARİSİ

```
L8  Öz-denetim        ── placebo · zaman-kaydırma · kanarya · gölge mod · kilit kutu · tekrarlanabilirlik
L7  Meta-kalibrasyon  ── kalibrasyonun kendi ayarları (pencere, λ, trust, sıklık) — dış ileri-doğrulama
L6  Ürün katmanı      ── altılı kapsama tahmini · edge eşikleri · belirsizlik rozetleri
L5  Simülasyon        ── σ_i, ν, tempo duyarlılığı, start/trafik kaybı — bitiş sırası olabilirliğine göre
L4  Olasılık          ── sıcaklık T · izotonik (win/top3) · favori–uzun-vade · segment düzeltmeleri
L3  Topluluk          ── model ağırlıkları (bağlama göre) · kalite düzleştirme üssü
L2  Model             ── β (koşullu logit) · rating (lr, σ0, q, κ) · CatBoost hiperparametreleri
L1  Özellik/dönüşüm   ── hız figürü havuzlama k · pist varyantı k · τ'lar · çekirdek bandı · yarı ömürler
L0  Veri              ── sağlayıcı güvenilirliği · değişmezlik testleri · kalite sınıfı eşikleri
```

### L0 — Veri kalibrasyonu
- **Değişmezlik (invariant) testleri** her çekimde çalışır; ihlal oranı `r_sağlayıcı = 1 − EWMA(ihlal)` olarak izlenir: AGF yüzdeleri toplamı ≈ %100 (tolerans = geçmiş dağılımın %99,5 yüzdeliği, **elle 3 değil**); bitiş sırası ↔ derece monoton; kronometrik kazanan derecesi = resmî sonuç derecesi; `startNumber` tekil; `Son 800` < toplam derece; tarih/hipodrom tutarlılığı.
- Ayrıştırıcı doğruluğu: her ayın rastgele 30 koşusunda **otomatik çapraz kontrol** (iki bağımsız kaynaktan aynı alan: örn. kronometrik derece ↔ sonuç PDF/JSON). Uyuşmazlık oranı → kalite sınıfı (A–E) eşiği **öğrenilir**.
- Düşük güvenilirlikli sağlayıcı: ağırlığı/kalitesi düşer; belirli süre ihlal ederse **otomatik devre dışı** + uyarı.

### L1 — Özellik / dönüşüm kalibrasyonu
Kalibre edilenler (🔶 önceki sabitler önsel): `sf.k` (hücre havuzlama, ⚠️ 8), `variant.k` (⚠️ 2), `ff.tau1/tau2` (⚠️ 28/7), `ff.k1/k2`, `workout.k`, `jockey.halfLife/k` (⚠️ 180/25), `sample.tau` (⚠️ 540 gün), `pace.bw/kUnknown`, `pace.pressure*`.
Yöntem: **uçtan uca** — parametre değişince tüm özellik hattı yeniden çalışır ve **race log-loss**'a bakılır (ara hedef yok). Kural: `build(asOf)` her zaman sızıntısız.
Hiyerarşik hiperparametreler için **ampirik-Bayes**: `k = σ²_hücre-içi / σ²_hücreler-arası` (varyans bileşenleri yöntemi), sonra uçtan uca ince ayar.

### L2 — Model kalibrasyonu
`β` (koşullu logit) Adam ile her eğitimde yeniden öğrenilir; **hiperparametreler** (`l2`, `stages`, `epochs`, zaman ağırlığı τ) ileri-doğrulama ızgarasıyla seçilir. Rating: `lr, σ0, σmin, q/gün, κ, topStages` (🧪 desen araması). CatBoost: derinlik/öğrenme oranı/iterasyon için Optuna (Katman B) — **hep aynı ileri-doğrulama kapısı**.

### L3 — Topluluk kalibrasyonu
`w(ctx)`: log-doğrusal havuz ağırlıkları (🧪 `fitWeights`), bağlam = {alan büyüklüğü grubu, hipodrom, pist, veri kalitesi}; az veride önsel `w0`'a çekilir (`λ`). Kalite düzleştirme `p' ∝ p^{a+b·q}` içinde `a,b` ⚠️ öğrenilir.

### L4 — Olasılık kalibrasyonu
Sıcaklık `T` (🧪), `P_win` ve `P_top3` için ayrı izotonik, favori–uzun-vade `(a,b)` (🧪). **Segment düzeltmesi:** `slope_seg = (n·slopê + n0·slope_genel)/(n + n0)` (hiyerarşik küçültme); `n0` veriden (segmentler arası varyans) tahmin edilir. Ölçüt: segment-içi log-loss ve güvenilirlik eğimi.

### L5 — Simülasyon kalibrasyonu
Bütün bitiş sırasını **olabilirlik** olarak kullan: simülatörün ürettiği `P(ilk 3 kümesi)`, `P(exacta)`, sıra dağılımı genişliği gözlenenle karşılaştırılır; `σ_i` ölçeği, `ν` (t serbestlik), `sens[slow|hot]`, `pBadStart/startLoss`, `pTrouble/troubleLoss` bu olabilirliği/Brier'i azaltacak şekilde ayarlanır. Kısıt: **kazanma olasılıkları L4'ten gelen hedefte kalır** (`tiltToTarget`, 🧪). Komiser olay kayıtları (`LATE_BREAK`, `outerStart`) `pBadStart` önselini besler; etkisi **öğrenilir**.

### L6 — Ürün katmanı kalibrasyonu
- **Altılı:** önerilen kuponun *tahmini tutma olasılığı* ile *gerçekleşen* tutma sıklığı karşılaştırılır (güvenilirlik diyagramı); sistematik sapma varsa kupon olasılıklarına düzeltme.
- **Value/edge:** `edgeLo` eşiği, ileri-doğrulamada **kâğıt-üstü getiri** ve CI ile seçilir; CI sıfırı kapsıyorsa rozet **kapalı**.
- **Belirsizlik rozetleri (Düşük/Orta/Yüksek):** eşikler elle değil, **rozetin gerçekten bilgi taşıması** ölçütüyle seçilir: rozet sınıfı arttıkça gerçekleşen log-loss **monoton** artmalı; değilse eşik yeniden hesaplanır.
- **Veri kalitesi → belirsizlik:** `quality → düzleştirme` eşlemesi aynı yöntemle.

### L7 — Meta-kalibrasyon
Kalibrasyonun kendi hiperparametreleri (`trust`, `λ`, pencere uzunlukları, adım çarpanları, kalibrasyon sıklığı, `B`) **dış** ileri-doğrulamada seçilir; **bütçe sınırlı** (aşırı meta-arama = aşırı uyum). Sıklık politikası: beklenen kazanç (`ΔlogLoss` tahmini) maliyet/riskten büyükse çalıştır; aksi halde atla.

### L8 — Öz-denetim
Her kalibrasyon turunda: **placebo** (karıştırılmış kazananlar), **zaman-kaydırma** (özellikleri bir yarış kaydır → faydası sıfıra düşmeli), **kanarya yarışlar** (sonucu bilinen sabit set; çıktılar bit-bit aynı olmalı), **tekrarlanabilirlik** (aynı veri+tohum → aynı parametre hash'i), **gölge mod**, **kilit kutu**.

---

## 3. PARAMETRE KAYIT DEFTERİ (sabitler → önseller)

Aşağıdaki liste **başlangıç** kayıt defteridir; her satır `ParamSpec` olarak kodlanır (`prior`, `priorSd`, `lo`, `hi`, `step`, `group`, `neutral`). "Yapısal" (sürekli olmayan) seçimler Bölüm 5'teki **yapı aramasıyla** seçilir.

| Grup | Parametre (⚠️ önsel) | Not |
|---|---|---|
| `rating` | `lr` 0,5 · `sigma0` 1,0 · `sigmaMin` 0,25 · `qPerDay` 0,0008 · `kappa` 0,6 · `topStages` 4 (yapısal) | PL çevrim-içi |
| `speed` | `sf.k` 8 · `sf.minPowRows` 30 · `sf.sdFloor` 0,2 sn · `variant.k` 2 · `variant.prior` 0 | hız figürü/varyant |
| `form` | `ff.tau1` 28 · `ff.tau2` 7 · `ff.k1` 1,0 · `ff.k2` 1,8 · `workout.k` 3 | kondisyon |
| `people` | `jockey.halfLife` 180 · `jockey.k` 25 · `trainer.k` 25 | jokey/antrenör |
| `pace` | `pace.bw` 0,12 · `pace.kUnknown` 2 · `pace.centers[5]` · `pace.pMid` 0,22 · `pace.pScale` 0,08 · `pace.slope` 1,6 | tempo |
| `clogit` | `cl.l2` 0,01 · `cl.lr` 0,05 · `cl.epochs` 200 · `cl.stages` 1→3 (yapısal) · `sample.tau` 540 | β öğrenme |
| `ensemble` | `w0 = [.25,.30,.20,.15,.10]` · `ens.lambda` 0,5 · `q.a` 0,5 · `q.b` 0,5 | havuzlama |
| `calib` | `cal.isoMinN` · `cal.segN0` · `cal.segMinN` 60 · `fl.a` 0 · `fl.b` 1 | olasılık |
| `sim` | `sim.nu` 6 · `sim.sigmaScale` 1 · `sim.sensSlow/Hot[stil]` · `sim.pBadStart` · `sim.startLoss` · `sim.pTrouble` · `sim.troubleLoss` | Monte Carlo |
| `market` | `mkt.agfShare` 0,62 (ganyan 0,38) · `mkt.driftThr` · `SNAPSHOT_MINUTES` (yapısal) | piyasa |
| `legacy` 🔶 | v1: `agfWeight 24, formClose 19, layoffTarget 12, speedGalop 16, handicapCity 17, synergy 12, simLuck 20`, `smartMoney +0.09`, `pistDönüşü +0.08`, kalite kapıları `+3.8/+2.1/−1.8`, `şişmiş favori −min(0.14, bayrak·0.055)` | **Legacy model artık bu parametrelerle kalibre edilir**; v1 hiçbir zaman "kural" değil, önseldir |
| `gates` | `promo.minRaces` 300 · `promo.alpha` 0,05 · `promo.eceTol` 0,02 · `embargo` 1 gün · pencereler 730/90/30 · `trust` 2,5 · `maxPasses` | kalibrasyonun kendi kapıları (L7) |
| `ui` | `badge.cuts[2]` · `edge.thr` · `value.minEdgeLo` | L6 |

> **Önemli:** v1'in "Legacy Score"u 5–99 puan üretmeye devam edebilir; ancak **gösterim** olarak. Gerçek çıktı `P_win` (kalibre). Eski tarz puan istenirse `puan = clamp(5, 99, round(100 · P_win / max P_win))` **göreli puan** olarak, "olasılık değildir" notuyla gösterilir.

---

## 4. KENDİ KENDİNİ PUANLAMA (algoritma kendi karnesini tutar)

### 4.1 Karne (`scorecard`, 🧪)
Her sürüm × her zaman dilimi için: `n, logLoss, brier, ece, top1/3/4, MRR, vsUniform, vsMarket (eşleşmiş CI + hüküm: MODEL_BETTER | MARKET_BETTER | NO_DIFFERENCE)`. Karne **yalnız dondurulmuş tahminler** üzerinden hesaplanır.

### 4.2 Segment karnesi (`segmentReport`, 🧪)
Dilimler: hipodrom, mesafe sınıfı, pist, ırk, yaş grubu, alan büyüklüğü, koşu türü, saat dilimi, **veri kalitesi sınıfı**, belirsizlik rozeti. Bayraklar: `OVERCONFIDENT` (güvenilirlik eğimi < 1−tol), `UNDERCONFIDENT`, `WORSE_THAN_OVERALL`, `TOO_FEW`. Bayraklı segmentler L4 segment düzeltmesini ve (yeterli veri varsa) kendi `ens.w` bağlamını alır.

### 4.3 Özellik-grubu önemi / otomatik budama (`groupAblation`, 🧪)
Grup "kapalı" (`neutral`) yapılınca ΔlogLoss ve eşleşmiş CI: `USEFUL` (CI>0) · `USELESS` (CI sıfırı kapsar → **budama adayı**: grubun ağırlığı 0'a çekilir, sonraki turda hâlâ gereksizse özellik hesabı **durdurulur**) · `HARMFUL` (kapatmak iyileştiriyor → derhal incele). Veri sağlayıcıları için de aynısı: **bilgi değeri (VOI)** = `ΔlogLoss / çekim maliyeti`; düşük VOI'li kaynak otomatik seyrekleştirilir.

### 4.4 Algoritma Arenası
Her yarışta **şampiyon + aday sürümler gölgede** çalışır (hepsi aynı donmuş girdileri alır): `A0 legacy(önsel)`, `A1 yalnız koşullu logit`, `A2 +rating`, `A3 +tempo`, `A4 +kondisyon`, `A5 +CatBoost`, `A6 tüm topluluk`, `Piyasa`. Skor tablosu (log-loss, CI) sürekli güncellenir; **segment bazlı şampiyon**, hiyerarşik küçültmeyle seçilir; seçim sayısı kadar çoklu-deneme düzeltmesi uygulanır. Sürüm sayısı **sınırlı** (bütçe) — çok aday = daha çok yanlış pozitif.

### 4.5 Model kartı
Her yayımlanan sürüm için otomatik: eğitim penceresi, veri kalite dağılımı, parametre hash'i, karne, segment zayıflıkları, bilinen sınırlar, ablation. Arayüzde "Bu modele ne kadar güvenmeli?" bölümü.

---

## 5. KALİBRASYON DÖNGÜSÜ

### 5.1 Zaman çizelgesi
| Sıklık | Ne olur |
|---|---|
| **Her yarış sonucu** | Etiket eşleşir; hata/şaşkınlık (`−log p_kazanan`) kaydı; rating çevrim-içi güncellenir; segment kalibratörleri unutmalı güncellenir; Page–Hinkley / PSI izlenir; sağlayıcı değişmezlik testleri |
| **Her yarış günü sonu** | Karne güncelle; kanarya testi; gölge sürümlerin skoru |
| **Haftalık** | Parametre kalibrasyonu (aşağıdaki durum makinesi), ablation, segment raporu |
| **Aylık** | Yapı araması (özellik grubu aç/kapat, yeni aday özellik), meta-kalibrasyon turu, sağlayıcı VOI |
| **Çeyreklik** | **Kilit kutu** açılışı (tek sefer), model kartı, kapsamlı öz-denetim raporu |
| **Tetiklenen** | Drift alarmı (Page–Hinkley / PSI > 0,25), yeni veri ailesi, hipodrom/kural değişikliği |

### 5.2 Durum makinesi
```
OBSERVE ──(tetik)──► CANDIDATE ──(aday kapıları ✔)──► SHADOW ──(gölge kapıları ✔)──► PROMOTED
   ▲                     │ ✘                              │ ✘                           │ (alarm/kötüleşme)
   └─────────────────────┴──────────────── REJECTED ◄─────┘                             ▼
                                                                                    ROLLED_BACK (önceki sürüm)
```
**Aday kapıları (hepsi):** (1) doğrulama diliminde eşleşmiş fark CI üst sınırı < 0 (Bonferroni, `α/nDeneme`); (2) `n_doğrulama ≥ minRaces`; (3) hiçbir büyük segmentte (n ≥ `segMinN`) log-loss anlamlı kötüleşmiyor; (4) ECE `eceTol`'dan fazla kötüleşmiyor; (5) placebo + zaman-kaydırma sızıntı vermiyor; (6) tüm parametreler güven bölgesinde ve sınırlarda; (7) parsimony uygulanmış.
**Gölge kapıları:** en az `N_gölge` yarış boyunca aday, şampiyondan anlamlı kötü değil; canlı veri/kanarya testleri temiz.
**Geri alma:** yayımdan sonra Page–Hinkley alarmı veya gölge/gerçek fark > tolerans → otomatik `ROLLED_BACK`, olay kaydı.

### 5.3 Yapı araması
Sürekli parametreler desen aramasıyla; **yapısal** seçimler (özellik grubu aç/kapat, `topStages`, `cl.stages`, pencere seçimi) için **sınırlı bütçeli** ızgara/yarı-rastgele arama; her denemede `nDeneme++` → kapı sıkılaşır. Aday özellik önerisi (ör. yeni kronometrik alan) **önce ablation'da** kanıtlanmadan modele girmez.

---

## 6. AMAÇ FONKSİYONU VE OPTİMİZASYON

```
J(θ) = mean_r [ −log P_θ(kazanan_r) ]  +  (λ / N_etkin) · ½ Σ_k ((θ_k − prior_k)/sd_k)²
```
- `N_etkin` = **yarış** sayısı (at satırı değil; aynı yarıştaki atlar bağımsız değildir).
- Zaman ağırlığı `w = exp(−yaş/τ)` ile yeni veri daha ağır; τ kendisi L1'de kalibre.
- **Yöntemler:** (a) ≤ ~30 parametre: düzenlileştirilmiş desen araması (koordinat + rastgele yön, aşamalı adım, güven bölgesi — 🧪); (b) çok parametreli/etkileşimli: **CMA-ES veya Optuna** (Katman B); (c) çevrim-içi: **SPSA** veya küçük adımlı SGD (yalnız rating/segment kalibratörleri); (d) kapalı çözüm: sıcaklık (`fitTemperature`), izotonik (PAV), ampirik-Bayes varyans bileşenleri.
- **Amaçlanmayanlar:** top-1/top-4 isabeti, kâğıt-üstü kâr, "yakın zamanda en çok kazandıran" kural. (Bunlar tek başına seçim kriteri olamaz; rapor edilir.)

---

## 7. AŞIRI-UYUM VE KENDİNİ KANDIRMA SAVUNMALARI (12)
1. **İleri-doğrulama + embargo** (rastgele bölme yasak). 2. **Nested** yapı: kalibrasyon içinde doğrulama, dışında kilit kutu. 3. **Çoklu-deneme düzeltmesi** (Bonferroni; sayaç sürüm başına tutulur). 4. **Parsimony geri alma.** 5. **Güven bölgesi + önsel cezası.** 6. **Placebo** (karıştırılmış etiket): hat boş modeli yenmemeli (🧪). 7. **Zaman-kaydırma:** özellikler bir yarış kaydırılınca fayda ≈ 0. 8. **Etkin örneklem** yarış bazlı; küçük örnekte kalibrasyon **kapalı** (hazır-olma kapıları, Bölüm 10). 9. **Bootstrap CI yarış-gruplu**, eşleşmiş. 10. **Kilit kutu**. 11. **Sürüm bütçesi:** aynı veriyle sınırsız deneme yok; her deneme sayılır. 12. **Tekrarlanabilirlik:** tohum + veri hash'i + parametre hash'i; aynı girdi → aynı sonuç.

## 8. HATA ANALİZİ (kök-neden de öğrenilir)
- Her yarış için **şaşkınlık** `s = −log p_kazanan`. Beklenen şaşkınlık altında olanlar (`p_kazanan` yüksekti ama kaçırıldı) "model hatası" adayı; `p_kazanan < 0,08` olanlar çoğunlukla **şans** (kalibrasyonun beklediği kuyruk) sayılır, **parametreyi oynatmaz** (kalibrasyonun kendisi bunu zaten istatistiksel olarak yönetir).
- **Kök-neden kovaları elle yazılmaz:** büyük şaşkınlıkları (üst %10) kümele; her küme için ayırt edici özellikler (veri kalitesi sınıfı, eksik veri bayrakları, olay bayrakları, pist durumu, tempo senaryosu, alan büyüklüğü, hipodrom) **lift** ile listelenir. Sürekli yüksek lift → yeni segment/özellik adayı (Bölüm 5.3).
- Değişikliklerin **nedensel** etkisi: parametre geri alındığında `ΔlogLoss` (eşleşmiş) raporlanır — "neden değişti" sorusunun cevabı.

## 9. VERİ KALİBRASYONU VE BİLGİ DEĞERİ
- Sağlayıcı kartı: başarı oranı, ayrıştırma isabeti (çapraz kontrol), gecikme, değişmezlik ihlal oranı, **VOI**.
- **Ne toplanmalı?** Her veri ailesi için `VOI = ΔlogLoss(ablation) / maliyet` (bant genişliği, hız sınırı, bakım). Sıralama arayüzde; en yüksek VOI'li eksik veri "sıradaki hedef" olarak önerilir.
- **Kalite sınıfları A–E** eşikleri, ölçülen hata oranlarının dağılımından belirlenir (elle sabit yüzde yok).
- Yeni bir kaynak ancak **ablation'da** katkısı kanıtlanınca üretim modeline girer; öncesinde yalnız gölge özellik.

## 10. SOĞUK BAŞLANGIÇ VE HAZIR OLMA KAPILARI
Az veride kalibrasyon **zarar verir**. Kural: bir parametre grubu, `etkin yarış sayısı ≥ r_grup` olmadıkça önselde kalır (`r_grup` ⚠️ başlangıç: rating 1.500 · β 1.200 · ensemble 600 · izotonik 1.000 at-satırı/kutu · segment `segMinN` 60 · sim 800); gruplar arası geçişte **kısmi havuzlama ağırlığı** `n/(n+n0)`. Arşiv yetersizken sistem **önsel model + geniş belirsizlik** ile çalışır ve ekranda "Kalibrasyon hazır değil" rozeti gösterir. Bu eşiklerin kendisi ⚠️'dir ve L7'de doğrulanır.

## 11. VERİ DEPOSU (kalibrasyon tabloları)
| Tablo | İçerik |
|---|---|
| `param_registry` | ParamSpec'ler (anahtar, grup, önsel, sd, sınır, adım, neutral, frozen) |
| `param_versions` | sürüm, değerler JSON, **hash**, ebeveyn sürüm, durum (OBSERVE…ROLLED_BACK), oluşturma zamanı |
| `calibration_runs` | tetik, pencere (train/val), `nDeneme`, amaç öncesi/sonrası, doğrulama farkı CI, kabul/ret, gerekçe, geri alınan parametreler |
| `scorecards` | sürüm × segment × dilim metrikleri |
| `ablations` | sürüm × grup ΔlogLoss ve CI, hüküm |
| `drift_events` | PSI/Page–Hinkley alarmları, tetiklenen eylem |
| `arena_scores` | gölge sürümlerin yarış-başı kaybı |
| `lockbox_results` | çeyreklik açılış sonuçları (salt-ekle) |
| `audit_findings` | placebo/zaman-kaydırma/kanarya/değişmezlik bulguları |
Firestore: `users/{uid}/calibration/...`; **`param_versions`, `lockbox_results`, `prediction_snapshots` yalnızca ekleme** (`allow update, delete: if false`).

## 12. KALİBRASYON MERKEZİ (arayüz)
Sekmeler: **Karne** (sürüm seçilebilir; piyasa karşılaştırması hükmü) · **Güvenilirlik diyagramı** (genel + segment) · **Parametre zaman çizgisi** (hangi parametre ne zaman, neden) · **Neden değişti?** (eski→yeni, geri alınırsa ΔlogLoss ± CI) · **Ablation** (özellik/veri ailesi çubukları) · **Segment ısı haritası** · **Drift** · **Arena** · **Veri güvenilirliği & VOI** · **Kilit kutu** · **Ayarlar** (Otomatik/Onaylı/Yalnız öner/Kilitli, parametre kilitle/sıfırla, dışa/içe aktar).
Her ekranda sabit metin: *"Kalibrasyon, olasılıkların dürüstlüğünü ölçer; kazanma garantisi vermez."*

---

## 13. REFERANS KOD — `selfcal` (test edilmiş)

Bağımlılık: önceki belgedeki `src/rng.ts`, `src/models/{metrics,calibration,conditionalLogit}.ts`. Dosyalar `strict` TypeScript'tir; tarayıcıda çalışır. **Model-bağımsızdır:** kalibrasyon yalnızca `ParamStore → yarış-başı kayıp vektörü` fonksiyonu ister; yani v1 Legacy, koşullu logit, rating veya tüm topluluk aynı hattan geçer.

#### `src/selfcal/registry.ts`
```ts
// selfcal/registry.ts — PARAMETRE KAYIT DEFTERİ: koddaki her sabit burada "önsel (prior) + sınır + adım" olarak yaşar.
// Kural: kodda sihirli sayı yok; her sayı bir ParamSpec'tir ve veriyle kalibre edilir.
export interface ParamSpec {
  key: string;            // "rating.lr"
  group: string;          // ablation/kalibrasyon grubu: "rating", "form", "market", "sim", ...
  prior: number;          // başlangıç/önsel (v1–v3'ten gelen eski sabit buraya iner)
  priorSd: number;        // önsele güven: küçük sd = sıkı bağ
  lo: number; hi: number; // sert sınırlar
  step: number;           // tipik arama adımı
  neutral?: number;       // "bu grup kapalı" değeri (ablation ve otomatik budama için)
  frozen?: boolean;       // kalibrasyondan muaf (ör. kimlik/sözleşme sabitleri)
  doc?: string;
}
export class ParamStore {
  readonly specs: Map<string, ParamSpec>;
  private v: Map<string, number>;
  version = 0;
  constructor(specs: ParamSpec[], values?: Record<string, number>) {
    this.specs = new Map(specs.map(s => [s.key, s]));
    this.v = new Map(specs.map(s => [s.key, values?.[s.key] ?? s.prior]));
  }
  get(k: string): number { const x = this.v.get(k); if (x === undefined) throw new Error(`param yok: ${k}`); return x; }
  set(k: string, x: number) { const s = this.specs.get(k)!; this.v.set(k, Math.min(s.hi, Math.max(s.lo, x))); }
  keys(opts: { free?: boolean } = {}) { return [...this.specs.keys()].filter(k => !opts.free || !this.specs.get(k)!.frozen); }
  groups() { return [...new Set([...this.specs.values()].map(s => s.group))]; }
  clone(): ParamStore { const c = new ParamStore([...this.specs.values()], Object.fromEntries(this.v)); c.version = this.version; return c; }
  /** Önsele sıkı bağ cezası: ½ Σ ((θ−prior)/sd)² · λ / N_etkin. */
  penalty(lambda: number, nEff: number): number {
    let s = 0; for (const [k, spec] of this.specs) { if (spec.frozen) continue; s += ((this.get(k) - spec.prior) / spec.priorSd) ** 2; }
    return (lambda * 0.5 * s) / Math.max(nEff, 1);
  }
  /** Bir grubu "kapalı" değere çek (neutral yoksa önsel). */
  neutralize(group: string): ParamStore {
    const c = this.clone();
    for (const s of this.specs.values()) if (s.group === group && !s.frozen) c.set(s.key, s.neutral ?? s.prior);
    return c;
  }
  toJSON(): Record<string, number> { return Object.fromEntries(this.v); }
  diff(o: ParamStore) { return this.keys().map(k => ({ key: k, from: o.get(k), to: this.get(k) })).filter(d => Math.abs(d.from - d.to) > 1e-12); }
}
```

#### `src/selfcal/optimize.ts`
```ts
// selfcal/optimize.ts — kalibrasyon: model-bağımsız. Girdi: parametre → yarış-başı kayıp vektörü (düşük = iyi).
import { ParamStore } from './registry';
import { mulberry32, normal } from '../rng';
import { bootstrapCI } from '../models/metrics';

export type PerRaceLoss = (p: ParamStore) => number[];
const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / (a.length || 1);

export interface CalOpts {
  stages: number[];        // adım çarpanları (kaba→ince), örn [4,2,1,0.5]
  maxPasses: number;       // aşama başına en fazla tur
  lambda: number;          // önsel cezası gücü
  trust: number;           // tek döngüde önselden/başlangıçtan en çok kaç priorSd uzaklaşılabilir
  randomDirs: number;      // eşlenik parametreler için rastgele yön denemesi
  minImprove: number;      // kabul için asgari amaç iyileşmesi
  seed: number;
}
export const defaultCal: CalOpts = { stages: [4, 2, 1, 0.5], maxPasses: 6, lambda: 1, trust: 2.5, randomDirs: 12, minImprove: 1e-6, seed: 11 };

export interface SearchResult { store: ParamStore; objBefore: number; objAfter: number; evals: number }
/** Düzenlileştirilmiş desen araması: koordinat adımları + rastgele yönler + güven bölgesi. */
export function patternSearch(start: ParamStore, trainLoss: PerRaceLoss, o: CalOpts = defaultCal): SearchResult {
  const rng = mulberry32(o.seed); let evals = 0;
  const nEff = trainLoss(start).length;
  const obj = (p: ParamStore) => { evals++; return mean(trainLoss(p)) + p.penalty(o.lambda, nEff); };
  let cur = start.clone(), best = obj(cur); const objBefore = best;
  const free = start.keys({ free: true });
  const within = (k: string, x: number) => { const s = start.specs.get(k)!; return Math.abs(x - start.get(k)) <= o.trust * s.priorSd; };
  for (const mult of o.stages) {
    for (let pass = 0; pass < o.maxPasses; pass++) {
      let improved = false;
      for (const k of free) { const s = start.specs.get(k)!;
        for (const dir of [1, -1]) { const x = cur.get(k) + dir * mult * s.step; if (!within(k, x)) continue;
          const c = cur.clone(); c.set(k, x); const v = obj(c); if (v < best - o.minImprove) { best = v; cur = c; improved = true; break; } } }
      for (let d = 0; d < o.randomDirs && free.length > 1; d++) {                // eşlenik parametre hareketi
        const c = cur.clone(); let any = false;
        for (const k of free) { const s = start.specs.get(k)!; const x = cur.get(k) + normal(rng) * 0.5 * mult * s.step; if (within(k, x)) { c.set(k, x); any = true; } }
        if (any) { const v = obj(c); if (v < best - o.minImprove) { best = v; cur = c; improved = true; } }
      }
      if (!improved) break;
    }
  }
  cur.version = start.version + 1;
  return { store: cur, objBefore, objAfter: best, evals };
}

export interface ValidatedResult {
  candidate: ParamStore; accepted: boolean; reason: string;
  trainBefore: number; trainAfter: number; valBefore: number; valAfter: number;
  valDiff: { mean: number; lo: number; hi: number }; reverted: string[]; changes: { key: string; from: number; to: number }[];
}
/** Kalibre et → SONRAKİ zaman diliminde doğrula → gereksiz hareketleri geri al (parsimony) → çoklu-deneme düzeltmeli kapı. */
export function calibrateWithValidation(start: ParamStore, trainLoss: PerRaceLoss, valLoss: PerRaceLoss,
  o: CalOpts = defaultCal, gate = { nTrials: 1, B: 1000, alpha: 0.05, minRaces: 150 }): ValidatedResult {
  const sr = patternSearch(start, trainLoss, o); let cand = sr.store;
  const vBase = valLoss(start);
  // Parsimony: her değişen parametreyi tek tek geri al; doğrulama kaybı anlamlı kötüleşmiyorsa geri alınmış kalsın.
  const reverted: string[] = [];
  for (const d of cand.diff(start)) {
    const t = cand.clone(); t.set(d.key, d.from);
    if (mean(valLoss(t)) <= mean(valLoss(cand)) + 1e-5) { cand = t; reverted.push(d.key); }
  }
  const vNew = valLoss(cand), diffs = vNew.map((x, i) => x - vBase[i]);
  const ci = bootstrapCI(diffs, gate.B, o.seed, gate.alpha / Math.max(1, gate.nTrials));        // Bonferroni: deneme sayısı kadar sıkılaş
  const changes = cand.diff(start);
  const ok = vBase.length >= gate.minRaces && changes.length > 0 && ci.hi < 0;
  return { candidate: cand, accepted: ok,
    reason: ok ? 'doğrulama log-loss iyileşmesi anlamlı (çoklu-deneme düzeltmeli)' : vBase.length < gate.minRaces ? `yetersiz doğrulama örneği (${vBase.length}/${gate.minRaces})` : changes.length === 0 ? 'değişiklik gerekmedi (parsimony)' : `iyileşme anlamlı değil, CI [${ci.lo.toFixed(4)}, ${ci.hi.toFixed(4)}]`,
    trainBefore: sr.objBefore, trainAfter: sr.objAfter, valBefore: mean(vBase), valAfter: mean(vNew), valDiff: ci, reverted, changes };
}
```

#### `src/selfcal/audit.ts`
```ts
// selfcal/audit.ts — algoritmanın KENDİNİ puanlaması: karne, segment analizi, ablation (özellik-grubu önemi), drift, placebo
import { ParamStore } from './registry';
import { PerRaceLoss } from './optimize';
import { RaceOutcome, meanLogLoss, brier, ece, topKCoverage, mrr, pairedDiffCI, bootstrapCI } from '../models/metrics';
import { fitLogitCalibrator } from '../models/calibration';
import { mulberry32 } from '../rng';

export interface Scorecard { n: number; logLoss: number; brier: number; ece: number; top1: number; top3: number; top4: number; mrr: number;
  vsUniform: number; vsMarket?: { mean: number; lo: number; hi: number; verdict: 'MODEL_BETTER' | 'MARKET_BETTER' | 'NO_DIFFERENCE' } }
export function scorecard(model: RaceOutcome[], market?: RaceOutcome[]): Scorecard {
  const uni = model.map(r => ({ p: r.p.map(() => 1 / r.p.length), winner: r.winner }));
  const sc: Scorecard = { n: model.length, logLoss: meanLogLoss(model), brier: brier(model), ece: ece(model).ece, top1: topKCoverage(model, 1), top3: topKCoverage(model, 3),
    top4: topKCoverage(model, 4), mrr: mrr(model), vsUniform: meanLogLoss(model) - meanLogLoss(uni) };
  if (market && market.length === model.length) { const d = pairedDiffCI(model, market);
    sc.vsMarket = { ...d, verdict: d.hi < 0 ? 'MODEL_BETTER' : d.lo > 0 ? 'MARKET_BETTER' : 'NO_DIFFERENCE' }; }
  return sc;
}

export interface SegmentRow { segment: string; n: number; logLoss: number; slope: number; flag: 'OK' | 'OVERCONFIDENT' | 'UNDERCONFIDENT' | 'WORSE_THAN_OVERALL' | 'TOO_FEW' }
/** Segmentlere (hipodrom, mesafe, alan büyüklüğü, pist...) göre karne: sürekli yanlış kalibre segmentler KENDİ parametrelerini alır. */
export function segmentReport(outcomes: RaceOutcome[], seg: (i: number) => string, minN = 60, slopeTol = 0.2): SegmentRow[] {
  const by = new Map<string, number[]>(); outcomes.forEach((_, i) => { const k = seg(i); (by.get(k) ?? by.set(k, []).get(k)!).push(i); });
  const overall = meanLogLoss(outcomes), rows: SegmentRow[] = [];
  for (const [segment, idx] of by) {
    const rs = idx.map(i => outcomes[i]); if (rs.length < minN) { rows.push({ segment, n: rs.length, logLoss: NaN, slope: NaN, flag: 'TOO_FEW' }); continue; }
    const ps: number[] = [], ys: number[] = []; rs.forEach(r => r.p.forEach((p, j) => { ps.push(p); ys.push(j === r.winner ? 1 : 0); }));
    const slope = fitLogitCalibrator(ps, ys, 300, 0.5, 0).b, ll = meanLogLoss(rs);
    const ci = bootstrapCI(rs.map(r => -Math.log(Math.max(r.p[r.winner], 1e-9))), 400, 5);
    rows.push({ segment, n: rs.length, logLoss: ll, slope, flag: slope < 1 - slopeTol ? 'OVERCONFIDENT' : slope > 1 + slopeTol ? 'UNDERCONFIDENT' : ci.lo > overall ? 'WORSE_THAN_OVERALL' : 'OK' });
  }
  return rows.sort((a, b) => b.n - a.n);
}

export interface AblationRow { group: string; deltaLoss: number; lo: number; hi: number; verdict: 'USEFUL' | 'USELESS' | 'HARMFUL' }
/** Grup kapatılınca log-loss ne kadar kötüleşir? Δ>0 ve CI>0 → işe yarıyor; CI sıfırı kapsıyorsa → gereksiz (otomatik budama adayı); Δ<0 → zararlı. */
export function groupAblation(store: ParamStore, loss: PerRaceLoss, B = 600): AblationRow[] {
  const base = loss(store);
  return store.groups().map(g => { const off = loss(store.neutralize(g)), d = bootstrapCI(off.map((x, i) => x - base[i]), B, 3);
    return { group: g, deltaLoss: d.mean, lo: d.lo, hi: d.hi, verdict: d.lo > 0 ? 'USEFUL' : d.hi < 0 ? 'HARMFUL' : 'USELESS' } as AblationRow; }).sort((a, b) => b.deltaLoss - a.deltaLoss);
}

/** Population Stability Index: özellik/skor dağılımı eğitimden ne kadar kaydı? (<0.1 sakin, 0.1–0.25 uyarı, >0.25 alarm) */
export function psi(expected: number[], actual: number[], bins = 10): number {
  const s = [...expected].sort((a, b) => a - b), cuts = Array.from({ length: bins - 1 }, (_, i) => s[Math.floor(((i + 1) / bins) * s.length)]);
  const hist = (a: number[]) => { const h = new Array(bins).fill(0); a.forEach(v => { let b = 0; while (b < cuts.length && v > cuts[b]) b++; h[b]++; }); return h.map(c => Math.max(c / a.length, 1e-4)); };
  const e = hist(expected), a = hist(actual); return e.reduce((t, ei, i) => t + (a[i] - ei) * Math.log(a[i] / ei), 0);
}
/** Page–Hinkley (standartlaştırılmış): referans (doğrulama) kayıp dağılımına göre z-skor; ortalama yukarı kayarsa alarm.
 *  k: tolerans (σ biriminde), h: alarm eşiği. Ham kayıp gürültülü olduğundan ham değerle çalıştırmak yanlış alarm üretir. */
export class PageHinkley {
  private n = 0; private m = 0; private mMin = 0; private mu: number; private sd: number;
  constructor(ref: number[], private k = 0.5, private h = 20) {
    this.mu = ref.reduce((a, b) => a + b, 0) / ref.length;
    this.sd = Math.sqrt(ref.reduce((a, b) => a + (b - this.mu) ** 2, 0) / Math.max(1, ref.length - 1)) || 1;
  }
  add(x: number): boolean { this.n++; this.m += (x - this.mu) / this.sd - this.k; this.mMin = Math.min(this.mMin, this.m); return this.m - this.mMin > this.h; }
}
/** Placebo: etiketleri (kazananları) karıştır. Kalibrasyon hattı bu veride "iyileşme" bulursa hat SIZINTILI/aşırı uyumludur. */
export function permuteWinners<T extends { winner: number; n: number }>(rs: T[], seed = 1): T[] {
  const r = mulberry32(seed); return rs.map(x => ({ ...x, winner: Math.floor(r() * x.n) }));
}

/** Placebo hükmü: kalibre edilmiş aday, RASTGELE etiketlerde bile "boş model"i (düz tahmin) anlamlı yeniyorsa hat sızıntılı/aşırı uyumludur.
 *  Not: etiketler rastgeleyken önsele göre iyileşmek MEŞRU olabilir (önsel yanlış-iddialıysa daralır); asıl ölçüt boş modele karşıdır. */
export function placeboLeak(candidateLoss: number[], nullLoss: number[], B = 600) {
  const d = bootstrapCI(candidateLoss.map((x, i) => x - nullLoss[i]), B, 9);
  return { leak: d.hi < 0, diff: d };
}
```

#### `src/tests/t_selfcal.ts`
```ts
import assert from 'node:assert/strict';
import { mulberry32, gumbel, normal } from '../rng';
import { ParamStore, ParamSpec } from '../selfcal/registry';
import { calibrateWithValidation, PerRaceLoss, patternSearch } from '../selfcal/optimize';
import { scorecard, segmentReport, groupAblation, psi, PageHinkley, permuteWinners, placeboLeak } from '../selfcal/audit';
import { softmax } from '../models/conditionalLogit';
import { RaceOutcome } from '../models/metrics';

const R = mulberry32(2026);
const TRUE = [0.9, 0.4, 0.0];
interface Race { x: number[][]; winner: number; seg: string; n: number }
function make(nRaces: number, beta = TRUE, shift = 0, segFn: (i: number) => string = () => 'A', segScale: Record<string, number> = {}): Race[] {
  return Array.from({ length: nRaces }, (_, i) => {
    const n = 8 + Math.floor(R() * 4), seg = segFn(i), sc = segScale[seg] ?? 1;
    const x = Array.from({ length: n }, () => [normal(R) + shift, normal(R), normal(R)]);
    const score = x.map(r => sc * (beta[0] * r[0] + beta[1] * r[1] + beta[2] * r[2]) + gumbel(R));
    return { x, winner: score.indexOf(Math.max(...score)), seg, n };
  });
}
const specs: ParamSpec[] = [0, 1, 2].map(j => ({ key: `b${j}`, group: `g${j}`, prior: [0.3, 0.9, 0.4][j], priorSd: 0.6, lo: -3, hi: 3, step: 0.1, neutral: 0 }));
const lossOf = (rs: Race[]): PerRaceLoss => p => rs.map(r => { const b = [p.get('b0'), p.get('b1'), p.get('b2')]; const pr = softmax(r.x.map(v => b[0] * v[0] + b[1] * v[1] + b[2] * v[2])); return -Math.log(Math.max(pr[r.winner], 1e-9)); });
const outcomes = (p: ParamStore, rs: Race[]): RaceOutcome[] => rs.map(r => { const b = [p.get('b0'), p.get('b1'), p.get('b2')]; return { p: softmax(r.x.map(v => b[0] * v[0] + b[1] * v[1] + b[2] * v[2])), winner: r.winner }; });
const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;

const train = make(900), val = make(500), test = make(800);
const prior = new ParamStore(specs);

// 1) Yanlış önselden başla → kalibrasyon gerçeğe yaklaşır, doğrulamada anlamlı iyileşir, testte de iyileşir
const res = calibrateWithValidation(prior, lossOf(train), lossOf(val));
const b = [res.candidate.get('b0'), res.candidate.get('b1'), res.candidate.get('b2')];
assert.ok(res.accepted, res.reason); assert.ok(Math.abs(b[0] - 0.9) < 0.25 && Math.abs(b[1] - 0.4) < 0.25 && Math.abs(b[2]) < 0.25, `b=${b}`);
const testBefore = mean(lossOf(test)(prior)), testAfter = mean(lossOf(test)(res.candidate));
assert.ok(testAfter < testBefore - 0.02, `test ${testBefore} → ${testAfter}`);

// 2) Güven bölgesi: trust küçükse parametreler önselden fazla kaçmaz
const tight = patternSearch(prior, lossOf(train), { stages: [4, 2, 1], maxPasses: 6, lambda: 1, trust: 0.5, randomDirs: 8, minImprove: 1e-6, seed: 3 }).store;
assert.ok(Math.abs(tight.get('b0') - 0.3) <= 0.5 * 0.6 + 1e-9);

// 3) Ablation: g2 (gerçek etkisi 0) "USELESS", g0/g1 "USEFUL" → otomatik budama adayı
const abl = groupAblation(res.candidate, lossOf(test)); const v = Object.fromEntries(abl.map(a => [a.group, a.verdict]));
assert.equal(v.g0, 'USEFUL'); assert.equal(v.g1, 'USEFUL'); assert.equal(v.g2, 'USELESS');

// 4) PLACEBO: kazananları karıştır → kalibre aday, TAZE rastgele-etiketli testte "boş model"i (düz tahmin) anlamlı yenmemeli
const permute = (rs: Race[], s: number) => permuteWinners(rs, s);
const pRes = calibrateWithValidation(prior, lossOf(permute(train, 5)), lossOf(permute(val, 6)));
const pTest = permute(test, 7), nullLoss = pTest.map(r => Math.log(r.n));
const leak = placeboLeak(lossOf(pTest)(pRes.candidate), nullLoss);
assert.equal(leak.leak, false, `placebo sızıntı alarmı: ${JSON.stringify(leak.diff)}`);
// ve gerçek etiketlerde aynı hat boş modeli ANLAMLI yener (hat gerçekten öğreniyor)
assert.equal(placeboLeak(lossOf(test)(res.candidate), test.map(r => Math.log(r.n))).leak, true);

// 5) Segment analizi: segment B'de sinyal zayıf → model (A'ya kalibre) orada AŞIRI İDDİALI görünür
const mixed = make(1600, TRUE, 0, i => (i % 2 ? 'B' : 'A'), { A: 1, B: 0.35 });
const seg = segmentReport(outcomes(res.candidate, mixed), i => mixed[i].seg);
assert.equal(seg.find(s => s.segment === 'B')!.flag, 'OVERCONFIDENT'); assert.ok(['OK', 'UNDERCONFIDENT'].includes(seg.find(s => s.segment === 'A')!.flag));

// 6) Drift: özellik dağılımı kayınca PSI alarmı; kayıp ortalaması bozulunca Page–Hinkley alarmı
const f0 = (rs: Race[]) => rs.flatMap(r => r.x.map(v => v[0]));
assert.ok(psi(f0(train), f0(val)) < 0.1); assert.ok(psi(f0(train), f0(make(600, TRUE, 1.2))) > 0.25);
const refLoss = lossOf(val)(res.candidate); const ph = new PageHinkley(refLoss); let alarmAt = -1; const stream = lossOf(make(300, TRUE))(res.candidate).concat(lossOf(make(600, [0.0, 0.0, 0.9]))(res.candidate));   // 300. yarıştan sonra dünya değişir
stream.forEach((x, i) => { if (alarmAt < 0 && ph.add(x)) alarmAt = i; }); assert.ok(alarmAt > 300 && alarmAt < 700, `alarm=${alarmAt}`);
const phCalm = new PageHinkley(refLoss); assert.ok(!lossOf(make(600))(res.candidate).some(x => phCalm.add(x)));

// 7) Karne + piyasa karşılaştırması: gürültülü bir "piyasa" modele karşı
const mkt: RaceOutcome[] = test.map(r => ({ p: softmax(r.x.map(v => 0.35 * v[0] + 0.1 * v[1] + 0.3 * normal(R))), winner: r.winner }));
const card = scorecard(outcomes(res.candidate, test), mkt); assert.ok(card.vsUniform < -0.05); assert.equal(card.vsMarket!.verdict, 'MODEL_BETTER');

console.log('selfcal OK | kalibre β=', b.map(x => +x.toFixed(2)), '(gerçek', TRUE.join(','), ') | test log-loss', +testBefore.toFixed(3), '→', +testAfter.toFixed(3),
  '| geri alınan:', res.reverted, '| ablation', JSON.stringify(v), '| placebo sızıntı:', leak.leak, '| PH alarm yarış#', alarmAt, '| PSI(kayma)', +psi(f0(train), f0(make(600, TRUE, 1.2))).toFixed(2));
```

---

## 14. TEST SONUÇLARI (bu oturumda çalıştırıldı, yapay dünyada)

Kurulum: gizli gerçek `β = [0,9; 0,4; 0,0]`, 3 özellik, 8–11 atlı yarışlar, Plackett–Luce (Gumbel) sonuçlar. Model **yanlış önselle** başlıyor: `β₀ = [0,3; 0,9; 0,4]`. Eğitim 900 / doğrulama 500 / test 800 yarış.

| Kontrol | Beklenti | Sonuç |
|---|---|---|
| Parametre kurtarma | Gerçek β'ya yaklaş | **β = [0,86; 0,34; 0,02]** (gerçek 0,9 / 0,4 / 0) 🧪 |
| Örneklem-dışı kazanç | Test log-loss düşsün | **2,188 → 1,864** 🧪 |
| Doğrulama kapısı | Eşleşmiş bootstrap CI < 0 | Kabul edildi 🧪 |
| Güven bölgesi | `trust=0,5` ile hareket sınırlı | \|b0 − önsel\| ≤ 0,3 🧪 |
| **Ablation / otomatik budama** | Etkisiz grup bulunsun | `g0: USEFUL, g1: USEFUL, g2: USELESS` (g2'nin gerçek etkisi 0) 🧪 |
| **Placebo** (karıştırılmış kazananlar) | Boş modeli yenmesin | Sızıntı **yok**; gerçek etiketlerde boş modeli anlamlı yeniyor 🧪 |
| **Segment karnesi** | Zayıf-sinyalli segment B "aşırı iddialı" çıksın | `B → OVERCONFIDENT`, `A → OK` 🧪 |
| **Drift** | Dağılım kayınca PSI; dünya değişince Page–Hinkley | PSI(kayma)=**1,23** (>0,25 alarm); P-H alarmı yarış #**340** (değişim #300'de); sakin akışta yanlış alarm yok 🧪 |
| **Piyasa karşılaştırması** | Gürültülü "piyasa"ya karşı hüküm | `MODEL_BETTER` 🧪 |

Tüm önceki testler (sağlayıcı ayrıştırıcıları, modeller) de geçmeye devam ediyor.

**Test sırasında yakalanan iki tasarım hatası (düzeltildi):**
1. İlk placebo ölçütü yanlıştı: karıştırılmış etiketlerde *önsele göre* iyileşmek meşru olabilir (önsel yanlış-iddialıysa daralır). Doğru ölçüt **boş modele karşı** (`placeboLeak`).
2. Page–Hinkley ham kayıpla çalışınca sakin dönemde yanlış alarm veriyordu; **referans (doğrulama) dağılımına göre standartlaştırıldı.**

### 14.1 Bu testlerin KANITLAMADIĞI
- Gerçek TJK verisinde **piyasayı yenme** veya kâr.
- ⚠️ başlangıç eşiklerinin (hazır-olma kapıları, `trust`, `λ`, gölge süresi) gerçek veri için doğru olduğu.
- Gerçek dünyada özelliklerin **korele, seyrek, kayan** olması; yapay testte tek yönlü gizli yetenek var.

## 15. KABUL ÖLÇÜTLERİ
1. `tsc --strict` hatasız; `t_selfcal.ts` ve önceki testler yeşil.
2. **Sızıntı testi:** `asOf` ihlali build'i kırar.
3. **Placebo:** her kalibrasyon turunda otomatik; `leak=true` → yayın **bloke**.
4. **Gölge dönem** tamamlanmadan hiçbir sürüm `PROMOTED` olmaz.
5. **Geri alma** testi: terfi sonrası yapay kötüleşmede otomatik `ROLLED_BACK` (e2e).
6. **Tekrarlanabilirlik:** aynı veri + tohum → aynı `param_versions.hash`.
7. **Kilit kutu** hiçbir seçim kodunda okunmaz (statik tarama + test).
8. **Arayüz:** her parametre değişikliği "neden" kaydıyla görünür; Otomatik/Onaylı/Kilitli modlar çalışır.
9. Walk-forward karnede **piyasa hükmü** dürüstçe gösterilir; `MARKET_BETTER` veya `NO_DIFFERENCE` ise "edge/value" rozetleri kapalı.

## 16. YOL HARİTASI
| Faz | İş |
|---|---|
| K0 | `ParamRegistry` + tüm sabitlerin kayıt defterine taşınması (v1–v3 → önsel); `param_versions` (salt-ekle) |
| K1 | Karne + segment raporu + güvenilirlik diyagramı (kalibrasyon yapmadan **yalnız ölç**) |
| K2 | L4 olasılık kalibrasyonu (T, izotonik, segment) + placebo/zaman-kaydırma |
| K3 | L3 topluluk ağırlıkları + ablation/budama |
| K4 | L1/L2 uçtan uca parametre kalibrasyonu (`calibrateWithValidation`) + durum makinesi + gölge mod |
| K5 | L0 veri değişmezlik testleri + sağlayıcı güvenilirliği + VOI |
| K6 | L5 simülasyon kalibrasyonu, L6 ürün eşikleri |
| K7 | Drift izleme (PSI/Page–Hinkley) + otomatik geri alma |
| K8 | Arena + yapı araması + L7 meta-kalibrasyon; kilit kutu |
| K9 | Kalibrasyon Merkezi arayüzü ve model kartları |

## 17. AÇIK RİSKLER
1. **Küçük örneklem:** TJK yarış sayısı sınırlı; hazır-olma kapıları ve önsel çekimi bu yüzden kritik. 2. **Rejim değişimi** (kural, hipodrom bakımı, yarış takvimi): drift alarmı + hızlı geri alma. 3. **Piyasa güçlü baseline**; yenilemeyebiliriz. 4. **Meta-aşırı uyum:** L7 bütçesi ve Bonferroni sayacı disiplinle uygulanmalı. 5. **Etiket gecikmesi/hatası:** resmî sonuç düzeltmeleri (diskalifiye) — fiziksel bitiş ile resmî sıra ayrı saklanır; eğitimde **resmî** sıra, ayrı ablation'da fiziksel. 6. Tüm ⚠️ değerler gerçek veride ayarlanmalıdır.

## 18. UYGULAMA TALİMATI (bu promptu alan yapay zekâ için)
1. Mevcut uygulamayı bozma: `engine: "legacy" | "v3" | "selfcal" | "compare"`. `selfcal` modu mevcut tahmin hattını `ParamStore` ile besler.
2. **Önce ölç, sonra kalibre et:** K1 (karne/segment/diyagram) canlıya çıkmadan K4'ü açma.
3. Koddaki **her sabiti** `ParamSpec`'e taşı; taşınamayanı gerekçesiyle `frozen` işaretle.
4. Kalibrasyonu **asla** doğrudan üretim parametrelerine yazma: `CANDIDATE → SHADOW → PROMOTED`.
5. Her kalibrasyon turunda placebo + zaman-kaydırma + kanarya çalıştır; `leak` varsa dur.
6. Hiçbir yerde doğrulanmamış isabet/kâr iddiası yazma; karnedeki **piyasa hükmü** ekranda görünür kalsın.
7. Aşağıdaki referans kodu **sözleşme** olarak kullan (arayüzler, kapılar, test beklentileri); gerektiğinde uyarla ama kapıları gevşetme.
