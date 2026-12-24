# Garden Station

A small project that collects data from sensors in the garden. Every five minutes the station reads temperature, humidity and light levels, and sends a message to your phone when the soil gets dry.

## To do

- [x] Connect the temperature sensor
- [x] Connect the humidity sensor
- [ ] Test the water valve
- [ ] Make the box waterproof

## Settings

| Setting | Default | Description |
|:--|--:|:--|
| `interval` | 300 s | Time between two readings |
| `threshold` | 35% | Watering starts below this humidity |
| `history` | 90 days | Older readings are deleted |

## How it works

```mermaid
flowchart LR
  A[Sensor] -->|every 5 min| B{Is the soil dry?}
  B -- yes --> C[Open the valve]
  B -- no --> D[(Save)]
  C --> D
```

The latest readings are averaged, so a single wrong value does not start the watering:

$$
\bar{x} = \frac{1}{n}\sum_{i=1}^{n} x_i
$$

```js
// Open the valve when the soil is dry
if (average(readings) < settings.threshold) {
  await valve.open({ seconds: 120 });
}
```

> Keep the sensor out of direct sunlight, or the values will be too high.
