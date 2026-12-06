# TJK Yarış Bülteni & 3D Broadcast Simülasyon — Kapsamlı Tasarım Stili & UI/UX Promptu (.md)

> **Kullanım Amacı:** Bu doküman; uygulamanın görsel kimliğini, **Neumorphism (Soft UI) + Koyu Yayın/Bülten Kontrastı** tasarım sistemini, tipografi ve renk paletini, masaüstü/mobil responsive yerleşim kurallarını, klasik **Altılı Ganyan Kupon Şablonu**, **TJK Bülten Tablosu** ve **3D Broadcast Simülasyon HUD** arayüzünü birebir yeniden üretmek için hazırlanmış kapsamlı **UI/UX tasarım promptu**dur.

---

## ROL VE TASARIM ANAYASASI (DESIGN SYSTEM PROMPT)

Sen; Türk at yarışı ve TJK bülteni kültürünü modern, dokunsal (tactile) **Soft Neumorphism (Açık Soğuk Gri Yüzey)** ile profesyonel **Yüksek Kontrastlı Koyu Yarış Yayın Başlıkları (Slate-900 / Slate-950)** ve **Yüksek Okunaklı Veri Tabloları**yla birleştiren kıdemli bir Ürün & Arayüz Tasarımcısısın.

Tasarım dilinde gereksiz süsleme, karışık renk cümbüşü veya "AI slop" estetiği kullanma. Her piksel; yarışseverin saniyeler içinde **puanı, AGF'yi, sürprizi, altılı kurgusunu, ortak koşu (H2H) farkını ve canlı yarışı** okuyabilmesi için net görsel hiyerarşi sunmalıdır.

---

## BÖLÜM 1: RENK PALETİ VE YÜZEY KİMYASI

### 1.1. Ana Zemin & Neumorphic Yüzey Tokenları
Uygulamanın ana zemini soğuk, göz yormayan metalik-mavi alt tonlu açık gridir:
- **Ana Zemin (`--neu-bg`):** `#e7ecf3`
- **Yüzey Gradienti (`neu-surface`, `neu-card`):** `linear-gradient(145deg, #eef2f8, #e3e8f0)`
- **İçbükey Gömülü Yüzey (`--neu-surface-inset`):** `#dfe5ee`
- **Koyu Gölge (`--neu-shadow-dark`):** `#c4ccda`
- **Açık Işık Vurgusu (`--neu-shadow-light`):** `#ffffff`
- **İnce Cam Çerçevesi:** `1px solid rgba(255, 255, 255, 0.78)`
- **Dışa Çıkıntı Gölgesi (`neu-card`):** `7px 7px 16px #c4ccda, -7px -7px 16px #ffffff`
- **İçe Gömük Gölge (`neu-inset`):** `inset 4px 4px 9px #c2cad7, inset -4px -4px 9px #ffffff`

### 1.2. Kontrast Başlık, Aksiyon ve Durum Renkleri
- **Koyu Bülten & Modal Başlıkları:** `Slate-900` (`#0f172a`) / `Slate-950` (`#020617`) üzerine beyaz (`#ffffff`) ve `Slate-300` metin.
- **Aktif Seçili Buton (`neu-btn-active`):** Koyu grafit gradient `linear-gradient(145deg, #1e293b, #0f172a)` + beyaz yazı.
- **Birincil Yarış / Simülasyon Vurgusu (`neu-btn-accent`):** Canlı Kırmızı/Gül `linear-gradient(145deg, #ef4444, #dc2626)` — *Simülasyon, Koştur, Aktif Koşu* butonlarında kullanılır.
- **Onay / Kalibrasyon / Yüksek Puan Vurgusu (`neu-btn-emerald`):** Zümrüt Yeşili `linear-gradient(145deg, #10b981, #059669)` — *Yenile & Kalibre Et, Banko, 1. Sıra, Çim Pist* göstergelerinde kullanılır.
- **Altın / Saat / Favori Yıldız Vurgusu:** `Amber-400 / Amber-600 / Amber-900` — *Saatler, Podyum 1.'liği, Tuttuğum Atlar (Star), Bomba/Sürpriz uyarıları*.
- **Pist Türü Renk Kodlaması:**
  - **Çim Pist (`C` / `Ç`):** Zümrüt Yeşili (`text-emerald-700`, 3D radarda `#15803d`)
  - **Kum Pist (`K`):** Sıcak Kehribar/Kahve (`text-amber-900`, 3D radarda `#a17546`)
  - **Sentetik Pist (`S`):** Mavi-Gri / Slate (`text-sky-700`)

