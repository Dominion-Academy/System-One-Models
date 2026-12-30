---
title: "Calibrated probabilities: reliability, ECE and Brier score"
description: "Check whether model confidence matches reality: reliability bins, ECE, Brier score, dev and hold-out splits, and sample-size intervals."
---

A probability is useful only if it matches how often the event happens. If a forecaster says “70% rain” on many days and it rains on about 7 out of 10 of those days, the forecasts are calibrated. This article shows how to check that for a model’s answers and why accuracy alone is not enough.

## Two different properties: accuracy and calibration

A forecaster in a city where it rains 30% of days can say “30% rain” every day. The forecast is perfectly calibrated: among all days with a 30% forecast, 30% were rainy. It is also useless, because it never tells you whether today is rainy.

For a classifier the same distinction holds. A model can be accurate on average but overconfident on individual tickets. Calibration tells you whether the number `0.8` can be read as “80% of such cases are correct”. The course checks this on a toy weather forecast first, because the numbers can be verified by hand.

## Reliability bins

The course script `src/modules/m3_calibration/weather.py` has ten days: a forecast probability and whether it rained.

| Days | Forecast | Actually rained |
|---|---|---|
| 1-4 | `0.1` | 1 of 4 |
| 5-6 | `0.5` | 1 of 2 |
| 7-10 | `0.9` | 3 of 4 |

`reliability_bins` in `src/ticketdesk/calibration.py` splits the probability range into bins (5 bins by default), then computes for each non-empty bin:

- `mean_probability`: the average forecast in the bin;
- `observed`: the share of cases where the event actually happened;
- `count`: how many cases landed in the bin.

```python
def reliability_bins(
    probabilities: list[float], outcomes: list[bool], n_bins: int = 5
) -> list[Bin]:
    bins = []
    for index in range(n_bins):
        low, high = index / n_bins, (index + 1) / n_bins
        inside = [
            (p, y)
            for p, y in zip(probabilities, outcomes, strict=True)
            if low <= p < high or (index == n_bins - 1 and p == 1.0)
        ]
        if not inside:
            continue
        bins.append(
            Bin(
                low=low,
                high=high,
                count=len(inside),
                mean_probability=sum(p for p, _ in inside) / len(inside),
                observed=sum(y for _, y in inside) / len(inside),
            )
        )
    return bins
```

Run the weather example:

```bash
uv run python -m src.modules.m3_calibration.weather
```

Verified output:

```text
forecaster
  bin        n   mean p   observed
  0.0-0.2    4   0.10     0.25  #####
  0.4-0.6    2   0.50     0.50  ##########
  0.8-1.0    4   0.90     0.75  ###############
  ECE: 0.120, Brier: 0.218

always 50%
  bin        n   mean p   observed
  0.4-0.6   10   0.50     0.50  ##########
  ECE: 0.000, Brier: 0.250

forecaster: ECE = 0.12, Brier = 0.218
always 50%: ECE = 0.00, Brier = 0.250
```

The middle bin is honest: average forecast `0.50`, rain on half the days. The outer bins are not: `0.10` produced rain 25% of the time, and `0.90` produced rain 75% of the time.

## ECE: expected calibration error

To collapse the table into one number, compute the weighted average gap between forecast and fact:

`ECE = sum(count / total * abs(mean_probability - observed))`

For the forecaster: `0.4 * |0.10 - 0.25| + 0.2 * |0.50 - 0.50| + 0.4 * |0.90 - 0.75| = 0.12`. The average promise differs from outcomes by 12 percentage points. Closer to 0 is better calibrated.

```python
def expected_calibration_error(
    probabilities: list[float], outcomes: list[bool], n_bins: int = 5
) -> float:
    total = len(probabilities)
    return sum(
        b.count / total * abs(b.mean_probability - b.observed)
        for b in reliability_bins(probabilities, outcomes, n_bins)
    )
```

ECE depends on `n_bins`; compare models only with the same number of bins. It also has a blind spot: “always 50%” gets `ECE = 0.00` on a 50/50 dataset while distinguishing nothing. That is why the course uses a second metric.

## Brier score

Brier score evaluates each case separately and squares the error:

`Brier = mean((p - y)^2)`, where `y` is `1` for an event and `0` otherwise.

