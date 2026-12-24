---
title: Ölçüm istasyonu
sürüm: 1.4
---

<div align="center">
  <img src="logo.svg" width="72" alt="Logo">

# Ölçüm İstasyonu

Bahçedeki sensörlerden veri toplayan küçük bir sunucu.

</div>

İstasyon her beş dakikada bir sıcaklık, nem ve ışık değerlerini okur, **yerel** veritabanına yazar ve
isteyene _sade_ bir rapor verir. Ağ kesilirse ölçümler [kuyrukta](#kuyruk) bekler.[^1]

## Kurulum

Önce Node.js 20 ya da üstünü kur, sonra depoyu indir:

```bash
git clone https://github.com/ornek/istasyon.git
cd istasyon && npm install
```

1) Sensörleri bağla.
1) `ayarlar.json` dosyasını aç:
   * Konumu gir
   * Ölçüm aralığını seç
     - en az `60` saniye
     - en çok `3600` saniye
1) Sunucuyu başlat ve <kbd>Ctrl</kbd> + <kbd>C</kbd> ile durdur.

### Yapılacaklar

- [x] Sıcaklık sensörü
- [x] Nem sensörü
- [ ] ~~Rüzgâr hızı~~ Yağış ölçer
- [ ] Şarj göstergesi

## Ayarlar

| Ayar      | Varsayılan | Birim    | Açıklama                              |
|:----------|-----------:|:--------:|---------------------------------------|
| `aralik`  |        300 |  saniye  | İki ölçüm arasındaki süre             |
| `esik`    |       38.5 |    °C    | Bu değerin üstünde uyarı gönderilir   |
| `gecmis`  |         90 |   gün    | Eski ölçümler bu süreden sonra silinir |

```ts
// Eşik aşılınca tek bir uyarı gönder
export async function denetle(olcum: Olcum): Promise<void> {
  if (olcum.sicaklik < ayarlar.esik) return;
  await uyar(`Sıcaklık ${olcum.sicaklik} °C oldu`, { tekrar: false });
}
```

> Sensör doğrudan güneş alıyorsa değerler 4–6 °C yüksek çıkar.
>
> Gölgede ve yerden 1,5 metre yüksekte ölç.

## Kuyruk

Ağ yokken ölçümler diske yazılır. Bağlantı gelince eskiden yeniye doğru gönderilir\
ve her biri için onay beklenir.

<details>
<summary>Kuyruk dosyasının biçimi</summary>

Her satır bir ölçümdür: `zaman;sensör;değer`

</details>

***

Kaynaklar: [sensör belgesi][belge], https://ornek.com/sensor_v2 ve <https://ornek.com/yardim>.

[belge]: https://ornek.com/belge "Sensör belgesi"

[^1]: Kuyruk en çok 10.000 ölçüm tutar.
    Dolunca en eskisi silinir.