---

## BÖLÜM 2: TİPOGRAFİ VE SAYISAL DİSİPLİN

3 Google Fonts ailesi net görev ayrımıyla kullanılır:
1. **Başlıklar (`font-display`):** `'Outfit', system-ui, sans-serif` (`500, 600, 700, 800`) — Hipodrom adları, at isimleri, modal başlıkları, kart başlıkları.
2. **Gövde & Açıklamalar (`font-sans`):** `'Plus Jakarta Sans', system-ui, sans-serif` (`400, 500, 600, 700`) — Uzman bakışı yorumları, gerekçe metinleri, buton etiketleri.
3. **Veri, Derece, AGF & Puan (`font-mono tabular-nums`):** `'JetBrains Mono', monospace` (`500, 600, 700`) — Tablolarda ve canlı sayaçlarda sütunların asla kaymaması için tüm rakamlar **`tabular-nums`** ile hizalanır.

---

## BÖLÜM 3: NAVİGASYON VE RESPONSİVE YERLEŞİM MİMARİSİ

### 3.1. Masaüstü (`md+`) Üst Yapı
- **Yapışkan/Temiz Üst Bar:** Sol tarafta logo + tarih + hava/pist özeti (`°C · Kum/Çim`); sağ tarafta **Google Bulut Senkronizasyon** durumu, **Koşu Seç / Simüle Et** kırmızı CTA ve **Yenile** ikonu.
- **6 Sekmeli Masaüstü Sekme Çubuğu:**
  `Dashboard` | `Program` | `Altılı Tahmin` | `Sonuç` | `Kalibrasyon` | `Ayarlar`
- **Hipodrom Şeridi:** Aktif bültendeki tüm hipodromlar yatay kaydırılabilir veya çoklu satırlı buton şeridinde listelenir (Türkiye hipodromları önce, yabancı hipodromlar sonra).

### 3.2. Mobil (`< md`) Alt Gezinme & Dokunma Ergonomisi
- **Sabit Buzlu Cam Alt Menü (`neu-bottom-bar`):** `rgba(235, 239, 246, 0.94)` + `backdrop-filter: blur(14px)` + `pb-safe` (iPhone çentik uyumu).
- **6 Eşit Sütun (`grid-cols-6`):** `Panel` | `Program` | `Altılı` | `Sonuç` (üzerinde kırmızı tamamlanmış koşu sayacı) | `Kalibre` | `Ayarlar`.
- **Dokunma Hedefleri:** Mobil etkileşimli tüm butonlar minimum `34px–44px` yüksekliğindedir (`min-h-[44px]` ana aksiyonlar); yatay taşma (`overflow-x`) kesinlikle sıfırdır.

---

## BÖLÜM 4: EKRAN BAZLI BİLEŞEN TASARIM KURALLARI

### 4.1. İlk Giriş: Hipodrom Seçim Kartları
- Kullanıcı açılışta önce oynayacağı hipodromu seçer: 3 sütunlu (`grid-cols-1 md:grid-cols-2 xl:grid-cols-3`) `neu-card` gridi.
- Her kartta: Siyah yuvarlak ikon rozeti (`MapPin`), Hipodrom adı, Yerli/Yabancı & Gece/Gündüz göstergesi, gömülü `neu-inset-sm` şeridinde **Koşu Sayısı + 1./2. Altılı bilgisi + İlk–Son Koşu saati**, hava durumu ve `"Dashboard & Şablonları Aç →"` alt çizgisi.

