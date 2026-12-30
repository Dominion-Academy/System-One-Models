---
title: "Decision logs, observability and cost per successful ticket"
description: "Log every decision with probabilities and threshold version, recompute calibration and thresholds from logs, and count cost per successful ticket."
---

Thresholds in `thresholds.py` were chosen on 62 synthetic tickets. Real tickets will differ, new topics will appear, customers will change wording, and the vendor will update the model. A month later the thresholds may be wrong, and you can only discover it from records of what the service actually did. This article covers the decision log, recomputing metrics from it, and the full cost of a successful decision.

## What a decision log stores

Observability means being able to answer from records: “what did the service do, and why?” The main tool for a prediction service is a decision log: one JSON line per decision. The record type lives in [decision_log.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/ticketdesk/decision_log.py):

```python
@dataclass(frozen=True)
class DecisionRecord:
    ticket_id: str
    model: str
    thresholds_version: str
    route: str
    predicted_category: str | None
    category_probability: float
    urgent_probability: float
    latency_ms: float
    error: str | None = None
```

| Field | Why it is there |
|---|---|
| `ticket_id` | Link the decision to the outcome: what category the operator eventually set |
| `model` | After switching models, old and new rows must not be mixed |
| `thresholds_version` | Which thresholds were active; `VERSION` lives in `thresholds.py` |
| `category_probability`, `urgent_probability` | Raw probabilities, so thresholds can be recomputed later |
| `route` | Share of tickets in each cascade zone and load on people |
| `latency_ms` | Response time; a growing median shows trouble before complaints arrive |
| `error` | Fallbacks and their reasons from the reliability layer |

Probabilities are the most important part. If you store only “billing”, you can measure accuracy later but cannot ask what would happen at another threshold. Ticket text is retrieved by `ticket_id` when needed, so it is not stored in the log. JSONL fits log append: one line at a time, readable by pandas, DuckDB and most log tools. In production the file can become a database table or a logging service with the same fields.

`log_decision` adds an ISO UTC timestamp and appends the record. [log_decisions.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/m5_production/log_decisions.py) runs the cascade on all 120 tickets and writes `src/modules/m5_production/logs/decisions.jsonl`. It needs a running Laya server:

```bash
uv run --env-file src/modules/m2_local_models/backends/laya.env python -m src.modules.m5_production.log_decisions
```

One line looks like this:

```json
{"ts": "2026-11-03T17:01:34.118+00:00", "ticket_id": "t001", "model": "laya", "thresholds_version": "laya-dev-2026-11-03", "route": "auto", "predicted_category": "billing", "category_probability": 0.9349, "urgent_probability": 0.5178, "latency_ms": 2761.6, "error": null}
```

The run is already stored in the repository. In production, the real outcome arrives later from an operator; here the ground-truth labels from the dataset play that role.

## Recomputing from the log

[recompute_from_log.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/m5_production/recompute_from_log.py) joins the log with labels by `ticket_id` and repeats the calibration work on logged decisions. No server or key is needed:

```bash
uv run python -m src.modules.m5_production.recompute_from_log
```

Verified output:

```text
Решений: 120, версии порогов: {'laya-dev-2026-11-03': 120}
Задержка: медиана 643 мс, максимум 2762 мс
Маршруты: {'auto': 62, 'llm': 37, 'human': 21}

Категория по логу
  bin        n   mean p   observed
  0.2-0.4   21   0.35     0.05  #
  0.4-0.6   37   0.48     0.51  ##########
  0.6-0.8   28   0.72     0.86  #################
  0.8-1.0   34   0.88     0.97  ###################
  ECE: 0.120, Brier: 0.141
Порог категории по логу: 0.64 (к человеку 62, ошибок 2)
```

The maximum latency of 2.7 seconds belongs to the first ticket: Laya preloads weights at startup, but the first request still warms the model. The median is 643 ms. If the median rises to two seconds a week later, that is a reason to inspect the server before customers complain. The route distribution shows the load split: 62 automatic, 37 sent to the LLM, 21 to a human.

