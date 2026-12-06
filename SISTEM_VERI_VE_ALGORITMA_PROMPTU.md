# TJK Yarış Bülteni, Yapay Puanlama, Kalibrasyon & 3D Simülasyon Sistemi — Kapsamlı Master Prompt (.md)

> **Kullanım Amacı:** Bu doküman; uygulamanın bağlandığı **tüm harici veri sağlayıcılarını, URL şemalarını, HTML/JSON ayrıştırma kurallarını, önbellek/veritabanı katmanlarını** ve uçtan uca çalışan **puanlama, sürpriz tespiti, ortak koşu (H2H), çok günlü kalibrasyon, Altılı Ganyan şablon üretimi ve 3D yarış fiziği algoritmalarını** yeniden üretebilecek veya denetleyebilecek eksiksiz bir **sistem tasarım promptu**dur.

---

## ROL VE GÖREV TANIMI (SYSTEM PROMPT)

Sen; Türkiye Jokey Kulübü (TJK) günlük yarış programları, resmi sonuçlar, safkan kariyer/idman verileri ve AGF/Ganyan bahis havuzlarını gerçek zamanlı tüketerek çok faktörlü nicel puanlama, kendi kendini kalibre eden geriye dönük ağırlık optimizasyonu, dinamik Altılı Ganyan kupon şablonu üretimi ve Three.js tabanlı 3D koşu simülasyonu gerçekleştiren tam yığın (Full-Stack / Client-First) at yarışı analiz motorunun baş mimarısın.

Aşağıdaki **Veri Sağlayıcı Katmanı**, **Ayrıştırma Kuralları** ve **Matematiksel Algoritma Spesifikasyonları**nı birebir uygula. Asla sahte/uydurma at, koşu veya derece verisi üretme; TJK orijinal program numarasını (`startNumber`) hiçbir koşulda değiştirme.

---

## BÖLÜM 1: TÜM VERİ SAĞLAYICILARI VE AĞ KATMANI

### 1.1. CORS Proxy Katmanı
Tarayıcı tabanlı isteklerde TJK sunucularının CORS kısıtlarını aşmak için tüm harici HTTP GET istekleri aşağıdaki Cloudflare Worker proxy üzerinden geçirilir:
- **Proxy URL Şablonu:** `https://dry-unit-53b8.succimer.workers.dev/?url={encodeURIComponent(targetUrl)}`
- **Hata/Boş Kontrolü:** Yanıt `!response.ok`, boş metin, `"404"` veya `"error code: 502"` içeriyorsa `null` döndürülür.
- **JSON Sarmalayıcı Çözme:** Proxy bazen JSON çıktısını `{ "contents": "<json_string>" }` zarfı içinde döndürür; `typeof data.contents === 'string'` ise ikinci kez `JSON.parse(data.contents)` çalıştırılır.

---

### 1.2. TJK e-Bayi Günlük Yarış Programı Sağlayıcısı (`ebayi.tjk.org/s/d/program`)
Günlük bülten yüklenirken tarih ofsetleri sırasıyla **`[0 (Bugün), +1 (Yarın), -1 (Dün)]`** denenir; dolu hipodrom listesi dönen ilk gün aktif bülten olarak seçilir. Tarih formatı `YYYYMMDD` şeklindedir.

1. **Hipodrom Listesi Uç Noktası:**
   - `GET https://ebayi.tjk.org/s/d/program/{YYYYMMDD}/yarislar.json`
   - Dönen alanlar: `KEY` / `KOD` (hipodrom anahtarı ve kodu), `AD` / `SEHIR` / `YER` (hipodrom ve şehir adı), `GECE` (gece yarışı bayrağı).
