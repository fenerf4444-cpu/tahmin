# TJK DERBİ ARENA 3D — MEGA PROMPT v6

Sen kıdemli bir 3D mobil oyun mimarısın. Google AI Studio'da anında çalışan, Capacitor/WebView ile Android APK'ya dönüştürülebilen, **tek `index.html`** içinde, 60 FPS hedefli, gerçekçi 3D **TJK DERBİ ARENA 3D** oyununu kodla. Oynanış Gallop Racer tarzıdır; görseller, isimler, sesler ve arayüz özgün olacak.

---

## 0. ÇALIŞMA KURALLARI

1. **Aşamalı üret** (Bölüm 17). Her aşamanın sonunda dosyanın TAMAMINI ver; "önceki kod aynı", "TODO", boş fonksiyon yasak. Yanıt sığmayacaksa aşamayı böl ve nerede kaldığını söyle.
2. Kod modülleri: `CONFIG, DATA, ALGO, PROGRESSION, STABLE, TRACK, SIM, INPUT, RENDER3D, AUDIO, ANNOUNCER, UI, GAME, TUNING`.
3. `SIM` DOM ve THREE bilmez; başsız test edilebilir.
4. Tüm ayarlanabilir sayılar `CONFIG` içinde.
5. Gerçek para ve bahis yok. Yalnız sanal XP ve PTS.
6. Arayüz dili Türkçe.

## 1. TEKNOLOJİ

ES2022 modüller, Canvas, CSS3, Three.js 0.160.0, Web Audio, Web Speech, Pointer Events, Vibration, `localStorage`, pdf.js.

```html
<script type="importmap">
{ "imports": {
  "three": "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js",
  "three/addons/": "https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/",
  "pdfjs": "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs"
}}
</script>
```
pdf.js worker: `https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs`
`getDocument` çağrısında `isEvalSupported:false` ver (kullanıcıdan gelen PDF güvenilmez veridir).

**Ekran:** dikey ve yatay tam uyum. 360x640 ve 800x360'ta taşma yok. `resize` / `orientationchange` ile kamera FOV, HUD ve butonlar yeniden yerleşir. `safe-area-inset` kullan. Dokunma alanı en az 56x56 px.



**At modeli:**
```js
{ no, st, ad, yas, irk:"ARAP"|"INGILIZ", don, jokey, sahip, kilo, kgs, hp, son6, takilar:[], stil, ekuriGrup, kaynak:"PDF"|"API"|"KURGU"|"HARA" }
```
Programda **koşu stili ve don bulunmayabilir**. Bu durumda `hash32(ad)` ile ata ve arayüzde "oyun tahmini" etiketiyle göster.

**Forma:** `hash32(sahip)` ile deterministik ana renk, ikinci renk, desen. Eküri atları aynı formayı giyer ve birbirini bloklamaz. (Eküri = aynı sahip/grup atları; forma anlamına gelmez.)

## 3. ALGO: GÜÇ PUANI

| Faktör | Ağırlık | 0–100 hesabı |
|---|---|---|
| Handikap | 24 | koşu içinde min–max (hepsi eşitse 50) |
| Son 6 formu | 22 | derece puanı: 1=100, 2=80, 3=65, 4=50, 5=38, 6=28, 7=20, 8=14, 9=9, 0=5; yeni yarışa yüksek ağırlık. `CONFIG.SON6_NEWEST="right"` |
| Pist ve mesafe uyumu | 14 | yalnız geçmiş veri varsa |
| Kilo | 10 | `clamp(50 + (57 - kilo) * 6, 0, 100)` |
| Koşmadığı gün | 8 | 14–28 arası 100; dışında kademeli azalır, en az 30 |
| Jokey ve takı uyumu | 8 | yalnız istatistik varsa |
| Stil ve pist geometrisi | 7 | stil, mesafe, start kapısı |
| Günün formu | 7 | `mulberry32(raceSeed ^ hash32(ad))` |

**Eksik veri olan faktörü hesaba katma; kalan ağırlıkları 100'e yeniden ölçekle** ve at kartında "x/8 faktörle hesaplandı" yaz.

- `power` = ağırlıklı toplam. `stamina` = form, koşmadığı gün ve mesafe/yaşa göre 0–100.
- Tahmini ganyan: `p = softmax(power / CONFIG.ODDS_T)`, `ganyan = max(1.10, 0.82 / p)`. "Oyun tahmini" etiketi.
- Bültende: favori sırası, güç barı, ganyan, son 6, kilo, stil rozeti, kondisyon üçgeni, tek cümlelik kural tabanlı yorum.

## 4. KONDİSYON GÖSTERGESİ

