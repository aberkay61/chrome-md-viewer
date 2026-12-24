# Akış

```mermaid
flowchart LR
  A[Ölçüm] -->|her 5 dk| B{Eşik aşıldı mı?}
  B -- evet --> C[Uyarı gönder]
  B -- hayır --> D[(Veritabanı)]
```

## Formüller

Ortalama $\bar{x} = \frac{1}{n}\sum_{i=1}^{n} x_i$ ile bulunur; fiyatı 5$ ile 10$ arasında.

$$
\sigma = \sqrt{\frac{1}{n}\sum_{i=1}^{n}(x_i - \bar{x})^2}
$$

## Sıra

```mermaid
sequenceDiagram
  participant S as Sensör
  participant K as Kuyruk
  S->>K: ölçüm
  K-->>S: tamam
```

```mermaid
flowchart LR
  A --> 
```

- [ ] Birinci iş
- [x] İkinci iş

Son satır.