### 4.2. Dashboard & Altılı Tahmin Sekmesi
1. **Üst Kontrol Kartı:** `Hipodrom Değiştir` linki, pist/hava özeti, **`Yenile & Kalibre Et`** (zümrüt buton) + **`Programı Aç`** (koyu grafit buton) ve yatay **`Koşu Seç:`** + **`X. Koşunun Simülasyonunu İzle`** başlatıcısı.
2. **Günün Öne Çıkanları (3 Eşit Kart, `lg:grid-cols-12`):**
   - *Günün En Güvenilen Bankosu* (Yeşil kalkan ikonu, büyük mono Puan, sağ üstte mini kırmızı `▶` Koştur ikonu, gömülü safkan kutusu + 2 cümlelik net insan dili gerekçe).
   - *Günün Bombaları & Sürprizleri* (Turuncu alev ikonu, en fazla 2 sürpriz kartı, her birinde mini `▶` Koştur ikonu).
   - *Günün Sürpriz İkilisi* (Çarpışan kılıç ikonu, favori + sürpriz eşleşmesi).
3. **3 Farklı Altılı Ganyan Şablonu (`Ekonomik Altılı`, `Pahalı / Geniş Altılı`, `Riskli / Sürpriz Altılı`):**
   - Üstte `1. Altılı` / `2. Altılı` geçiş düğmesi.
   - Her şablon kartının üstünde bütçe etiketi, kombinasyon sayısı (`81 KOMBİNASYON`), ayak bazlı detaylı at listesi + her ayakta mini **`▶ Koştur`** & **`Bülten`** kısayolu.
   - **Klasik Altılı Kupon Tablosu (Her Şablonun Altında):** Gazete/bülten kuponu estetiğinde `1. Ayak` .. `6. Ayak` şeklinde **6 dikey sütunlu** net kupon ızgarası; her sütunda numaralar alt alta sıralanır (Tek/Banko kalın yeşil/koyu vurgulu, Sürprizler kehribar vurgulu), her numaraya tıklanınca safkan detay penceresi açılır.
4. **Kaliteli Ganyan Şablonları:** 4 sütunlu alt sıra (Banko Ganyan, Değerli Ganyan, Bomba Ganyan).

### 4.3. Program & Yarış Bülteni Tablosu (`RaceTable.tsx`)
- **En Üstteki Adaylar Şeridi:** Daraltılmış kompakt çerçevede 1., 2. ve 3. (Sürpriz) aday kartları.
- **Koyu Yarış Başlık Şeridi (`bg-slate-900`):** `Koşu No · Saat · Mesafe · Pist · Koşu Cinsi · Tempo Senaryosu · Pist Rekoru · İkramiye`.
- **TJK Bülten Tablosu:** Masaüstünde doğrudan **`NO`**, **`AGF`**, **`PUAN`** sütun başlıklarına tıklanarak sıralanır; mobilde kompakt `No / Puan / AGF` düğmeleri yer alır.
- **Son 6 Gösterimi:** Çim yarışları yeşil, Kum yarışları kahverengi, İlk 4 dereceler kalın (`font-bold`) gösterilir. Koşmayan (`KOŞMAZ`) atlar soluk ve üstü çizili ayrılır.

### 4.4. Safkan Detay Penceresi (`HorseDetailModal.tsx`)
- Mobilde alttan açılan sürükleme çubuklu sheet (`rounded-t-3xl`), masaüstünde ortalanmış geniş modal (`max-w-5xl`).
- **Siyah Üst Bilgi Bandı:** Kırmızı `#No` rozeti, Safkan Adı + Takı + Yaş/Orijin + Jokey/Antrenör/Sahip + sağda büyük zümrüt **Puan** ve stil.
- **İçerik Sırası:**
  1. **Uzman Bakışı (4 Kartlı Sade Izgara — Dahili Algoritma Jargonsuz):** *Ara, Bakım & İdman Değeri*, *Aynı Pist Derece Kıyaslaması*, *Bugünkü Rakiplerle Ortak Koşular (H2H — derece farkı & kilo değişimi)*, *Handikap, AGF & Jokey-Pist Uyumu*.
  2. **Öne Çıkan Sade İpuçları** (puan kırılımı gösterilmez).
  3. **Geçmiş Koşu Performansları (25 Koşu) & 45g+ Bakım Arası Takibi** (bugünkü pistle aynı olan satırlar açık yeşil vurgulu, koşular arası gün farkı etiketli) + **İdman/Galop Geçmişi**.
  4. **En Altta:** Kariyer Pist İstatistikleri özet tablosu.