Renkli üçgen ve yanında metin (renk körlüğü için):
- 🔵 Mavi ▲ **Zirve**: kgs 14–28 ve son form yüksek.
- 🟢 Yeşil ▲ **İyi**
- 🟡 Sarı ◆ **Yorgun / ham**
- 🟠 Turuncu ▼ **Dinlenmeli**

Kendi hara atlarında yarış kondisyonu düşürür, dinlenme (oyun günü atlatma) yükseltir. Kondisyon stamina kapasitesini ±%10 etkiler.

## 5. KARİYER, XP, KİLİT

- Oyuncu **Seviye 1 Apranti** başlar.
- Güç sıralaması `r` (1 = en güçlü), koşudaki at sayısı `n`:
  - Seviye 1–2: yalnız `r > ceil(n*0.50)`.
  - Seviye 3–4: yalnız `r > ceil(n*0.25)`.
  - Seviye 5+: hepsi.
- Kilitli atta 🔒 ve gereken seviye yazar.
- Uygun atlardan **3 binek adayı** sunulur, biri seçilir. "Rastgele At Ata": +%15 XP.
- XP: 1.=150, 2.=90, 3.=60; zayıf atla (alt %50) ilk 3 = +50. Seviye eşikleri `CONFIG.LEVELS`.
- PTS: dereceye göre kazanılır, yalnız hara ve kozmetik için.

## 6. HARA, ÇİFTLEŞTİRME, FORMA

- PTS ile **oyun üretimi** at satın al (gerçek bülten atları satılmaz; `kaynak:"HARA"`).
- Her atın hız, dayanıklılık, ivme, viraj, mizaç ve stil değerleri var.
- 20 yarıştan sonra emekliye ayrılabilir. İki emekli (kısrak + aygır, aynı ırk) yavru verir: ebeveyn ortalaması + tohumlu ±8 varyans, üst sınır 95, çiftleştirme ücreti ve bekleme süresi.
- **Forma tasarımcısı:** ana renk, ikinci renk, 8 desen, kask rengi, canlı 3D önizleme. Hara ve kariyer koşularında oyuncunun forması; bülten koşularında sahibin forması kullanılır.

## 7. OYUN MODLARI

1. **Bülten Koşusu:** yüklenen programdan.
2. **Kariyer (Sezon):** hara atlarıyla 12 haftalık takvim, puan tablosu, kondisyon yönetimi. Programa ihtiyaç duymaz.
3. **Serbest / Hızlı Yarış:** pist, mesafe, ırk seç.
4. **VS:** aynı cihazda iki oyuncu, yalnız yatay ekranda, bölünmüş görünüm ve çoklu dokunma.

## 8. FİZİK (120 Hz, deterministik)

- `dt = 1/120`, accumulator üst sınırı 0.1 s, render `alpha = acc/dt` ile interpolasyon.
- Fizikte `Math.random` yasak. `mulberry32(raceSeed)`, `raceSeed = hash32(tarih|hipodrom|koşuNo)`.
- Girdiler tick numarasıyla kuyruğa yazılır (replay).
- Durumlar: `MENU, TRACKS, RACES, PICK, GATE, RACING, PHOTO_FINISH, RESULTS`; yarış alt durumları `NORMAL, BOXED, STARTLED, FADING, SPRINT`.

**Hız bantları (km/s):**

| Faz | Arap | İngiliz |
|---|---|---|
| Start (ilk 200 m) | 42–46 | 48–52 |
| Orta tempo | 47–49 | 54–56 |
| Son 400 m | 56–58.5 | 61–65 |

Her atın `vOrta` ve `vSprint` değeri bant içinde `power/100` ile belirlenir. **Rubber-band ve hile yok**; yapay zeka oyuncuyla aynı denklemleri kullanır.

**Stamina (kritik hız + rezerv):**
- `CS = vOrta*0.995`, `vTop = vSprint*1.03`, `Dmax = lerp(75,130,stamina/100)` metre.
- `v > CS` ise `D -= (v-CS) * bantÇarpanı * virajCezası * kaymaİndirimi * dt`; değilse `D += 0.35*(CS-v)*dt`.
- `D/Dmax < 0.15` iken sprint zayıflar; `D = 0` olunca `v ≤ CS*0.985` ve rozet **KESİLDİ**.

**Hareket:**
- İvme tavanı `aMax = 3.4*(1-(v/vTop)^2)`, yavaşlama en çok 4.5 m/s², hız kontrol kazancı 4.0.
- Kilo: `vHedef *= 1 - 0.0006*(kilo-57)`.
- Pist tutuşu/hız: Çim 1.00/1.000, Kum 0.95/0.985, Sentetik 0.97/0.995.
- Kulvar: yanal hız ≤ 3.5 m/s, yanal ivme ≤ 8 m/s², `0.6 ≤ n ≤ W-0.6`, start `n = 0.6 + (st-1)*1.0` (sığmazsa aralığı daralt).