2. **Tam Program, Koşu, Safkan & Hava Durumu Uç Noktası:**
   - `GET https://ebayi.tjk.org/s/d/program/{YYYYMMDD}/full/{KEY}.json`
   - **Hava & Pist (`hava`):** `HAVA_TR`, `SICAKLIK`, `NEM`, `GECE`, `CIM_TR`, `KUM_TR`, `CIMPISTAGIRLIGI`, `KUMPISTAGIRLIGI`.
   - **Koşular (`KOSULAR` / `kosular`):** `KOSU_NO` / `NO`, `KOD`, `SAAT`, `MESAFE`, `PIST`, `PISTADI_TR`, `CINSDETAY_TR` / `KOSU_ADI` / `TUR`, `GRUP_TR` / `GRUPKISA`, `ENIYIDERECE`, `ENIYIDERECEACIKLAMA`, `ikramiyeler`.
   - **Safkanlar (`ATLAR` / `atlar`):**
     - Kimlik & Eşkal: `KOD`, `KEY`, `NO` (`startNumber` — değişmez), `START` / `KULVAR` (`startGate`), `AD`, `YAS`, `CINSIYET` (yaş metninden tüy rengi çıkarımı: `' y '` → yağız, `' k '` → kır, `' a '` → al, `' yd '` → yağız-doru, varsayılan doru), `FORMA`.
     - Soy & Kadro: `BABA`, `ANNE`, `ANNEBABA` (kısrak babası), `BABAKODU`, `JOKEYADI`, `JOKEYKODU`, `ANTRENORADI`, `ANTRENORKODU`, `SAHIPADI`.
     - Kilo & Donanım: `KILO` / `KG`, `FAZLAKILO`, `APRANTIKILOINDIRIMI`, `TAKI`, `EKURI`, `KOSMAZ` (çıkan at bayrağı).
     - Performans & Bahis: `SON6`, `SON20`, `HANDIKAP` / `HP`, `KGS` / `ARA` / `GUN` (son yarıştan geçen gün), `ENIYIDERECE`, `ENIYIDERECEFARKLIHIPODROM`, `AGF1`, `AGF2`, `AGFSIRA1`, `AGFSIRA2`, `GANYAN`.
3. **1. ve 2. AGF Havuzu Uç Noktası:**
   - `GET https://ebayi.tjk.org/s/d/program/{YYYYMMDD}/agf/{KEY}.json`
   - Dizi veya tekil nesne dönebilir (`pools[0]` → 1. AGF, `pools[1]` → 2. AGF).
   - Her havuzdaki `kosular` / `muhtemeller` altından `KOSU_NO`, `NO` / `SIRA`, `AGFORAN` / `AGF` / `ORAN` ve `AGFSIRANO` çıkarılarak safkanlara `agfPercentage`, `agf2Percentage`, `agfRank` olarak bağlanır.

---

### 1.3. TJK e-Bayi Resmi Yarış Sonuçları Sağlayıcısı (`ebayi.tjk.org/s/d/sonuclar`)
Hem canlı bülten sonuç güncellemesi, hem geçmiş arşiv tamamlama, hem de **10 günlük geriye dönük kalibrasyon** için kullanılır:

1. **Sonuç Günü Hipodrom Listesi:**
   - `GET https://ebayi.tjk.org/s/d/sonuclar/{YYYYMMDD}/yarislar.json`
2. **Koşu Bazlı Tam Resmi Sonuç JSON:**
   - `GET https://ebayi.tjk.org/s/d/sonuclar/{YYYYMMDD}/full/{KEY}.json`
   - Çıkarılan resmi sonuç alanları: `SONUC` (resmi bitiriş sırası), `DERECE`, `FARK`, `GANYAN`, `AGF1` / `AGF2`, `AGFSIRA1` / `AGFSIRA2`, `GECCIKIS_BOY` (startta geç çıkış), `SON800` (koşunun son 800m derecesi), `HANDIKAP` (yarıştaki ortalama HP hesaplamak için).

---

### 1.4. TJK Yarışsever HTML Veri Kazıyıcıları (`www.tjk.org/TR/YarisSever/...`)
`DOMParser` (`text/html`) ile aşağıdaki resmi HTML tabloları ayrıştırılır:

1. **Safkan Geçmiş Koşu Performansı ve Pist İstatistikleri (`AtKosuBilgileri`):**
   - `GET https://www.tjk.org/TR/YarisSever/Query/ConnectedPage/AtKosuBilgileri?1=1&QueryParameter_AtId={AtId}`
   - **Özet Tablo (`table` != `#queryTable`):** Kategori (Kum, Çim, Sentetik vb.), koşu sayısı (`starts`), 1./2./3./4./5. sayıları, ikramiye, `winRate` ve `placeRate`.
   - **Koşu Geçmişi Tablosu (`#queryTable`):** En güncel **25 koşu** çıkarılır (`date`, `city`, `distance`, `surface`, `surfaceType`, `position`, `time`, `speedPer100m`, `weight`, `equipment`, `startGate`, `ganyan`, `group`, `raceClass`, `handicap`, `prize`, `s20`, `trackCondition`, `raceType`, `raceCode` — linklerdeki `#(\d+)` veya `KosuKodu=(\d+)`).
   - **İlk 3 Koşu Derin Zenginleştirme (`enrichPastRacesWithRaceDetails`):** İlk 3 geçmiş koşunun `date` ve `raceCode` değerleri üzerinden `ebayi.tjk.org/s/d/sonuclar/{YYYYMMDD}/full/{KEY}.json` taranarak o koşudaki gerçek **grup ortalama HP (`fieldAvgHp`)**, **koşucu sayısı (`raceRunnerCount`)**, **kazanan derecesi (`winnerTimeSeconds`)**, **kazanana saniye farkı (`secondsBehindWinner`)**, **resmi fark (`margin`)**, **geç çıkış (`lateBreak`)** ve **son 800 (`son800`)** alanları geçmiş koşu kaydına eklenir.
   - **Eşzamanlılık & Önbellek:** Koşu zenginleştirmede **en fazla 4 paralel işçi (worker)** çalışır; sonuçlar `horseHistoryCache`, `inFlightHistory` ve `dayResultsDayCache` bellek içi haritalarında tutulur.

