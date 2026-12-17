# GanyanRadar — 3D Yarış Sahası WebView Entegrasyonu

Oyun sekmesindeki 3D safkan ve jokey sahnesi (Three.js r160), gölgelenme, tüy dalgaları, kumaş kırışıklıkları ve koşu animasyonunu bozmadan uniform tabanlı shader üzerinden canlı renk değişimini destekler.

## Android WebView (Kotlin) Kullanımı

Oyun sekmesi açıkken JS tarafında `window.horse` köprüsü otomatik olarak tanımlanır ve seçimleri `localStorage` içine kaydeder:

```kotlin
// At tüy rengini değiştir (ör. Yağız: #1c1a19, Doru: #8a4b1f, Al: #b5532a)
webView.evaluateJavascript("window.horse?.setHorseColor('#1c1a19')", null)

// Jokey forma rengini değiştir (ör. Kırmızı: #c8321e, Yeşil: #1f7a5a, Mavi: #1f4fa0)
webView.evaluateJavascript("window.horse?.setSilkColor('#c8321e')", null)

// Bülten varsayılan renklerine geri dönmek için null gönderilebilir
webView.evaluateJavascript("window.horse?.setHorseColor(null)", null)
webView.evaluateJavascript("window.horse?.setSilkColor(null)", null)
```