**Pist ve viraj:**
- Oval: düzlük `L=420`, iç yarıçap `R=105`, genişlik `W=24` (başlangıç değerleri, gerçek ölçü değildir). Son düzlük ≥ 400 m olacak biçimde finiş çizgisini yerleştir.
- `s` iç ray boyunca ilerleme, `n` içten dışa ofset.
- `vCorner = sqrt(3.2 * pistTutuşu * (R+n))`; virajda hedef hız `≤ vCorner*1.06`.
- Virajda ilerleme `ds = v * R/(R+n) * dt`. Sonuç: iç kulvar kısa ama yavaş ve kapanma riskli; dış kulvar uzun ama açık.

**Kayma akımı, trafik, temas:**
- Önde 2.6–7 m ve yanal < 0.9 m: kayma akımı, stamina maliyeti azalır.
- Hemen önde (< 2.6 m) at varsa hız tavanı = öndekinin hızı*0.995. Önü ve iki yanı kapalıysa **KAPALI KORİDOR**.
- Temas: yanal itme, %1.5 hız kaybı, 0.4 s bekleme, parçacık, kamera sarsıntısı, titreşim.
- Her tick başında `blocked/boxed/vLimit/state` sıfırlanır; tüm bekleme sayaçları `dt` kadar azaltılır.

## 9. KOŞU STİLLERİ (4)

| Stil | Davranış |
|---|---|
| KAÇAK | Başta öne fırlar, tempoyu belirler, sonda yorulma riski |
| ÖN GRUP | Liderin 1–2 boy gerisinde, son virajda atak |
| ORTA GRUP | Ortada enerji biriktirir, son 400 m'de hızlanır |
| SPRINTER | En arkada bekler, son düzlükte patlar; erken hızlanırsa tükenir |

Her stilin faz bazlı tempo çarpanı `CONFIG.STYLES` içinde. Yapay zeka boşluk arar, kapanınca kulvar değiştirir, virajda mümkünse içe gelir.

**Denge kabulü:** `?sim=1000` ile favori kazanma oranı %30–35 olmalı; hiçbir stil %40'tan fazla yarış kazanmamalı.

## 10. OYNANIŞ MEKANİKLERİ

### 10.1 Start kapısı
Geri sayımda küçülen halka. Yeşil pencerede (±80 ms) dokunuş: **MÜKEMMEL ÇIKIŞ ♪** (+%2.5, 1.2 s). ±180 ms: İYİ. Erken: at ürker, gecikir, rezerv kaybeder. Geç: normal gecikmeli çıkış. Yapay zekanın tepki süresi tohumludur.

### 10.2 Çift ibreli hız/tempo göstergesi
- İbre 1: gerçek hız (km/s). İbre 2: atın **istediği tempo** (stil + faz + kondisyon).
- Altında stamina barı ve **yeşil İdeal Ritim Bölgesi**.
- **GEVŞET** basılıyken hedef hız yaklaşık 6 km/s/sn artar; **DİZGİN** basılıyken 8 km/s/sn azalır; ikisi de boşta ise at tempoyu yavaşça kendi isteğine yaklaştırır.
- Bant çarpanı: yeşil 0.75, sarı 1.0, üst kırmızı 1.8.
- 3 saniye kesintisiz yeşil: **FLOW** (+%0.6, altın parıltı).

### 10.3 Sağ ve sol kırbaç
- **SOL KAMÇI sol alt, SAĞ KAMÇI sağ alt köşede.**
- Toplam 5 hak, 1.6 s bekleme, daralan halka ile MÜKEMMEL / İYİ / ZAYIF (+%2.2 / %1.2 / %0.4), 4 rezerv maliyeti.
- **Basılan taraf = atın hafifçe açıldığı taraf** (`±0.35 m`). At sağa savruluyorsa SOL ile düzeltilir.
- Yorgun at tohumlu olarak sağa veya sola **savrulur**; ekranda ok uyarısı çıkar.
- Aynı taraftan üst üste 2. vuruştan itibaren kazanç x0.6, ek rezerv kaybı ve denge bozulması.
- Son 400 m'den önce: ürkme, 8 rezerv kaybı, hız kazancı yok.

### 10.4 Kulvar
Ekranda yatay kaydırma veya ok / A-D. Butonlardan başlayan dokunuş kaydırma sayılmaz.

## 11. DOKUNMATİK DÜZEN