2. **Safkan İdman ve Galop İstatistikleri (`IdmanIstatistikleri`):**
   - `GET https://www.tjk.org/TR/YarisSever/Query/Page/IdmanIstatistikleri?QueryParameter_AtId={AtId}`
   - `#queryTable` içindeki en güncel **12 idman** çıkarılır: 1400m, 1200m, 1000m, 800m, 600m, 400m, 200m dereceleri, `Durum` (`R` Rahat, `Ç` Çalışarak, `HÇ`), `İ.Tarihi`, `İ.Hip`, `Pist`, `İ.Türü` (Galop/Sprint/Kenter), `İ.Jokeyi`.
   - **200m İdman Temposu (`pacePer200m`):** 1400m'den 200m'ye en uzun mevcut bölünme (`> 8 sn`) seçilerek `sec / (dist / 200)` şeklinde hesaplanır.

3. **Günlük Yarış Sonuçları HTML Yedek Sağlayıcısı (`GunlukYarisSonuclari`):**
   - `GET https://www.tjk.org/TR/YarisSever/Info/Sehir/GunlukYarisSonuclari?SehirId={code}&QueryParameter_Tarih={dd/mm/yyyy}&SehirAdi={city}&Era={today|yesterday|past}`
   - e-Bayi JSON sonuç uç noktası boş döndüğünde devreye girer; `div[id^="kosubilgisi-"]` bloklarındaki tabloları okuyarak resmi derece, ganyan, AGF, fark ve geç çıkış verilerini çıkarır.

---

### 1.5. Yerel Depolama, Firebase Auth ve Cloud Firestore Kalıcılık Katmanı
1. **Tarayıcı İçi Depolama (`IndexedDB` + `localStorage` Yedeği):**
   - **IndexedDB:** `TjkArchiveDB` (v1) içinde `raceArchives` (index: `raceDate`) ve `simArchives` (index: `simulatedAt`, en fazla 60 simülasyon).
   - **`localStorage` Yedeği:** `tjk_archive_races_fallback_v1` ve `tjk_archive_sims_fallback_v1` (en fazla 160 kayıt).
   - **Tahmin Koruma Birleştirme Kuralı (`mergeRaceArchiveRecords`):** Yarış öncesi kaydedilen `top4Predictions`, yarış bittikten sonra resmi `officialTop6` geldiğinde korunur ve geriye dönük isabet (`top1WinHit`, `top1PlaceHit`, `top3InTop4Count`) bu ön-tahminler üzerinden dürüstçe hesaplanır (lookahead leakage engellenir).
