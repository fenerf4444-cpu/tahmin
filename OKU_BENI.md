# Derbi Arena — At & Jokey + Hipodrom GLB Paketi (v1.3)

Bu klasördeki GLB dosyaları her 3D motora (Unity, Godot, Unreal, Blender, three.js / Babylon.js) aktarılabilir. Dosyalar glTF 2.0 standardındadır ve Khronos glTF Validator'dan **0 hata** ile geçmiştir.

## Dosyalar

| Dosya | Boyut | Ne için |
|---|---|---|
| `derbi_at_jokey.glb` | 3.6 MB | **Motor sürümü** (sıkıştırmasız, JPEG/PNG doku). Unity, Godot, Unreal ve Blender için bunu kullanın. |
| `derbi_at_jokey_mobil.glb` | 1.0 MB | Web/mobil sürüm (meshopt + WebP). three.js / Babylon.js için. Meshopt çözücü gerekir. |
| `derbi_hipodrom.glb` | 24 MB | Motor sürümü: pist, tribün, 1800 kişilik seyirci, ayrıntılı kum/çim dokuları. |
| `derbi_hipodrom_mobil.glb` | 3.8 MB | Web/mobil sürüm (meshopt + WebP). |
| `*.meta.json` | — | Klip listesi, adım frekansları, toynak basış fazları, pist ölçüleri, koridor raporu. Aynı bilgi GLB içinde `extras.derbiArena` olarak da gömülüdür. |
| `kod/HorseController.js` | — | Klipleri hıza göre karıştıran hareket denetleyicisi (three.js). Mantığı her motora taşınabilir. |
| `kod/demo.html` | — | Çalışan demo: 6 at pistte koşar; kırbaç, dizgin, yorgunluk ve kamera denenebilir. |
| `kod/kaynak/HorseAnimator.ts` | — | Gerçek zamanlı prosedürel çözücü (IK bacaklar, toynak kilidi, jokey, kırbaç kolu). |
| `kod/kaynak/VenueDetail.ts` | — | Hareketli seyirci (shader), toynak tozu parçacıkları, prosedürel pist dokuları, bulutlu gökyüzü. |
| `kod/pisirme/` | — | GLB'leri yeniden üreten pişirme aracı (`bake.ts` + `run.py`). |

## At & jokey: bu sürümde neler var

**Bacaklar (gerçekçilik)**
- Toynaklar zemine **düz** basar. Modelin üç toynağı orijinalde geriye katlanmış (tırnak ucunda koşma görüntüsü) olarak modellenmişti. Bu toynaklar, ucu öne bakan doğru toynakla değiştirildi; sağ tarafta aynalandı.
- Basış anında toynak yere kilitlenir; ayak kayması yoktur (adım uzunluğu = hız / adım frekansı).
- Yük altında bilek (fetlock) çöker. Basışın sonunda topuk kalkar, salınımda bacak katlanır.
- Ön dizde eklem öne, arka hock'ta geriye bükülür.
- Gerçek ayak sıraları uygulanır: yürüyüş 4 vuruş, tırıs çapraz çiftler, canter 3 vuruş, çapraz dörtnala (sağ lead) ve uçuş fazı.
- Adım frekansları gerçek atlara göre ayarlıdır: yürüyüş 0.7–1.1 Hz, tırıs 1.3–1.6, canter 1.55–1.9, dörtnala 2.05–2.4.

**Jokey & kırbaç**
- Jokeye **gerçek kol kemikleri** eklendi: `jockey_arm_upper_R → jockey_arm_fore_R → jockey_hand_R` (jokeyin sağ kolu). Kırbaç (`jockey_whip`) el kemiğine bağlı ayrı bir ağdır.
- Kırbaç hareketi: kol omuzdan kalkar (el başın üstüne), ön kol kırbacı geriye kurar, ardından kol hızlanarak geriye-aşağı savrulur ve dizgine döner (0.55 sn). Gövde vuruş yönüne döner.
- Kırbaç eli dizginden ayrılır, dizgin diğer elde kalır (gerilen dizgin şeridi oluşmaz).
- Jokey atın inip kalkmasını yay-sönümlü olarak emer. Dörtnalda öne kapanır, dizginde doğrulur, elle sürmede adımla birlikte iter. Yorgunken çöker.