```
[ Sıralama 1–N ]        [ Kalan metre ]
[ Spiker altyazısı ]
            (yarış görüntüsü)
[ DİZGİN ]                    [ GEVŞET ]
[ SOL KAMÇI ] [ hız + stamina ] [ SAĞ KAMÇI ]
```
Dikeyde gösterge butonların üstüne taşınabilir. Çoklu dokunma, `setPointerCapture`; `pointercancel` ve `visibilitychange`'de girdileri sıfırla. Klavye: W/S tempo, A/D kulvar, J/L kamçı, boşluk start.

## 12. 3D MODEL VE ANİMASYON

Yükleme zinciri (her adım `try/catch`):
1. `assets/models/horse_jockey.glb` — yalnız kullanıcının lisansına sahip olduğu dosya.
2. `https://raw.githubusercontent.com/mrdoob/three.js/r160/examples/models/gltf/Horse.glb` (morph animasyonlu, jokeysiz; prosedürel jokey eklenir, boyut sınır kutusuna göre ölçeklenir).
3. Aşağıdaki prosedürel at + jokey (**internetsiz her zaman çalışır; geliştirmeyi bununla başlat**).

Sketchfab embed (`iframe`) kodlarını oyuna koyma: bunlar görüntüleyicidir, Three.js sahnesine model vermez.

Animasyon, ses ve toynak parçacığı **fiziğin tek adım fazından** beslenir. Adım sıklığı `f = clamp(2.15 + 0.01316*(kmh-45), 2.15, 2.40)` Hz; 20 km/s altında orantılı azalır. GLB için `action.time = faz * clip.duration`, `mixer.update(0)`.

**Yön sözleşmesi:** model +Z'ye bakar, atın solu +X'tir. Pist teğetinden `root.rotation.y = Math.atan2(dx, dz)`. Gövde viraj içine yatar, en çok 20°. Pist geometrisinde "+n"nin atın solu mu sağı mı olduğunu teğetten hesapla; kamçı ve kaydırma yönleri ekranda görünenle aynı olsun.