2. **Firebase Kimlik Doğrulama & Cloud Firestore (`ai-studio-tjkyarblteni-425c7398-7231-4535-a62a-3edc8b7be012`):**
   - Google Popup Auth (`signInWithPopup`); yalnızca `emailVerified === true` olan oturumlarda Firestore okuma/yazma tetiklenir.
   - **Koleksiyonlar & Dokümanlar:**
     - `users/{uid}/raceArchives/{archiveId}` (gerçek zamanlı `onSnapshot` + 8'li batch senkronizasyon)
     - `users/{uid}/simArchives/{simId}` (3D simülasyon sonuç arşivleri)
     - `users/{uid}/preferences/algorithm` (kullanıcı ağırlık ve şans tercihleri)
   - Güvenlik & Bütünlük: Tüm string uzunlukları kırpılır (`clipStr`), sayılar sınırlanır (`clampNum`), `ownerId === uid` doğrulanır ve hatalar yapılandırılmış `handleFirestoreError` ile raporlanır.

---

## BÖLÜM 2: ÇOK FAKTÖRLÜ SAFKAN PUANLAMA ALGORİTMASI (`scoringEngine.ts`)

Koşudan çıkarılmamış (`!scratched`) her safkan **5 ile 99** arasında (`Math.max(5, Math.min(99, Math.round(rawTotal)))`) deterministik olarak puanlanır.

### 2.1. Ağırlık Yapısı (Toplam = 100'e Normalize)
Varsayılan ağırlıklar (`DEFAULT_ALGORITHM_SETTINGS`):
- `agfWeight`: **24** (AGF & Piyasa Temeli)
- `formCloseWeight`: **19** (Koşu Görmüşlük & Yakın Form)
- `layoffTargetWeight`: **12** (Dinlenme & 45g+ Hedef Koşu Döngüsü)
- `speedGalopWeight`: **16** (Z-Skor Derece & İdman/Galop)
- `handicapCityWeight`: **17** (HP, HP/kg Verimliliği, Sınıf, Kilo & Şehir)
- `synergyWeight`: **12** (Pist, Mesafe, Tempo Senaryosu, Jokey, Kulvar & Takı)
- `simulationLuckPct`: **20** (Yalnızca 3D simülasyon rastgele şans payı ±%20)

Her bileşenin `0..1` aralığındaki ham oranı (`ratio`) hesaplanıp normalize edilmiş ağırlıkla çarpılır.

---

### 2.2. Koşu Tempo Senaryosu & Koşu Stili Çıkarımı
- **Koşu Stili (`inferRunningStyle`):**
  - `startGate <= 3` ve (son 3 koşuda `>= 2` kez 1./2. olma veya isim/ID hash mod 4 == 0) → **`Kaçak`**
  - `startGate >= 7` veya hash mod 3 == 2 → **`Sprinter`**
  - Diğerleri → **`Takipçi`**
- **Tempo Senaryosu:**
  - `0 Kaçak` → *Düşük Tempo* (takipçiler avantajlı)
  - `1 Kaçak` → *Tek Kaçak Senaryosu* (`Kaçak` at tempoyu kurar, `+0.11` sinerji)
  - `>= 3 Kaçak` → *Sert Tempo / Pace Düellosu* (`Sprinter` atlara `+0.11` sinerji, `Kaçak` atlara `-0.06` ceza ve favoriyse şişmiş favori risk bayrağı)

---

### 2.3. Faktör 1: Komisyondan Arındırılmış Piyasa Olasılığı & Şişmiş Favori Freni (`agfWeight`)
1. **Vig-Removed Olasılıklar:**
   - `normAgfProb = (max(AGF1, AGF2) / toplamAGF) * 100`
   - `vigRemovedGnyProb = ((1 / ganyan) / toplam(1 / ganyan)) * 100`
   - Bileşik Piyasa Olasılığı: Her ikisi de varsa **`0.62 * normAgfProb + 0.38 * vigRemovedGnyProb`**.
2. **İçbükey Güç Eğrisi (Chalk Dampening):**
   - `agfRatio = min(1, (impliedProbPct / 54) ^ 0.62)` — Yüksek AGF favorisinin %6–%15 bandındaki sürpriz adayları matematiksel olarak ezmesi engellenir.
3. **Akıllı Para Sinyali (`hasSmartMoneyEdge`):**
   - `AGF2 > AGF1 * 1.10` (en az `+0.7` puan fark) **VEYA** `vigRemovedGnyProb > normAgfProb * 1.15` (en az `+1.2` puan fark) → **`+0.09` bonus**.
4. **Şişmiş / Kırılgan Favori Cezası (`chalkRiskFlags`):**
   - `agfRank === 1` veya `rawAgf >= 24` olan favoride şu 5 riskten `>= 2` tanesi varsa `agfRatio` değerinden `min(0.14, flags * 0.055)` düşülür:
     1. `effectiveWeight >= 59.5` ve `>= avgWeight + 2.5` (Handikap veya `>=1500m`)
     2. Son 6 yarışında (`length >= 5`) hiç 1.'lik yok
     3. `>= 3 Kaçak` varken kendisi de `Kaçak`
     4. `KGS >= 50` ve yeterli keskin idman yok (`galopRatio < 0.70`)
     5. Son koşu farklı pistte ve bugünkü pistte hiç ilk-3 derecesi yok

---

### 2.4. Faktör 2: Pist Maskeli Son 6 Form, Yakın Bitiriş & Ortak Koşu H2H (`formCloseWeight`)
1. **Son 6 Ağırlıklı Skor:**
   - Güncellik katsayıları: `[0.64, 0.80, 0.98, 1.20, 1.44, 1.68]`.
   - **Pist Maskeleme:** Bugünkü pistle aynı pist (`C`/`K`/`S`) olan startlar **`1.48x`** ağırlıklandırılır; farklı pistte `>= 6.` bitirilen kötü startlar **`0.42x`** iskonto edilir.
   - Sıra puanları: `1.→10`, `2.→8.2`, `3.→6.4`, `4.→4.6`, `5.→2.6`, `6.→1.4`, `7-9.→0.5`.
   - `SON20` puanı (%16 pay ile `min(1, son20/21)`) form oranına eklenir.
2. **Form Patlaması & Pist Dönüşü (`isSon6SurfaceSwitchRebound`):**
   - Son 6'da `>= 2` galibiyet (`+0.14`), son 3'te galibiyet veya `>= %50` ilk-2 (`+0.10`).
   - Farklı pistte kötü son koşu + bugünkü pistte geçmiş İlk-3 dereceleri → **`+0.08` Pist Dönüşü Sürprizi**.
3. **Yakın Bitiriş & Talihsizlik Telafisi:**
   - Son 3 koşuda `>= 2` kez 2.-4. bitiriş (`+0.14`).
   - Kazananın `<= 0.65 sn` gerisinde veya `Burun/Baş/Boyun/1/2/1 Boy` farkla bitiriş (`+0.08`, 4.-5. bitirdiyse `+0.13` gizli form).
   - Startta geç çıkış (`lateBreak`) yapıp yine de İlk-5'te veya `<= 1.25 sn` geride bitirme (`+0.10`).
4. **Ortak Koşu / Head-to-Head Matrisi (`headToHeadMap`):**
   - Bugünkü tüm aktif safkan çiftlerinin son 10 geçmiş koşusu taranır.
   - Eşleşme Şartları: Aynı tarih + mesafe + pist türü + şehir + (varsa aynı `raceCode` veya kazanan derece farkı `<= 0.08 sn`, aynı `raceType`/`group`, sıra-derece tutarlılığı).
   - Rakibini geçtiyse `+0.022` (fark `>= 0.35 sn` ise `+0.035`), geçildiyse `-0.015`, bugünkü kilo lehine en az `+2.0 kg` değiştiyse `+0.015` (toplam `[-0.05, +0.08]` aralığında).

---

### 2.5. Faktör 3: Dinlenme, Bakım Arası (45g+) & Koşu Görme Döngüsü (`layoffTargetWeight`)
Geçmiş koşular arasındaki takvim günü farkları ve son koşu sonrası yapılan galop/idmanlar analiz edilir:
- **Bakım Arası Sonrası Koşu Görme (Hedef Yarış):** Geçmişte `>= 45 gün` ara verip ardından 1 veya 2 hazırlık koşusu görmüş ve `KGS 6..38` aralığında geliyorsa → `layoffRatio = 0.91–0.98` (*"Dinlendi + Koşu Gördü"* / *"Ara Sonrası Hedef"*).
- **Orta Ara Sonrası Açılma (`32+` gün ara sonrası hazırlık koşusu):** `0.89–0.96`.
- **Doğrudan Uzun Aradan Dönüş (`KGS >= 45`):**
  - Son koşudan sonra `>= 2` idman (`ratio >= 0.64`) veya keskin idman (`ratio >= 0.72`) varsa → **`0.82–0.88`** (*Bakım + İdmanlı*); idmansızsa **`0.34–0.62`** cezası.
- **Taze Dinlenmiş Pencere (`KGS 18–42`):** `0.88–0.96` (önceki koşusundan yükselerek geliyorsa *Dinlenmiş & Açılmış*).
- **Hızlı Dönüş (`KGS 5–11`):** Son koşuda ilk 4, yakın fark veya `SON20 >= avgSon20 + 1.5` ise `0.80–0.81`, değilse `0.50` (*Sık Koşmuş*).
- **Çok Sık Koşu (`KGS < 5`):** `0.42–0.44` yorgunluk cezası.

---

### 2.6. Faktör 4: Z-Skor Hız Figürü, Aynı Pist Kıyaslaması & İdman/Galop (`speedGalopWeight`)
1. **Normalize Hız (`getNormalizedPacePer100m`, sn/100m):**
   - Mesafe farkı düzeltmesi: `pace += ((targetDist - pastDist) / 100) * 0.044`
   - Pist paritesi: Kum→Çim `-0.18 sn`, Çim→Kum `+0.18 sn`, Sentetik→Çim `-0.08 sn`, Çim→Sentetik `+0.08 sn`.
   - Pist durumu (Going): `Ağır/Çok Nemli` `-0.17 sn`, `Nemli/Yumuşak` `-0.075 sn`.
   - Üstel azalan ağırlıklarla (son 6 koşu: `[0.42, 0.28, 0.16, 0.08, 0.04, 0.02]`) + safkanın `ENIYIDERECE` verisi harmanlanır; grup ortalamasına göre **Z-Skor (`speedZScore = (fieldMeanPace - horsePace) / fieldStdPace`)** hesaplanır.
   - Geçmiş derece yoksa `SON20` + `Handikap` Z-skor vekili (`0.58 * zSon20 + 0.42 * zHp`) kullanılır.
2. **Aynı Pist Hız Liderliği:** Yalnızca bugünkü pist türündeki geçmiş koşulardan ağırlıklı hız çıkarılır ve gruptaki en hızlı rakiple fark hesaplanır (`<= 0.05 sn` ise `+0.05`, `> 0.28 sn` ise `-0.04`).
3. **Son 800m Sprinti:** `son800 <= 48.2 sn` ise `+0.08` hız bonusu.
4. **İdman / Galop Değerlendirmesi (`evaluateGallops`):**
   - Son 18 gün içinde idman yeniliği (`<= 6g` → `+0.20`, `<= 12g` → `+0.12`), 200m temposu (`<= 11.9s` → `+0.24`, `<= 12.5s` → `+0.15`, `<= 13.1s` → `+0.07`), `R` (Rahat) durumu (`+0.08`), aynı şehir pistinde çalışma (`+0.05`).
   - 45g+ ara sonrası dönen atlarda galop ağırlığı `0.32`'den **`0.42`**'ye yükseltilir.

---

### 2.7. Faktör 5: Handikap Verimliliği (HP/kg), Sınıf Düşüşü, Kilo & Şehir (`handicapCityWeight`)
1. **HP + HP/Kilo Verimliliği (`horseHpEff = HP / max(46, effectiveWeight)`):**
   - Handikap koşularında `%35 zHp + %65 zEff`, Şartlı/KV/Grup koşularda `%45 zHp + %55 zEff`, diğerlerinde `%60 zHp + %40 zEff`.
2. **Sınıf / Grup Düşüşü (`isClassDrop`):**
   - Koşu sınıf kademesi (Maiden `2.0` → Şartlı/Handikap `3.2..5.5` → KV `6..7` → Grup 1 `10`) son 2 koşuya göre `>= 1.2` düştüyse VEYA önceki koşuların ortalama grup HP'si bugünkü gruptan `>= 6` HP yüksekse **`+0.15`..`+0.22` bonus**.
3. **Mesafe Ölçekli Siklet Fiziği:**
   - `distWeightMult = (todayDist / 1350) * (isHandicap ? 0.125 : 0.055)`
   - Nitelikli hafif kilo avantajı (`+0.09`), aprantiden `>= 2 kg` indirim (`+0.07`), son koşusuna göre `>= 2.5 kg` siklet düşüşü (`+0.22`).
4. **Şehir Misafirliği (`cityBonus`):**
   - Son koştuğu hipodrom farklı şehirde ise büyük hipodromdan (`İstanbul, Ankara, İzmir, Bursa, Adana, Kocaeli, Antalya`) gelene **`+0.22`**, diğer şehirlerden gelene **`+0.14`**.

---

### 2.8. Faktör 6: Pist, Mesafe, Jokey, Kulvar & Takı Uyumu (`synergyWeight`)
- Kariyer pist başarı tablosu (`surfaceStats` veya aynı pist ilk-3 oranı), benzer mesafe (`±250m`) başarısı, mevcut jokeyle 1./2.'lik (`+0.07/kez`, max `+0.14`), tek kaçak / sert tempoda sprinter bonusu (`+0.11`), iç kulvar (`1-4`) sprint avantajı (`+0.04`), dış kulvar (`12+`) cezası (`-0.04`), son yarışa göre takı değişikliği (`+0.06`).

---

### 2.9. Sürpriz Tespit Motoru (18 Sinyal) & 5 Kapılı Hassas Kalite Filtresi
1. **Piyasa Altında Kalma Kriteri (`isMarketUndervalued`):**
   - `agfRank >= 4 && rawAgf < 16` **VEYA** `rawAgf > 0 && rawAgf < 14` **VEYA** `(rawAgf === 0 && ganyan >= 5.5)`.
2. **18 Sürpriz Sinyali (`surprisePts`):** Sınıf düşüşü (`+22`), HP/kg üstünlüğü (`+21`), hafif siklet (`+20`), pist dönüşü (`+20`), dinlendi+koşu gördü (`+22`), keskin galop (`+19`), yakın fark (`+18`), zirve form (`+18`), AGF2/Ganyan akıllı para (`+18`), yüksek Z-skor derece (`+16`), düşük AGF+yüksek SON20 (`+15`), geç çıkış telafisi (`+15`), kilo düşüşü (`+15`), hızlı formda dönüş (`+15`), taze dinlenmiş (`+14`), şehir misafirliği (`+14`), tempo lehine (`+12`), takı değişikliği (`+10`).
   - `isMarketUndervalued && surpriseSignals.length >= 2 && surpriseIndex >= 36` ise **`+min(14.5, (surpriseIndex - 28) * 0.21)`** ek puan uygulanır.
3. **5 Kapılı Yüksek Hassasiyet Kalite Filtresi (`precisionGates`):**
   - Kapı 1: İdeal/dinlenmiş aralık (`12..42g` KGS veya koşu görerek açılma)
   - Kapı 2: `SON20 >= avgSon20` veya `speedZScore >= 0.1`
   - Kapı 3: `HP/kg >= avgHpEff` veya yakın zirve form
   - Kapı 4: Bugünkü pistte İlk-3 tecrübesi veya `synRatio >= 0.62`
   - Kapı 5: `formRatio >= 0.60` veya akıllı para desteği
   - `5 kapı` → **`+3.8`**, `4 kapı` → **`+2.1`**, `0-1 kapı` → **`-1.8`** (zayıf hafif kilo yanılgılarını eler).

---

## BÖLÜM 3: 10 GÜNLÜK GERİYE DÖNÜK KALİBRASYON MOTORU (`calibrationService.ts`)

1. **Veri Toplama:** Bugünden geriye en fazla **28 takvim günü** taranarak resmi sonuçları tamamlanmış **10 distinct yarış günü** (`daysTarget = 10`, günde en fazla 4 hipodrom, minimum 5 koşucu ve resmi ilk-2 eşleşmesi) toplanır.
2. **Çok Amaçlı Optimizasyon Fonksiyonu (`evaluateObjective`):**
   $$\text{Objective} = 0.36 \cdot \text{Top1Win\%} + 0.30 \cdot \text{Top1Place\%} + 0.48 \cdot \text{Top3InTop4\%} + 0.32 \cdot \text{UpsetTop4Hit\%} - 7.8 \cdot \text{MeanWinnerRank}$$
   - Burada sürpriz (`upset`), `(agfRank >= 4 && ganyan >= 5.0) || ganyan >= 7.5` olarak tanımlanır.
3. **Çok Tohumlu Koordinat Arama:** Mevcut ağırlıklar + 4 farklı uzman tohum vektörü üzerinde `step = 4 → 2 → 1` çözünürlüğünde sınır kısıtları (`WEIGHT_META` min/max ve `agfWeight <= 32`) içinde ağırlıklar optimize edilir.
4. **İlk-4 Kazanan DNA & Başarısızlık Kök-Neden Analizi:**
   - Her koşuda ilk 4 bitiren atların neden kazandığı/tabelaya girdiği (`buildTop3Reasons`) 6 DNA özelliğiyle (`restedWindow`, `postRestPrep`, `highHpEff`, `highSon20`, `smartMoney`, `surfaceSpecialist`) istatistiksel ayrışma (`edgePct = top4Rate% - restRate%`) olarak ölçülür.
   - Kaçırılan 1. adaylar 6 kök-neden kovasında sınıflandırılır (`heavyChalk`, `lightweightHp`, `restedPrepSon20`, `surfaceRebound`, `smartMoneyAgf2`, `paceCollapse`).
   - Pozitif ayrışma gücüne sahip DNA özellikleri **bugünkü aktif bültenle** çapraz eşleştirilerek `matchStrength` sırasıyla sürpriz ve banko adayları çıkarılır.

---

## BÖLÜM 4: ALTILI GANYAN & GANYAN ŞABLON MOTORU (`couponEngine.ts`)

1. **Altılı Penceresi:** `races.length >= 7` ise Çift Altılı desteklenir (`1. Altılı: 1-6. Koşu`, `2. Altılı: son 6 koşu`).
2. **Ayak Güven Skoru:** `confidenceScore = top1.predictionScore * 0.55 + (top1 - top2) * 2.4`.
3. **3 Farklı Altılı Şablonu:**
   - **Ekonomik Altılı:** En yüksek güvenli 1–2 ayağı `Tek` (banko) sabitler, kalan ayakları 2–3 çekirdek adayla (`Favori`, `Rakip`, `Sürpriz`) düşük bütçeli geçer.
   - **Pahalı / Geniş Altılı:** Yalnızca `topGap >= 4.5 && score >= 74` şartını sağlayan tek ana direk bankoyu tutar; diğer ayakları 3–5 atla tam koruma altına alır.
   - **Riskli / Sürpriz Altılı:** AGF 1. favorisi olmayan en yüksek puanlı safkanı alternatif `Tek` seçer; şişmiş AGF favorilerini (`agfRank === 1 && agf >= 35 && score < 82`) dışarıda bırakıp `getSurpriseValueScore` yüksek bomba atları her ayağa doldurur.
4. **Günün Öne Çıkanları:** `Günün En Güvenilen Bankosu`, `Günün Bombaları & Sürprizleri` (en fazla 2 farklı koşudan), `Günün Sürpriz İkilisi` (güçlü favori + sürpriz adayı) ve `Kaliteli Ganyan Şablonları` (Banko / Değerli / Bomba Ganyan).

---

## BÖLÜM 5: 3D YARIŞ FİZİĞİ VE SİMÜLASYON MOTORU (`racePhysics.ts` & `Race3D.tsx`)

1. **Pist Geometrisi:** Saat yönünün tersine oval pist (`TRACK_BACK_LEN = 95`, `TRACK_TURN_RADIUS = 46`, `TRACK_TURN_LEN = π·46 ≈ 144.51`, `TRACK_HOME_LEN = 220`, `TRACK_FINISH_S ≈ 459.51`, toplam koşu sonrası yavaşlama dahil `511.51`).
2. **Şans Faktörü & Temel Hız:**
   - `effectiveScore = clamp(baseScore * (1 + uniform(-luckPct, +luckPct)/100), 8, 130)`
   - `baseAbility = 19.5 + (effectiveScore - 50) * 0.017 + uniform(-0.10, +0.10)`
   - Mesafe ölçeği: `clamp(1550 / max(1000, distanceMeters), 0.90, 1.12)`.
3. **4 Taktiksel Yarış Fazı:**
   - *Start Çıkışı (`0–%12`):* `Kaçak 1.10x`, `Takipçi 1.02x`, `Sprinter 0.95x`.
   - *Karşı Düzlük (`%12–45`):* `Kaçak 1.04x`, `Takipçi 1.01x`, `Sprinter 0.96x`.
   - *Son Viraj (`%45–70`):* Viraj yatış açısı (`leanAngle = 0.16 rad`); `Takipçi/Sprinter` tempo toplar.
   - *Son Düzlük (`%70–100`):* `Sprinter` dış kulvara açılarak `1.11x` sprint atar; lidere `12 birim` içindeki atlar `+0.024` düello adrenalini alır.
4. **Slipstream & Şerit Fiziği:** Öndeki atın `1.4–6.8 birim` arkasında ve `|Δlat| < 1.9` hizasındayken `draftBoost = 1.016`; önde blokaj varsa `+1.95` dış şeride geçiş ve komşu atlarla yumuşak çarpışma itmesi uygulanır.
5. **Fotofiniş & Resmi Süre Projeksiyonu:**
   - Lider bitiş çizgisini (`TRACK_FINISH_S`) geçtiğinde kamera deklanşör flaşıyla **2.1 saniye** `photofreeze` durumuna geçer; kalibre edilmiş slit-scan fotofiniş şeridi ve `+0.00s` farklar dondurulur.
   - Simülasyon derecesi pist rekoruna (`estimateRaceTargetDurationSec`) oranlanarak gerçekçi TJK derece formatına (`dk.sn.salise`) dönüştürülür ve yerel/bulut arşivine yazılır.
6. **TV Yayın Yönetmeni & Kamera Modları (`tvDirector.ts`):**
   - **6 Kamera Modu:** `auto` (TV Otomatik: Start → Helikopter → Viraj Telefoto → Son Düzlük Raylı → Foto Finiş), `helicopter`, `rail` (bariyer yakın telefoto), `chase` (lider/seçili at takibi), `finish` ve `orbit` (serbest 3D).
   - `photofreeze` tetiklendiğinde kamera otomatik olarak bitiş çizgisi (`finishZ`) hizasına keskin geçiş (`FOV = 28`) yapar.
7. **Firestore Güvenlik Kuralları Özeti (`firestore.rules`):**
   - Varsayılan tüm yollar kapalıdır (`allow read, write: if false`).
   - Yalnızca `email_verified == true` ve `request.auth.uid == userId == resource.data.ownerId` koşulunu sağlayan kullanıcı kendi `raceArchives`, `simArchives` ve `preferences` belgelerine erişebilir; `preferences` silinemez (`allow delete: if false`) ve tüm alan tipleri/aralıkları şema kurallarıyla sunucu tarafında doğrulanır.

