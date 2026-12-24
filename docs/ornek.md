# Bahçe İstasyonu

Bahçedeki sensörlerden veri toplayan küçük bir proje. İstasyon her beş dakikada bir sıcaklık, nem ve ışık değerlerini okur; toprak kuruyunca telefona bildirim gönderir.

## Yapılacaklar

- [x] Sıcaklık sensörünü bağla
- [x] Nem sensörünü bağla
- [ ] Sulama vanasını dene
- [ ] Kutuyu su geçirmez yap

## Ayarlar

| Ayar | Varsayılan | Açıklama |
|:--|--:|:--|
| `aralik` | 300 sn | İki ölçüm arasındaki süre |
| `esik` | %35 | Nem bunun altına inince sulama başlar |
| `gecmis` | 90 gün | Eski ölçümler bu süreden sonra silinir |

## Nasıl çalışır?

```mermaid
flowchart LR
  A[Sensör] -->|her 5 dk| B{Toprak kuru mu?}
  B -- evet --> C[Vanayı aç]
  B -- hayır --> D[(Kaydet)]
  C --> D
```

Son ölçümlerin ortalaması alınır, tek bir hatalı değer sulamayı başlatmaz:

$$
\bar{x} = \frac{1}{n}\sum_{i=1}^{n} x_i
$$

```js
// Toprak kuruduysa vanayı aç
if (ortalama(olcumler) < ayarlar.esik) {
  await vana.ac({ sure: 120 });
}
```

> Sensörü doğrudan güneş alan bir yere koyma; değerler olduğundan yüksek çıkar.