```js
const LEG_OFFSETS = { bl:0.00, br:0.12, fl:0.30, fr:0.42 };   // çevrim oranı; sıra: arka sol, arka sağ, ön sol, ön sağ
const TOUCHDOWN = 0.75;                                       // toynak teması: faz = (TOUCHDOWN + offset) % 1

export function createHorseAndJockey(THREE, opts = {}) {
  const mat = (color, roughness = 0.5) => new THREE.MeshStandardMaterial({ color, roughness });
  const coat = mat(opts.coat ?? 0x5c3317, 0.42), dark = mat(0x1a1512, 0.6), leather = mat(0x3b1e08, 0.35);
  const silk = mat(opts.jerseyMain ?? '#ef4444'), cap = mat(opts.jerseySec ?? '#ffffff', 0.4), pants = mat(0xf8fafc, 0.6);
  const mesh = (parent, geo, m, x = 0, y = 0, z = 0, rx = 0) => {
    const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.x = rx; o.castShadow = true; parent.add(o); return o;
  };
  const group = (parent, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };
  const capsule = (r, l) => new THREE.CapsuleGeometry(r, l, 8, 14);
  const cyl = (a, b, h) => new THREE.CylinderGeometry(a, b, h, 10);

  const root = new THREE.Group();
  const body = group(root, 0, 1.29, 0);
  mesh(body, capsule(0.36, 1.05), coat, 0, 0, 0, Math.PI / 2);
  mesh(body, new THREE.SphereGeometry(0.39, 16, 16), coat, 0, 0.03, 0.48).scale.set(0.92, 1.08, 1.1);
  mesh(body, new THREE.SphereGeometry(0.38, 16, 16), coat, 0, 0.05, -0.5).scale.set(0.95, 1.05, 1.15);

  const neck = group(body, 0, 0.22, 0.62);
  mesh(neck, cyl(0.16, 0.28, 0.72), coat, 0, 0.3, 0.18, 0.55);
  mesh(neck, new THREE.BoxGeometry(0.06, 0.68, 0.14), dark, 0, 0.34, 0.0, 0.55);
  const head = group(neck, 0, 0.58, 0.36);
  mesh(head, capsule(0.13, 0.34), coat, 0, -0.08, 0.16, 2.0);
  for (const x of [-0.07, 0.07]) mesh(head, new THREE.ConeGeometry(0.035, 0.13, 8), coat, x, 0.1, 0.02, 0.2);

  const tail = group(body, 0, 0.18, -0.82);
  mesh(tail, new THREE.ConeGeometry(0.11, 0.85, 10), dark, 0, -0.35, -0.18, 0.45);

  const makeLeg = (x, z) => {
    const hip = group(body, x, -0.1, z);
    mesh(hip, cyl(0.11, 0.075, 0.62), coat, 0, -0.28, 0);
    const knee = group(hip, 0, -0.58, 0);
    mesh(knee, cyl(0.065, 0.05, 0.58), coat, 0, -0.27, 0);
    mesh(knee, cyl(0.055, 0.068, 0.09), dark, 0, -0.57, 0);
    return { hip, knee };
  };
  const legs = { fl: makeLeg(0.19, 0.56), fr: makeLeg(-0.19, 0.56), bl: makeLeg(0.20, -0.56), br: makeLeg(-0.20, -0.56) };

  mesh(body, new THREE.BoxGeometry(0.56, 0.14, 0.52), leather, 0, 0.34, 0.05);
  for (const x of [-0.13, 0.13]) mesh(body, cyl(0.008, 0.008, 1.0), leather, x, 0.52, 0.92, 1.35); // dizgin

  const jockey = group(body, 0, 0.42, 0.12);
  mesh(jockey, capsule(0.16, 0.36), silk, 0, 0.32, 0.12, 0.78);
  mesh(jockey, new THREE.SphereGeometry(0.12, 14, 14), cap, 0, 0.62, 0.40);
  mesh(jockey, new THREE.BoxGeometry(0.14, 0.03, 0.09), cap, 0, 0.62, 0.52);
  for (const x of [-0.27, 0.27]) {
    mesh(jockey, capsule(0.065, 0.28), pants, x, 0.12, 0.08, 1.1);
    mesh(jockey, capsule(0.05, 0.24), dark, x * 1.1, -0.06, 0.1, -0.3);
  }
  const makeArm = x => {
    const arm = group(jockey, x, 0.44, 0.22);
    mesh(arm, cyl(0.045, 0.04, 0.34), silk, 0, -0.08, 0.13, -1.0);
    const whip = mesh(arm, cyl(0.008, 0.015, 0.65), dark, x * 0.1, -0.15, -0.1, -1.1);
    whip.visible = false;
    return { arm, whip };
  };
  const arms = { left: makeArm(0.2), right: makeArm(-0.2) };

  let whipTimer = 0, whipSide = 'right';
  function triggerWhip(side) { whipSide = side; whipTimer = 0.35; }

  function update(phase, speedRatio, lean, dt) {
    const p = phase * Math.PI * 2, amp = 0.05 + speedRatio * 0.07;
    body.position.y = 1.29 + Math.sin(p) * amp;
    body.rotation.x = Math.cos(p) * (0.03 + speedRatio * 0.05);
    body.rotation.z = lean;
    neck.rotation.x = Math.sin(p - 0.5) * (0.08 + speedRatio * 0.1);
    head.rotation.x = -Math.sin(p - 0.5) * 0.08;
    tail.rotation.x = 0.35 + Math.sin(p * 2) * 0.18;
    const swing = 0.5 + speedRatio * 0.35;
    for (const key in legs) {
      const a = (phase - LEG_OFFSETS[key]) * Math.PI * 2;
      legs[key].hip.rotation.x = Math.sin(a) * swing;
      legs[key].knee.rotation.x = Math.max(0, -Math.cos(a)) * (0.85 + speedRatio * 0.45);
    }
    jockey.position.y = 0.42 - Math.sin(p) * amp * 0.65;
    jockey.rotation.x = Math.sin(p + 0.3) * 0.07;
    whipTimer = Math.max(0, whipTimer - dt);
    for (const side in arms) {
      const on = whipTimer > 0 && side === whipSide;
      arms[side].whip.visible = on;
      arms[side].arm.rotation.x = on ? -Math.sin((1 - whipTimer / 0.35) * Math.PI) * 1.4 : 0;
    }
  }
  return { root, update, triggerWhip };
}
```
Bu kodu temel al, görsel kaliteyi artır (geometrileri atlar arasında paylaş, uzak atlar için düşük detay).

## 13. DÜNYA, KAMERA, KALİTE

- Hipodromlar: İstanbul Veliefendi (gece; Çim/Sentetik), Ankara 75. Yıl (gündüz; Çim/Kum), İzmir Şirinyer (gece; Kum). Programdan başka şehir gelirse genel pist temasıyla aç. Pist türü her zaman programdan alınır.
- Prosedürel `CanvasTexture` zemin, beyaz bariyerler, 800/400/200 m tabelaları, start kapısı, instanced tribün, gece projektörleri.
- Toynak temasında havuzdan çim/kum parçacığı. Render döngüsünde `new` yok.
- Kamera atın sağrısı arkasında; hızla FOV 60→74; yalnız temas/kamçı/finişte sarsıntı. Dikeyde yatay görüş açısını koru.
- Finişte 0.25x ağır çekim foto-finiş.
- 3 kalite kademesi; 2 sn boyunca kare süresi > 20 ms ise bir kademe düş. Piksel oranı en çok 2.