## Animasyon klipleri

Tüm klipler **yerinde** (root motion yok) ve **faz 0 = arka-sol toynak basışı** ile başlar. Bu yüzden klipler arası geçişte adım bozulmaz.

| Klip | Süre (sn) | Adım Hz | Pişirildiği hız (m/s) | Döngü | Açıklama |
|---|---|---|---|---|---|
| idle | 1.0 | — | 0 | evet | Ayakta bekleme (kapı / paddock) |
| walk | 1.046 | 0.956 | 1.6 | evet | Yürüyüş, 4 vuruş |
| trot | 0.699 | 1.43 | 3.8 | evet | Tırıs, çapraz çiftler |
| canter | 0.580 | 1.725 | 7.5 | evet | Canter, 3 vuruş (sağ lead) |
| gallop | 0.444 | 2.253 | 15 | evet | Dörtnala, yarış seyri |
| gallop_sprint | 0.427 | 2.345 | 17.5 | evet | Son düzlük sprinti, jokey pompalar |
| gallop_rein | 0.455 | 2.197 | 13.5 | evet | Dizgin tutma: jokey doğrulur |
| gallop_push | 0.874 | 2.289 | 16 | evet | Elle sürme (2 adım) |
| gallop_whip | 0.867 | 2.308 | 16.5 | **hayır** | Kırbaç (2 adım, tek seferlik) |
| cooldown_trot_tired | 1.418 | 1.41 | 3.6 | evet | Finiş sonrası yorgun tırıs, baş aşağı |
| walk_tired | 1.064 | 0.94 | 1.5 | evet | Yorgun yürüyüş |

## Hareket kuralları (her motorda aynı)

1. **Atı oyun kodu ilerletir:** `konum += yön × hız × dt`. Klipler yerinde koşar.
2. **Ayak kaymasın:** klibin oynatma hızı adım frekansına bağlanır:
   `oynatmaHızı = strideHz(v) / klip_strideHz`
   `strideHz(v)`: yukarıdaki gait tablosunda, gait içinde doğrusal (bkz. `HorseController.js` → `GAIT_TABLE`).
3. **Gait seçimi:** v < 2.5 m/s → walk · < 5.5 → trot · < 9.5 → canter · ≥ 9.5 → gallop (> 16.8 → gallop_sprint). Geçiş 0.25 sn.
4. **Kırbaç:** `gallop_whip` tek seferlik çalınır (0.12 sn geçiş), bitince dörtnalaya geri döner.
5. **Yorgunluk:** finişten sonra `cooldown_trot_tired` → `walk_tired`.
6. **Toynak sesi ve toz:** `footfallPhases` (meta) her gait için bacak başına basış fazını verir (`legOrder = fl, fr, rl, rr`). Örneğin dörtnala `[0.30, 0.42, 0.00, 0.12]`. Adım fazı bu değeri geçtiğinde ses ve toz tetiklenir.
7. **Model yönü:** Model **+Z**'ye bakar. Yön açısı h (hareket = (cos h, sin h)) için `rotation.y = π/2 − h`.

### three.js'te kullanım
```js
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { HorseController } from './HorseController.js';

const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync('derbi_at_jokey_mobil.glb');
const meta = gltf.scene.userData.derbiArena;            // GLB'ye gömülü
const model = SkeletonUtils.clone(gltf.scene);           // her at için ayrı kopya
scene.add(model);
const horse = new HorseController(model, gltf.animations, meta);
horse.onFootfall((leg) => playHoofSound(leg));
// her kare:
horse.update(dt, speedMps, { rein, push, sprint, tired });
// kırbaç:
horse.whip();
```
Demo: klasörü bir yerel sunucuyla açın (`npx serve .` veya `python -m http.server`), ardından `kod/demo.html`'e gidin.

