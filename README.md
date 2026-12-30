# System One Models: Jev, Kev, Laya

English | [Русский](README.ru.md)

<img src="static/system_one_models.jpeg" alt="System One Models: Jev, Kev, Laya — an engraved squid beside the course title" width="640" />

An open, hands-on course on System One models with runnable Python examples.

Read the full course online: https://dominion-academy.github.io/System-One-Models/  
Русская версия: https://dominion-academy.github.io/System-One-Models/ru/

## Main topics

- System One Models
- Question Types: Choice, Score, Noul
- Jev, Laya, Kev, Tev1
- Calibration, Thresholds
- System Design Patterns and Production Techniques

## Getting started

```bash
uv sync
```

```bash
LAYA_PORT=5000 uv run laya-serve
```

```powershell
$env:LAYA_PORT = "5000"; uv run laya-serve
```

```bash
uv run python -m src.modules.m1_system_one.first_request
```

Start with [What are System One models?](https://dominion-academy.github.io/System-One-Models/what-is-system-one/) or go straight to the [Quickstart](https://dominion-academy.github.io/System-One-Models/quickstart/).

## Course and code map

| Module | Topic | Course | Code examples |
|---|---|---|---|
| **1. System One** | Parsing LLM answers | [What are System One models?](https://dominion-academy.github.io/System-One-Models/what-is-system-one/) | [Parsing llm answers](src/modules/m1_system_one/parse_llm_reply.py) |
| | First Query | [Quickstart](https://dominion-academy.github.io/System-One-Models/quickstart/) | [Choice and Score](src/modules/m1_system_one/first_request.py), [Laya in process](src/modules/m1_system_one/laya_in_process.py) |
| | Question Types | [Noul, Choice and Score](https://dominion-academy.github.io/System-One-Models/questions/) | [Noul, Choice, Score](src/modules/m1_system_one/noul_choice_score.py), [Parallel vs sequential](src/modules/m1_system_one/parallel_vs_sequential.py) |
| | Ticket Triage | [Ticket triage](https://dominion-academy.github.io/System-One-Models/ticket-triage/) | [Example](src/modules/m1_system_one/ticket_triage.py), [Client](src/ticketdesk/client.py), [Questions](src/ticketdesk/questions.py), [Triage Function](src/ticketdesk/triage.py) |
| **2. Local Models** | Runtimes | [Local models](https://dominion-academy.github.io/System-One-Models/local-models/), [Runtimes](https://dominion-academy.github.io/System-One-Models/runtimes/) | [Running](src/modules/m2_local_models/run_tickets.py), [Comparing](src/modules/m2_local_models/compare_runs.py) |
| | Fine-tuning | [Fine-tuning Laya](https://dominion-academy.github.io/System-One-Models/finetuning/) | [Training tickets](src/modules/m2_local_models/finetune/tickets_train.csv) |
| **3. Calibration** | Held-out and calibration | [Calibration](https://dominion-academy.github.io/System-One-Models/calibration/) | [Dataset](src/ticketdesk/data/tickets.jsonl), [Dataset loader](src/ticketdesk/dataset.py), [Collect run](src/modules/m3_calibration/collect.py), [Runs I/O](src/modules/m3_calibration/runs_io.py), [Calibration](src/ticketdesk/calibration.py), [Reliability](src/modules/m3_calibration/reliability.py), [Weather](src/modules/m3_calibration/weather.py), [Sample size](src/modules/m3_calibration/sample_size.py) |
| | Thresholds | [Thresholds](https://dominion-academy.github.io/System-One-Models/thresholds/) | [Choose thresholds](src/modules/m3_calibration/choose_thresholds.py), [Service thresholds](src/ticketdesk/thresholds.py) |
| | Weaknesses | [Weaknesses and benchmarks](https://dominion-academy.github.io/System-One-Models/weaknesses-and-benchmarks/) | [Order, opinion, dice](src/modules/m3_calibration/weaknesses.py) |
| | LLM interface | [Questions and types](https://dominion-academy.github.io/System-One-Models/production/questions-and-types/) | [LLM interface](src/ticketdesk/llm.py) |
| **4. System Design Patterns** | Routing | [System design patterns](https://dominion-academy.github.io/System-One-Models/patterns/) | [Routing](src/modules/m4_patterns/routing.py) |
| | Guards | [System design patterns](https://dominion-academy.github.io/System-One-Models/patterns/) | [Guards](src/ticketdesk/guards.py), [Demo](src/modules/m4_patterns/guards_demo.py), [False alarms](src/modules/m4_patterns/guard_false_alarms.py) |
| | RAG | [System design patterns](https://dominion-academy.github.io/System-One-Models/patterns/) | [Help center](src/modules/m4_patterns/help_center.py), [Relevance](src/modules/m4_patterns/rag_relevance.py) |
| | Map-reduce | [System design patterns](https://dominion-academy.github.io/System-One-Models/patterns/) | [Map-reduce](src/modules/m4_patterns/map_reduce.py) |
| | Cascade, pipeline | [System design patterns](https://dominion-academy.github.io/System-One-Models/patterns/) | [Cascade](src/ticketdesk/cascade.py), [Cascade demo](src/modules/m4_patterns/cascade_demo.py), [Pipeline](src/ticketdesk/pipeline.py), [Pipeline demo](src/modules/m4_patterns/pipeline_demo.py) |
| **5. Production Techniques** | Typed triage | [Questions and types](https://dominion-academy.github.io/System-One-Models/production/questions-and-types/) | [Typed](src/ticketdesk/typed.py), [Example](src/modules/m5_production/typed_triage.py) |
| | Retries, fallback | [Reliability](https://dominion-academy.github.io/System-One-Models/production/reliability/) | [Resilient](src/ticketdesk/resilient.py), [Failures](src/modules/m5_production/failures_demo.py), [Overload](src/modules/m5_production/overload_demo.py) |
| | Observability | [Observability and cost](https://dominion-academy.github.io/System-One-Models/production/observability-and-cost/) | [Decision log](src/ticketdesk/decision_log.py), [Write log](src/modules/m5_production/log_decisions.py), [Recompute](src/modules/m5_production/recompute_from_log.py) |
| | Cost | [Observability and cost](https://dominion-academy.github.io/System-One-Models/production/observability-and-cost/) | [Cost](src/ticketdesk/cost.py), [Cost per success](src/modules/m5_production/cost_per_success.py) |
| **6. Practice** | Ticketdesk app | [Ticketdesk app](https://dominion-academy.github.io/System-One-Models/ticketdesk-app/) | [App](src/ticketdesk/app/app.py) |
| | Final project | [Final project](https://dominion-academy.github.io/System-One-Models/final-project/) | [Spam data](src/modules/final_project/data/spam.jsonl), [Agent traces](src/modules/final_project/data/agent_traces.jsonl), [PR labels](src/modules/final_project/data/pr_labels.jsonl) |

## Application

![Application preview](static/app_preview_1.png)

![Application preview](static/app_preview_2.png)

![Application preview](static/app_preview_3.png)

```bash
uv run python -m streamlit run src/ticketdesk/app/app.py
```

## Scripts

### Linters

```bash
uv run ruff format src && uv run ruff check --fix src && uv run mypy src
```

## License

[MIT](LICENSE)