A confident correct forecast `0.9` costs `0.01`; a confident wrong forecast `0.9` costs `0.81`; a `0.5` forecast always costs `0.25`. For the forecaster the average is `0.218`, while “always 50%” gets `0.250`. ECE asks “can I trust the number?”, Brier adds “does the predictor distinguish cases at all?”. Read both.

## Tickets and splits

The course dataset is `src/ticketdesk/data/tickets.jsonl`: 120 synthetic English tickets, 30 per category and 32 urgent. Each line has this shape:

```json
{"id": "t001", "split": "dev", "subject": "Charged twice", "body": "I was charged twice for the annual plan today. My card is now over its limit and payroll runs tomorrow. Please refund one charge.", "category": "billing", "urgent": true}
```

The `split` field divides data into:

- **dev** (62 tickets): inspect errors, change question wording and tune thresholds as many times as needed;
- **hold-out** (58 tickets): still untouched until final evaluation, then used once to get an honest estimate.

If you tune a threshold on all 120 tickets, part of its “best” value is luck on this sample. Hold-out exposes that overfitting. `src/ticketdesk/dataset.py` loads the rows into `LabeledTicket` objects; `load_tickets("dev")` returns one split.

Small samples make estimates noisy. `sample_size.py` computes 95% Wilson intervals for an observed accuracy of 0.80:

```bash
uv run python -m src.modules.m3_calibration.sample_size
```

Verified output (Russian labels):

```text
Измерили точность 0.80. Где на самом деле точность модели (95%)?
     20 примеров: от 0.58 до 0.92
     58 примеров: от 0.67 до 0.88
    100 примеров: от 0.71 до 0.87
    200 примеров: от 0.74 до 0.85
    400 примеров: от 0.76 до 0.84
   1000 примеров: от 0.77 до 0.82
```

On 58 tickets, 0.80 means somewhere between 0.67 and 0.88. Two models at 0.78 and 0.82 are indistinguishable on that sample, and halving the interval takes roughly four times more data. Before labelling, set an error budget (“no more than 1 missed urgent ticket per 100”); it tells you how large the sample must be. With 32 urgent examples, a budget of 1 per 100 cannot be verified.

## Running Laya on the dataset

`src/modules/m3_calibration/collect.py` runs `typed_triage` on all 120 tickets and writes `runs/<label>.jsonl`, one row per ticket with true labels, predicted category and probabilities. It needs a running Laya server:

```bash
uv run --env-file src/modules/m2_local_models/backends/laya.env python -m src.modules.m3_calibration.collect laya
```

The run is saved in the repository as `runs/laya.jsonl`, so the analysis script needs no server:

```bash
uv run python -m src.modules.m3_calibration.reliability laya dev
```

Verified output (labels translated from Russian):

```text
laya, dev: 62 tickets
Category accuracy: 0.63
Baseline 'always billing': 0.26

Category: probability of the chosen option vs share correct
  bin        n   mean p   observed
  0.2-0.4   10   0.36     0.00
  0.4-0.6   23   0.48     0.52  ##########
  0.6-0.8   14   0.71     0.93  ###################
  0.8-1.0   15   0.87     0.93  ###################
  ECE: 0.140, Brier: 0.150

Urgency: probability of 'yes' vs share urgent
  bin        n   mean p   observed
  0.2-0.4    4   0.39     0.00
  0.4-0.6   54   0.47     0.24  #####
  0.6-0.8    4   0.69     1.00  ####################
  ECE: 0.244, Brier: 0.193
```

Category accuracy `0.63` beats the “always billing” baseline `0.26`. Above `0.6` the model is right 27 times out of 29; below `0.4` it never was. For urgency, almost all answers are squeezed into `0.4-0.6`, where only 24% are actually urgent. Very low probabilities look useful for ranking, but the number itself cannot be read as a true probability yet. [Thresholds](../thresholds/) shows how to turn these probabilities into decisions while accounting for the cost of mistakes.

## Source files

- [weather.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/m3_calibration/weather.py)
- [sample_size.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/m3_calibration/sample_size.py)
- [collect.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/m3_calibration/collect.py)
- [reliability.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/m3_calibration/reliability.py)
- [calibration.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/ticketdesk/calibration.py)
- [tickets.jsonl](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/ticketdesk/data/tickets.jsonl)

## Where to go next

Use the measured probabilities to choose [thresholds and error costs](../thresholds/), then test the model’s probabilistic weak spots in [Weaknesses and benchmarks](../weaknesses-and-benchmarks/).