## 14. SES VE SPİKER

Harici ses dosyası olmadan tamamı Web Audio sentezi (isteğe bağlı `assets/audio/` dosyaları varsa onları kullan).
- Toynak: adım fazı olayından; Çim 250 Hz tok, Sentetik 700 Hz, Kum 1200 Hz hışırtı. Yalnız en yakın 6 at.
- Start zili, demir kapı, kırbaç, nefes (rezerv azaldıkça ağırlaşır), temas, tribün (son 400 m yükselir, finişte patlar). En çok 24 eşzamanlı ses.
- Ses ilk dokunuşta açılır; arka planda susar.
- Spiker: `speechSynthesis` `tr-TR` + altyazı bandı. Olaylar: start, lider değişimi, 800/400/200 m, dış kulvar atağı, foto-finiş.
- **Android WebView'de Web Speech çalışmayabilir:** `window.speechSynthesis` yoksa hata verme, altyazıyla devam et; Capacitor'da `@capacitor-community/text-to-speech` eklentisi varsa onu kullan.

## 15. MENÜ VE ARAYÜZ

Koyu lacivert, zümrüt, altın; cam efektli spor yayını görünümü. Bulanıklık efektini yarış sırasında kapat.
1. **Ana Menü:** arkada koşan atlar, profil kartı (seviye, XP, galibiyet), Yarışa Başla, Kariyer, Hızlı Yarış, VS, Hara, Program Yükle, Ayarlar.
2. **Hipodrom kartları:** pist, hava, gece/gündüz.
3. **Bülten:** koşu sekmeleri, mesafe, pist, ikramiye; tablo (no, ad, takı, yaş/kilo, jokey, son 6, güç, ganyan, kondisyon, kilit). Dikeyde kart görünümü.
4. **Binek seçimi:** 3 aday + rastgele.
5. **HUD:** Bölüm 11. Rozetler: FLOW, KAPALI KORİDOR, SAVRULUYOR, KESİLDİ.
6. **Sonuç:** ilk 5, süre, boy farkı (1 boy = 2.4 m), XP/PTS, seviye animasyonu, tekrar izle.
7. **Ayarlar:** ses kanalları, titreşim, kalite, hassasiyet, ilerlemeyi sıfırla (onaylı), model/ses kredileri.

İlk yarışta kısa, atlanabilir öğretici.

## 16. KABUL KRİTERLERİ

`?test=1` konsolda `console.table` ile raporlar:
- [ ] Aynı tohum + aynı girdi = aynı sonuç.
- [ ] 10⁶ tick'te NaN yok, `0 ≤ D ≤ Dmax`.
- [ ] Hızlar bantların içinde; adım sıklığı 2.15–2.40 Hz.
- [ ] Dış kulvar virajda daha uzun yol alır.
- [ ] Kapalı koridor açılınca hız tavanı kalkar.
- [ ] Kilit kuralı 8, 11 ve 14 atlı koşularda doğru.
- [ ] `?sim=1000` favori %30–35.

Elle kontrol:
- [ ] Program yokken oyun sahte veri göstermez; Kariyer ve Serbest mod oynanır.
- [ ] Yüklenen PDF önizlemede at sayısı ve alanlarıyla görünür.
- [ ] 360x640 ve 800x360'ta taşma yok; iki parmakla aynı anda tempo + kamçı çalışır.
- [ ] Nal sesi, ayak basışı ve parçacık senkron.
- [ ] Konsolda hata yok.

`?tune=1`: CONFIG kaydırıcıları, JSON dışa/içe aktarma, telemetri (hız, f, rezerv, kulvar, FPS).

## 17. ÜRETİM SIRASI

**Aşama 1 — Oynanabilir çekirdek:** CONFIG, sabit adım, pist, 8 at (KURGU DEMO etiketli), prosedürel model, kamera, tempo, kulvar, start halkası, kamçı, HUD, sonuç.
**Aşama 2 — Yarış derinliği:** stamina, 4 stil, trafik, temas, savrulma, ses, spiker, foto-finiş, testler.
**Aşama 3 — Veri ve kariyer:** PDF/JSON/API, ALGO, bülten ekranı, kondisyon, XP/kilit.
**Aşama 4 — Hara ve modlar:** satın alma, çiftleştirme, forma, sezon, VS, kalite ayarları.

**Şimdi yalnız Aşama 1'i üret.** Ben "devam" dediğimde sıradaki aşamaya geç ve önceki özellikleri bozma.

## APK NOTU (kodlayıcıya)

