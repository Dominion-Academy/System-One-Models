---
title: "Decision thresholds and error cost for Jev and Laya"
description: "Choose urgency and category thresholds from the price of false positives, missed tickets and manual review, then verify the result on hold-out."
---

A probability becomes an action through a threshold. For urgency, `0.45` already exists in [thresholds.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/ticketdesk/thresholds.py), and `0.40`/`0.60` split categories between automatic routing, an LLM and a human. This article explains where those numbers come from and why `0.5` is not automatically the right starting point.

## Two errors with a price

For an urgent/not-urgent decision there are two ways to be wrong:

- **False negative (FN)**: the ticket is urgent, the model says not urgent. A customer with a broken production system waits in the general queue.
- **False positive (FP)**: the ticket is not urgent, the model says urgent. On-call staff drop their work for a dark-theme request.

Raising the threshold lowers FP and raises FN. Lowering it does the opposite. You cannot make both zero, so the choice is which error your service can afford more often. To make the choice explicit, assign each error a price. In `src/modules/m3_calibration/choose_thresholds.py`:

```python
# Условные цены ошибок в долларах. Подставьте свои.
MISSED_URGENT = 50.0  # срочный тикет ждал в общей очереди
FALSE_URGENT = 5.0  # дежурный отвлёкся на несрочный тикет
WRONG_ROUTE = 8.0  # тикет ушёл не в ту команду и вернулся
HUMAN_REVIEW = 2.0  # оператор вручную выбрал категорию
```

How to estimate them: `FALSE_URGENT` is the minutes of on-call time spent on a false alarm multiplied by the cost of a minute. `MISSED_URGENT` is a missed SLA penalty, compensation or the share of cancelled subscriptions after a bad experience. If you do not know the exact number, start with an approximate ratio, for example a missed urgent ticket is ten times worse than a false alarm. For choosing a threshold, the ratio matters more than the absolute amounts. The total cost of a threshold is `FN * MISSED_URGENT + FP * FALSE_URGENT`.

## Choosing the urgent threshold

`urgent_cost` counts both errors for one threshold:

```python
def urgent_cost(rows: list[Row], threshold: float) -> tuple[int, int, float]:
    false_negatives = sum(r["urgent"] and r["urgent_probability"] < threshold for r in rows)
    false_positives = sum(not r["urgent"] and r["urgent_probability"] >= threshold for r in rows)
    cost = false_negatives * MISSED_URGENT + false_positives * FALSE_URGENT
    return false_negatives, false_positives, cost
```

The script reads the saved Laya run, tries thresholds from `0.30` to `0.90` in steps of `0.01` on dev, picks the cheapest and then checks that threshold once on hold-out. No server is needed because `runs/laya.jsonl` is in the repository:

```bash
uv run python -m src.modules.m3_calibration.choose_thresholds laya
```

Verified output for urgency (labels translated from Russian; the script prints labels in Russian):

```text
Urgency (laya, dev: 62)
  threshold  missed  false  cost, $
  0.40            0     41      205
  0.42            0     28      140
  0.44            0     18       90
  0.46            1     10      100
  0.48            1      8       90
  0.50            2      7      135
  0.52            3      2      160
  0.54            6      1      305
  0.56            8      0      400
  ...
  Best threshold on dev: 0.45
  Hold-out: missed 0, false 24, cost $120
  Hold-out with threshold 0.50: missed 1, false 11, cost $105
```

The best dev threshold is `0.45`, but on hold-out it costs `$120`, while keeping the old `0.50` costs `$105`. The selection did not help. The reason is visible in the numbers: the difference between neighbouring thresholds is one or two tickets, and one missed urgent ticket costs `$50`. On 62 dev tickets with 17 urgent, the `0.45` minimum is partly luck. Hold-out is there to catch exactly this.

The practical lessons for this dataset:

- Thresholds between `0.45` and `0.50` lie in a shallow valley with roughly the same cost. With 62 examples we cannot resolve it more finely.
- Thresholds outside the valley (`0.40` or `0.55+`) are clearly worse.
- The bigger problem is that Laya squeezes almost all urgent probabilities into `0.4-0.6`. A better model, fine-tuning or a separate path for uncertain tickets helps more than moving the threshold by `0.01`.

## Category threshold and three zones

For categories there is a third option: send an uncertain ticket to a human. A human almost never makes a routing mistake, but their time costs money. If the probability of the chosen category is below the threshold, the ticket goes to an operator (`HUMAN_REVIEW`, `$2`); above the threshold it is routed automatically, and every mistake costs `WRONG_ROUTE` (`$8`):

```python
def category_cost(rows: list[Row], threshold: float) -> tuple[int, int, float]:
    auto = [r for r in rows if r["category_probability"] >= threshold]
    errors = sum(r["predicted_category"] != r["category"] for r in auto)
    escalated = len(rows) - len(auto)
    return escalated, errors, errors * WRONG_ROUTE + escalated * HUMAN_REVIEW
```

The same command prints the category table:

```text
Category (laya, dev: 62)
  threshold  to human  errors in auto  cost, $
  0.00              0              23      184
  0.30              1              22      178
  0.40             10              13      124
  0.50             24               5       88
  0.60             33               2       82
  0.70             39               1       86
  0.80             47               1      102
  0.90             57               0      114
  Best threshold on dev: 0.54
  Hold-out: to human 21 of 58, errors in auto 6, cost $90
  Hold-out without escalation: errors 20, cost $160
```

Here tuning did help: on hold-out, escalation costs `$90` instead of `$160` without it. Raising the threshold from `0.30` to `0.50` adds many manual reviews and removes most errors — the sign of a useful confidence signal. But at `0.54`, 21 of 58 hold-out tickets go to a human, more than a third. Is the support team ready for that load? That is a separate constraint.

The table also shows that the middle is not uniform. In the `0.4-0.6` range the model is right about half the time; below `0.4` it is almost never right. So the service uses two thresholds and three zones:

| Category probability | Decides | Why |
|---|---|---|
| `>= 0.60` | Laya | on dev, 2 errors among 29 tickets |
| `0.40-0.60` | LLM | cheaper than a human and reads the letter more carefully |
| `< 0.40` | Human | likely ambiguous cases |

The values live in [thresholds.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/ticketdesk/thresholds.py) next to the model and data they were chosen for:

```python
VERSION = "laya-dev-2026-11-03"
URGENT = 0.45
CATEGORY_AUTO = 0.60
CATEGORY_HUMAN = 0.40
```

Thresholds belong to the pair “model + data”. If you switch from Laya to Jev or fine-tune the model, calibrate and choose them again. Do not copy thresholds between models: their probabilities are not comparable.

## Checking a second model

To run the same cycle on Jev or Ollama, collect a run with the matching env file and label, then pass that label to the analysis scripts:

```bash
uv run --env-file src/modules/m2_local_models/backends/jev.env python -m src.modules.m3_calibration.collect jev
uv run python -m src.modules.m3_calibration.reliability jev dev
uv run python -m src.modules.m3_calibration.choose_thresholds jev
```

`jev.env` expects your own TypeSafe API key; the repository does not contain one. Compare the two models by accuracy, ECE and Brier at the same number of bins, the spread of urgency probabilities, and finally the total cost on hold-out plus API calls, human load and data-residency requirements.

## Source files

- [choose_thresholds.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/m3_calibration/choose_thresholds.py)
- [thresholds.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/ticketdesk/thresholds.py)

## Where to go next

See where probabilities fail beyond thresholds in [Weaknesses and benchmarks](../weaknesses-and-benchmarks/), or put the thresholds to work in [System design patterns](../patterns/).