### 4.5. Sonuç Sekmesi (`ResultsPanel.tsx`)
3 düzenli alt sekmeden oluşur:
1. **Bülten Stilinde Sonuçlar:** Üstte koşu seçici haplar (`✓` resmi sonuçlu / `▶` simüle edilmiş işaretli); ortada TJK bülten formatında tam sonuç tablosu (`Sıra`, `No`, `At İsmi / Takı`, `Yaş`, `Kilo`, `Jokey`, `Gny`, `AGF`, `Bülten Tahmini T1..TN & Puan`, `Simülasyon Sırası`, `Fark / Derece` — varsayılan İlk 6 + *"Tüm Koşuyu Göster"*).
2. **Simülasyon Sonuçları:** Yapılan 3D simülasyonların bülten stili İlk-6 karnesi ve bülten tahmini karşılaştırması.
3. **Geçmiş & Bulut Arşivi:** Bulut/IndexedDB senkronizasyon çubuğu, tarih/hipodrom filtreleri, 1. Aday ve İlk-3 isabet KPI kartları, tahmin vs resmi sonuç kıyaslama kartları.

### 4.6. 3D Koşu Simülasyonu Broadcast HUD (`Race3D.tsx`)
- **Otomatik Yatay Mod:** Mobilde dikey konum algılandığında sahne CSS ile otomatik 90° yatay broadcast moduna döner (ekran döndürme/tam ekran destekli).
- **Üst Sol Telemetri + Canlı Pist Haritası (`Pist Haritası`):**
  - Koyu cam kapsül: `Hipodrom · Koşu · Resmi Kronometre (emerald) · Kalan Metre (amber)`.
  - Altında **`144px–178px` Canlı 2D SVG Pist Haritası:** Pist rengine göre yeşil (Çim) veya bronz/kum oval hat, yeşil Start çizgisi, kırmızı Finiş çizgisi, forma renkli hareketli nokta markerlar ve lider `#No` etiketi.
- **Alt Yayın Şeridi (Ekranı Kaplamayan Ultra-Kompakt Tasarım):**
  - En üstte tek satır ince spiker altyazısı (`Kamera açısı · Spiker metni`).
  - Ortada sağdan sola akan **`h-5 / h-6`** yüksekliğinde **İlk 6 Canlı Sıralama Şeridi** (tıklayınca kamera o ata kilitlenir).
  - En altta **`w-6 h-6`** yuvarlak ikonlardan oluşan ince medya oynatıcı kontrol barı (Oynat/Duraklat, Yeniden Başlat, `0.5x/1x/2x` hız, 6 kamera açısı, Gündüz/Akşam/Gece ışıklandırma, Ses, Tam Ekran, HUD Gizle).
- **Resmi Fotofiniş Kamerası Overlay (`2.1s`):** Bitiş çizgisinde dikey kırmızı kesikli lazer çizgisi + kalibre edilmiş slit-scan kamera şeridinde top 5 safkanın gerçek zaman farkı (`0.00s`, `+0.08s`...) ile konumlandırılması.
- **Koşu Sonu Sonuç Modalı (`İlk 6` + `Bültene Dön`):** Mobil yatay ekranda bile kaydırmasız sığan kompakt İlk 6 tablosu (`Sıra`, `Safkan/Jokey`, `Bülten Tahmini T1..TN`, `AGF % & Sıra`, `Fark / Derece`), üstte mini `FOTOFİNİŞ:` şeridi ve altta `Tüm Sıralama`, **`Tekrar Koş`** ve kırmızı **`← Bültene Dön`** butonları.