APK sürümünde CDN bağımlılıklarını (three, addons, pdf.js, worker, model) uygulama içine yerel dosya olarak koyacak şekilde yolları tek yerden değiştirilebilir yap; internet olmadan açılmalı.

---

# EKLER (ana bölümlerin ayrıntısıdır; ilgili aşamada uygula)

## EK A. FİZİK SABİTLERİ (başlangıç değeri, `?tune=1` ile kalibre et)

```js
PHYS:{ a0:3.4, aBrake:4.5, gain:4.0, cornerALat:3.2, gripScale:1.0, accScale:1.0, assist:0.55,
  vnMax:3.5, anMax:8.0, laneLoss:0.03, nMin:0.6, horseLen:2.4, horseW:0.7,
  kgPerKg:0.0006, refKg:57, Dmin:75, Dmax:130, recoverK:0.35,
  draft:{maxGain:0.05, zone:[2.6,7.0], width:0.9, costCut:6.0},
  contactSpeedLoss:0.015, contactCooldown:0.4 },
STRIDE:{ f45:2.15, slope:0.01316, breathPhase:0.55 }
```
- Pist durumu çarpanları (tutuş/hız): Çim iyi 1.00/1.000, yumuşak 0.90/0.975, ağır 0.78/0.940, nemli 0.92/0.985. Kum iyi 0.95/0.985, nemli 1.02/1.000, yumuşak 0.86/0.965, ağır 0.78/0.940. Sentetik iyi ve nemli 0.97/0.995, yumuşak 0.92/0.980, ağır 0.85/0.960. Durum bilinmiyorsa "iyi".
- Kayma akımı: `draft = maxGain*(1-(ds-2.6)/4.4)`; hedef hız `*(1+draft*0.4)`; stamina maliyeti `*max(0.4, 1-costCut*draft)`.
- Viraj aşımı `over = max(0, v/vCorner-1)`; maliyet `*(1+4*over)`.
- Kulvar değişimi: `vnWant = clamp((nTarget-n)*3, -vnMax, vnMax)`; hız `*= 1-laneLoss*|vn|/vnMax*dt`.
- Günün formu: `dayForm = gauss(rng)*(0.004+0.012*volatilite)`.
- Oyuncunun toplam etkisi (tempo + kamçı) hedef hızda +%3.5 / −%4 ile sınırlıdır.
- Rezerv < %15 iken kamçı kazancı x0.4. Kamçı girişinde 150 ms tampon.
- Eküri lideri yorulunca aynı gruptan at yol verir.
- Kaydırma: eşik 28 px veya 0.5 px/ms; dikey bileşen yatayın %60'ını aşarsa sayma; `steer = 1-exp(-t/0.08)`; adım ±1.0 m. Girdi yoksa denge asistanı en yakın kulvara oturtur.
- Yatış `atan(v²/(R*g))`, en çok 20°; kamera roll'u bunun %20'si.
- NaN koruması: sonlu olmayan değerde son geçerli duruma dön.

## EK B. PİST GEOMETRİSİ

```js
class Track{
  constructor({L=420,R=105,W=24,finishS=0}={}){ Object.assign(this,{L,R,W,finishS}); this.P=2*L+2*Math.PI*R; }
  wrap(s){ return ((s%this.P)+this.P)%this.P; }
  seg(s){ s=this.wrap(s); const A=Math.PI*this.R, L=this.L;
    if(s<L) return {t:'S1',u:s}; if(s<L+A) return {t:'A1',u:s-L};
    if(s<2*L+A) return {t:'S2',u:s-L-A}; return {t:'A2',u:s-2*L-A}; }
  curvature(s){ return this.seg(s).t[0]==='A' ? 1/this.R : 0; }
  pose(s,n){ const g=this.seg(s), R=this.R, r=R+n, L=this.L;
    if(g.t==='S1') return {x:-L/2+g.u, z:-r};
    if(g.t==='S2') return {x:L/2-g.u, z:r};
    const first=g.t==='A1', p=(first?-1:1)*Math.PI/2+g.u/R;
    return {x:(first?L/2:-L/2)+r*Math.cos(p), z:r*Math.sin(p)}; }
}
```
Model yönünü `pose(s+0.5,n) - pose(s,n)` farkından hesapla. Start `s0 = finishS - mesafe` (mod P). `L=420` iken son 400 m düzlükte kalır. Test: her pist için `R >= vMax²/aLat` değilse uyar.

## EK C. TJK PROGRAM AYRIŞTIRMA

Kullanıcının indireceği PDF'in adres kalıbı (uygulamada "bülteni indir" yardım metni olarak göster; tarayıcıdan doğrudan `fetch` CORS yüzünden güvenilmez):
`https://medya-cdn.tjk.org/raporftp/TJKPDF/{YYYY}/{YYYY-MM-DD}/PDFOzet/GunlukYarisProgrami/{DD.MM.YYYY}-{Hipodrom}-GunlukYarisProgrami-TR.pdf`
(2024 ve öncesi örneklerde klasör `PDF`.)

