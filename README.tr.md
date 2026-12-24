# Markdown Görüntüleyici

[English](README.md) | **Türkçe**

Bilgisayarındaki `.md` dosyalarını Chrome ve Edge'de düzgün gösteren, düzenleyen ve kaydeden tarayıcı eklentisi. Belgenin üzerine çizim yapabilir, metni boyayabilirsin.

![Eklentinin kısa tanıtımı: belge açılıyor, metin vurgulanıyor, üzerine çiziliyor, düzenlenip kaydediliyor](docs/tr/demo.gif)

**[Son sürümü indir](../../releases/latest)** · [Kurulum](#kurulum) · [Kullanım](#kullanım) · [Sorun giderme](#sorun-giderme)

## Neler yapar?

- **Okur:** başlıklar, tablolar, görev listeleri, renkli kod blokları, dipnotlar, Mermaid diyagramları ve matematik formülleri. Yanda içindekiler listesi durur, açık ve koyu tema vardır.
- **Düzenler:** metni doğrudan sayfada değiştirirsin, Markdown işaretlerini bilmen gerekmez.
- **Çizer:** metni boya, serbest çizgi, ok, dikdörtgen ve elips çiz. Renk, kalınlık ve opaklık ayarlanır.
- **Kaydeder:** aynı dosyanın üzerine ya da yeni bir dosyaya.
- **Takip eder:** dosyayı başka bir program değiştirirse sayfa kendini yeniler.

Tarayıcın Türkçeyse arayüz Türkçe, değilse İngilizce olur.

| Çizim | Düzenleme | Koyu tema |
|:-:|:-:|:-:|
| ![Vurgulanmış metin, ok ve elips](docs/tr/drawing.png) | ![Biçimlendirme çubuğu ve düzenlenen liste](docs/tr/editing.png) | ![Koyu temada diyagram, formül ve kod](docs/tr/dark.png) |

## Kurulum

Chrome ya da Edge'in 122 veya daha yeni bir sürümü gerekir.

### 1. İndir

1. [Son sürüm](../../releases/latest) sayfasından `chrome-md-viewer-….zip` dosyasını indir.
2. Zip'e sağ tıkla, **Tümünü ayıkla** de ve silmeyeceğin bir yere çıkar. Örneğin `Belgeler` klasörü.

Tarayıcı eklentiyi bu klasörden çalıştırır. Klasörü sonradan silme ya da taşıma.

### 2. Tarayıcıya yükle

![Uzantılar sayfası: sağ üstte Geliştirici modu, solda Paketlenmemiş öğe yükle düğmesi](docs/tr/install.png)

1. Adres çubuğuna `chrome://extensions` yaz. Edge'de `edge://extensions`.
2. **Geliştirici modu**'nu aç.
3. **Paketlenmemiş öğe yükle**'ye tıkla ve çıkardığın klasörün içindeki **`dist`** klasörünü seç.
4. Eklentinin **Ayrıntılar** sayfasına gir ve **Dosya URL'lerine erişime izin ver** seçeneğinin açık olduğunu kontrol et.

### 3. Dene

Çıkardığın klasördeki `ornek.md` dosyasını tarayıcı penceresine sürükle. Yukarıdaki tanıtımda gördüğün belge açılır.

### 4. Çift tıklayınca açılsın (isteğe bağlı)

1. Bir `.md` dosyasına sağ tıkla, **Birlikte aç > Başka bir uygulama seç** de.
2. Chrome ya da Edge'i seç ve **Her zaman**'a bas.

### 5. Kaydederken dosya seçtirmesin (isteğe bağlı, Windows)

Tarayıcılar eklentilerin İndirilenler klasörü dışına kendiliğinden yazmasına izin vermez. Bu yüzden başka klasördeki bir dosyayı ilk kez kaydederken senden dosyayı seçmeni ister. Küçük bir yardımcı bunu kaldırır:

1. `helper` klasöründeki **`install.cmd`** dosyasına çift tıkla. Yönetici izni istemez.
2. Uzantılar sayfasında eklentinin yenile düğmesine bas ve açık `.md` sekmelerini yenile.

Windows, internetten indirilen dosya için bir uyarı gösterebilir. İstersen önce `install.cmd`, `install.ps1` ve `write.ps1` dosyalarını Not Defteri ile açıp ne yaptıklarına bak; hepsi kısa ve okunabilir betiklerdir.

Yardımcı yalnızca bu eklentiyle konuşur ve yalnızca var olan `.md` / `.markdown` dosyalarının üzerine yazar. Arka planda çalışmaz, her kayıtta açılıp kapanır. `%LOCALAPPDATA%\MarkdownViewerHelper` klasörüne, yalnızca senin Windows kullanıcın için kurulur.

## Kullanım

### Kaydetme

| Düğme | Kısayol | Ne yapar? |
|---|---|---|
| **Üstüne kaydet** | Ctrl+S | Açık olan dosyanın üzerine yazar |
| **Kaydet** | Ctrl+Shift+S | Yer ve ad sorar, yeni bir dosyaya yazar. Açık olan dosya değişmez |

Okurken bu düğmeler yalnızca kaydedilecek bir değişiklik varsa görünür.

### Çizim ve vurgulama

| Araç | Nasıl kullanılır? |
|---|---|
| **Vurgula** | Metnin üzerinden geç ya da önce metni seçip düğmeye bas |
| **Çiz** | Serbest çizgi, düz çizgi, ok, dikdörtgen ya da elips seç. **Shift** basılıyken açı düzelir, kare ve daire çıkar |
| **Silgi** | Çizginin ya da boyanın üzerinden geç |

- Renklerin en sonundaki çember istediğin rengi seçtirir. Yanındaki düğme kalınlık ve opaklık ayarını açar.
- Ctrl+Z geri alır, Ctrl+Y yineler, Esc aracı bırakır.
- Çizimler, kaydedince `.md` dosyasının sonuna görünmez bir not olarak yazılır. Belge başka programlarda normal görünür. O notu silersen yalnızca çizimler gider.

### Okurken

- Görev kutularına (`- [ ]`) doğrudan tıklayabilirsin. İşaret, kaydedince dosyaya yazılır.
- Diyagramlar ` ```mermaid ` bloğuyla, formüller `$x^2$` ya da `$$…$$` ile yazılır. Düzenlerken kaynak metinleri görünür.

## Gizlilik

Eklenti veri toplamaz ve hiçbir yere veri göndermez. Belgelerin bilgisayarında kalır; tema ve kalem gibi tercihlerin tarayıcında saklanır. Açtığın belgede internetten gelen bir resim varsa tarayıcı o resmi kendi adresinden yükler.

| İzin | Neden gerekli? |
|---|---|
| Dosya URL'leri | Açtığın `.md` dosyasını okumak için |
| İndirmeler | İndirilenler klasöründeki dosyaların üzerine kaydetmek için |
| Yerel uygulamayla iletişim | İsteğe bağlı yazma yardımcısı için |
| Depolama | Tema ve kalem tercihlerini hatırlamak için |

## Sorun giderme

| Sorun | Çözüm |
|---|---|
| `.md` dosyası düz metin görünüyor | Eklentinin **Ayrıntılar** sayfasında **Dosya URL'lerine erişime izin ver** seçeneğini aç, sonra sekmeyi yenile |
| Kaydederken dosya seçtiriyor | [Yazma yardımcısını](#5-kaydederken-dosya-seçtirmesin-isteğe-bağlı-windows) kur |
| Yardımcı kurulu ama yine soruyor | Eklentinin klasörü taşındıysa `install.cmd` dosyasına yeniden çift tıkla, eklentiyi ve sekmeyi yenile |
| Kaydederken gereksiz bir indirme penceresi çıkıyor | Tarayıcının indirme ayarlarında her indirmede konum sorma seçeneğini kapat |

## Güncelleme ve kaldırma

**Güncelleme:** yeni zip'i aynı klasörün üzerine çıkar, uzantılar sayfasında eklentinin yenile düğmesine bas.

**Kaldırma:** yardımcıyı kurduysan önce `helper` klasöründeki `uninstall.cmd` dosyasına çift tıkla. Sonra uzantılar sayfasında **Kaldır**'a bas ve klasörü sil.

## Geliştirme

Node.js 22.12 ya da 24 gerekir.

```
npm install
npm run build
```

Ardından `dist` klasörünü yukarıdaki gibi yükle.

| Komut | Ne yapar? |
|---|---|
| `npm run typecheck` | Tür denetimi |
| `npm test` | Birim testleri (Windows) |
| `npm run e2e -- chrome` | Gerçek tarayıcıda testler (Windows). `edge` de yazılabilir |
| `npm run package` | Dağıtım zip'ini üretir (Windows) |
| `npm run demo` | Bu sayfadaki görüntüleri yeniden üretir (Windows, ffmpeg gerekir) |

## Lisans

[MIT](LICENSE). Kullanılan kütüphanelerin ve yazı tiplerinin lisansları indirilen zip'in içindeki `THIRD-PARTY-LICENSES.txt` dosyasındadır.