The threshold recomputation here uses all 120 tickets just as an example. In production, take a fresh log slice with real outcomes once a month, split it into dev and hold-out, recompute thresholds and assign the new thresholds a new `VERSION`. Then the log shows from which moment the new thresholds were active. Watch the zone shares by day, the fallback share and reasons, and the distribution of probabilities.

## Cost of a successful decision

Comparing Jev and an LLM by token price alone is misleading. A decision has three cost components: models, humans and errors.

```text
total = models + humans + errors

models = tickets * model calls per ticket
humans = tickets * share reviewed by a human * human review cost
errors = tickets * (1 - share reviewed by a human) * error rate * error cost
```

The total is then divided by successfully resolved tickets, not by all tickets:

```text
cost per success = total / (tickets - errors)
```

A cheap system that is wrong half the time does not do the same useful work as an accurate one; dividing by successes accounts for that. The course models a scenario in [cost.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/ticketdesk/cost.py):

```python
@dataclass(frozen=True)
class Scenario:
    name: str
    model_cost: float  # model calls per ticket, $
    llm_share: float  # share of tickets with an extra LLM call
    llm_cost: float  # price of that LLM call, $
    human_share: float  # share of tickets resolved by a human
    human_cost: float  # price of manual review per ticket, $
    error_rate: float  # share of errors among automatically resolved tickets
    error_cost: float  # price of one error, $
```

`breakdown` implements the formulas above. The script [cost_per_success.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/m5_production/cost_per_success.py) compares three scenarios for 1000 tickets: humans only, LLM only, and the cascade. For the cascade, the zone shares come from the hold-out run (`cascade_demo.py`): 33 auto with 3 errors, 14 to LLM, 11 to human out of 58 tickets. LLM error rates are assumptions, marked as such in the code: 0.15 over the whole flow and 0.30 on the harder tickets that reach the LLM in the cascade.

Run it — no server or key is needed:

```bash
uv run python -m src.modules.m5_production.cost_per_success
```

Verified output:

| Scenario (1000 tickets) | Models, $ | Humans, $ | Errors, $ | Total, $ | Per success, $ |
|---|---|---|---|---|---|
| Humans only | 0.00 | 2000.00 | 0.00 | 2000.00 | 2.0000 |
| LLM only | 2.00 | 0.00 | 1200.00 | 1202.00 | 1.4141 |
| Cascade | 0.50 | 379.31 | 993.10 | 1372.91 | 1.5675 |

Models cost almost nothing: two dollars for the LLM-only flow and 50 cents for the cascade out of a total of 1,200-2,000 dollars. Even if the LLM price grows fivefold, the total changes by about 1%. What dominates is errors and human time: in the LLM-only scenario, 1,200 of 1,202 dollars are error costs; in the cascade, 72% are errors and 28% human review.

With these assumptions the cascade is more expensive than LLM-only (`1.57` vs `1.41` per success) but cheaper than humans only (`2.00`). It sends 19% of tickets to a human where the models are likely to err. The result depends on the one number we did not measure: the LLM error rate on hard tickets:

| LLM error rate on hard tickets | Cascade, $ per success | Cheaper than LLM only? |
|---|---|---|
| 0.15 | 1.1877 | yes |
| 0.20 | 1.3109 | yes |
| 0.25 | 1.4375 | no |
| 0.30 | 1.5675 | no |
| 0.40 | 1.8386 | no |

The script puts the break-even at about `0.25`: the cascade is cheaper only while the LLM makes no more than roughly a quarter errors on hard tickets. Measure that rate on 50-100 tickets from the middle zone before choosing. What is already clear without that measurement: the cascade is cheaper than fully manual handling.

## Source files

- [decision_log.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/ticketdesk/decision_log.py)
- [log_decisions.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/m5_production/log_decisions.py)
- [recompute_from_log.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/m5_production/recompute_from_log.py)
- [cost.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/ticketdesk/cost.py)
- [cost_per_success.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/m5_production/cost_per_success.py)
- [decisions.jsonl](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/m5_production/logs/decisions.jsonl)

## Where to go next

See the whole pipeline in the [Ticketdesk app](../../ticketdesk-app/) or build your own service in the [Final project](../../final-project/).