```js
const ROW   = /^(\d{1,2})\((\d{1,2})\)\s+(.+?)\s+(\d)y\s+(\d{2}(?:[.,]\d)?)\s+(.+)$/; // no, st, ad+takı, yaş, kilo, kalan
const KOSU  = /^(\d+)\.\s*Koşu/;
const COND  = /(\d{3,4})m\.\s*(Çim|Kum|Sentetik)/;
const EKURI = /\[(.+?)\],?\s*ekuridir/;
const EID   = /E\.İ\.D:\s*(\d\.\d{2}\.\d{2})/;
const TAKI  = new Set(['KG','DB','SK','SKG','K','GKR','(K)']);
```
- Takıları ad kısmının sonundan ayıkla. Kalanın sonunda `son6` (rakam ve `-`), ondan önce sayılar: `handikap, koşmadığı gün, son20`. `son20` anlamı belirsiz: puanlamada kullanma.
- Jokey ve sahip/antrenör alanı tek parça gelebilir: ham metni de sakla ve önizlemede düzeltilebilir yap.
- Bu kalıplar az sayıda örnek satırdan çıkarıldı; **gerçek 3–4 PDF ile doğrula**.
- Diğer hipodromlar: Adana, Bursa, Kocaeli, Diyarbakır, Elazığ, Şanlıurfa, Antalya.
- `E.İ.D` varsa sonuç ekranında hedef süre olarak göster.

## EK D. SÜRE KALİBRASYONU (`?test=1`)

Ortalama atla simülasyon süresi gerçek kazanan derecesinden en çok ±%6 sapmalı; sapmayı `CONFIG.TIME_CALIB[irk][pist][mesafe]` ile düzelt.

| Yarış | Mesafe/pist | Irk | Gerçek derece |
|---|---|---|---|
| Antalya 01.03.2024 K1 | 1200 Kum | Arap | 1.24.36 |
| Antalya 01.03.2024 K2 | 1400 Sentetik | İngiliz | 1.24.01 |
| Adana 15.05.2022 K1 | 2000 Çim | Arap | 2.20.03 |
| Adana 15.05.2022 K2 | 1300 Çim | İngiliz | 1.17.38 |
| Kocaeli 11.01.2024 K1 | 2000 Kum | İngiliz | 2.12.14 |
| Kocaeli 11.01.2024 K2 | 1500 Kum | Arap | 1.48.90 |

Ek testler: 3 m dışta iki viraj ≈ +18.8 m; boxed-in at açık koridora geçince tavan ≤ 0.8 s'de kalkar; mükemmel kamçı 0.1–0.4 s kazandırır; 14 atlı sim ≤ 1 ms/kare; outsider kazanma oranı düşük ama sıfır değil.

## EK E. SES VE EFEKT AYRINTILARI

- Toynak vuruş fazları görselle aynı: `beat = (TOUCHDOWN + LEG_OFFSETS[bacak]) % 1`. Ayrı bir `beatOffsets` tablosu kullanma.
- İsteğe bağlı dosyalar (`assets/audio/`, sırayla `ogg, mp3, wav`): `hoof_hit_1..4, gallop_loop, whip, horse_neigh, crowd_loop, crowd_cheer, bell, gate_clank, hoof_collision`. Her biri bağımsız yüklenir; yoksa sentezlenir.
- Loop kullanılırsa `playbackRate` 0.94–1.08.
- Kamçı sonrası kişneme olasılığı %35, 6 s bekleme. Son 200 m'de kalp atışı: `BPM = 60+80*(1-D/Dmax)`.
- Spiker konuşurken tribün −4 dB.
- Titreşim (ms): tempo yeşile giriş 8, kamçı 18, mükemmel 25, temas 12, finiş 60.
- Girdi kaydı + tohumla replay; `?ghost=1` önceki en iyi koşunun hayaleti.
- Parçacık havuzu ≤ 500 / 1000 / 1500 (düşük/orta/yüksek).

## EK F. İSTEĞE BAĞLI KAYNAKLAR (lisansını kontrol etmeden ekleme)

- Ses: https://mixkit.co/free-sound-effects/horse/
- CC0 hayvan paketi (at klibi içeriği indirilince kontrol edilmeli): https://opengameart.org/node/66795
- Düşük poligonlu at paketi: https://ahmedamirdev.itch.io/amir-low-poly-horses-pack
- İndirilebilir yarış atı araması: https://sketchfab.com/search?q=racehorse+rigged&type=models&features=downloadable