### Unity (glTFast)
- **Motor sürümünü** (`derbi_at_jokey.glb`) kullanın. Mobil sürüm için meshopt eklentisi gerekir.
- glTFast klipleri varsayılan olarak *Legacy Animation* içe aktarır. Mecanim için içe aktarma ayarlarında "Animation Method: Mecanim" seçin.
- Blend Tree (1D, parametre = hız m/s) kurun: 0 idle, 1.6 walk, 3.8 trot, 7.5 canter, 15 gallop, 17.5 gallop_sprint. `Animator.speed = strideHz(v) / klip_strideHz` kuralını script'te uygulayın.
- Kırbaç için ayrı katman veya tek seferlik state (`gallop_whip`) kullanın.

### Godot 4
- GLB'yi doğrudan sürükleyin. Klipler `AnimationPlayer` içinde gelir. `AnimationTree` → BlendSpace1D (hız), kırbaç için OneShot düğümü.
- `speed_scale` ile adım frekansı kuralını uygulayın.

### Unreal 5
- glTF Importer (Interchange) ile içe aktarın. Skeletal Mesh + Animation Sequence'ler oluşur. Blend Space 1D (hız) + Montage (kırbaç).

### Blender
- File → Import → glTF 2.0. Klipler Action olarak gelir (NLA / Action Editor).

## Hipodrom
- Pist ölçüleri: merkez yarıçap 143 m, düzlük 450 m, finiş x = 30, kum iç rayı R 129, çim iç rayı R 102 (ayrıntılar `derbi_hipodrom.meta.json` içinde).
- **Yeşil duvar düzeltildi:** Yarış koridoru ışın testiyle tarandı. Kum ve çim pistin içinden geçen çit (`entrance_parking__hedge`) kaldırıldı.
- **Start kapıları** (`start_gate_1200/1600/2000`) bilinçli olarak pist üzerindedir. Oyunda yalnızca yarışın kendi kapısını görünür yapın ve çıkıştan sonra pistten çekin. Diğer kapılar açık kalırsa atlar içlerinden geçer.
- Seyirciler (`crowd_0…7`) statik pozdadır (kollar yukarı, bayrak, alkış). Hareketli seyirci istiyorsanız bu düğümleri gizleyip `kod/kaynak/VenueDetail.ts` → `createCrowd()` kullanın (InstancedMesh + shader animasyonu).
- Kum ve çim dokuları prosedürel olarak üretildi: tırmık izleri, toynak izleri, biçme şeritleri ve normal haritaları.

## Lisans notu
- Kaynak at/jokey modeli ve hipodrom, bu projeye **sizin yüklediğiniz** dosyalardan (ve hipodrom üretim betiklerinden) türetildi. Ticari kullanım hakları o kaynakların lisansına bağlıdır; yayından önce doğrulayın.
- Bu pakette eklenen her şey (kol kemikleri, kırbaç, animasyon klipleri, dokular, seyirci, kod) prosedürel olarak üretildi ve projenize serbestçe dahil edilebilir.
- Model ve hipodrom kurgusaldır, gerçek bir hipodromun birebir ölçüsü değildir. TJK ile resmî bağlantısı yoktur.

## Bilinen sınırlar
- Animasyonlar motion-capture değildir; prosedürel çözücüden pişirildi.
- Kırbaç sağ elde (pistin dışı tarafı) ve tek yönlüdür. Sol el kırbaç gerekirse aynı yöntemle eklenebilir.
- Dört toynak aynı şablondan türetildiği için birbirine benzer.
- Statik seyirci, motor sürümünde dosyayı büyütür (24 MB). Mobilde `_mobil` sürümü kullanın.
