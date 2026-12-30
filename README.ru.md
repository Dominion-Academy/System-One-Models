# System One Models: Jev, Kev, Laya

[English](README.md) | Русский

<img width="2955" height="820" alt="System One Models: Jev, Kev, Laya — баннер с логотипами Laya, Ollaya, Kev, Streamlit, TypeSafe AI и Python" src="static/SystemOneModels.png" />

Открытый практический курс о System One моделях с запускаемыми примерами на Python.

Полная версия курса: https://dominion-academy.github.io/System-One-Models/ru/  
English version: https://dominion-academy.github.io/System-One-Models/

## Основные темы

- System One Models
- Типы вопросов: Choice, Score, Noul
- Jev, Laya, Kev, Tev1
- Калибровка, пороги
- Паттерны System Design и production-практики

## Быстрый старт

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

Начните с [что такое System One модели](https://dominion-academy.github.io/System-One-Models/ru/what-is-system-one/) или сразу переходите к [быстрому старту](https://dominion-academy.github.io/System-One-Models/ru/quickstart/).

## Карта курса и кода

| Модуль | Тема | Примеры кода |
| --- | --- | --- |
| **1. System One** | Разбор ответов LLM | [Разбор ответов LLM](src/modules/m1_system_one/parse_llm_reply.py) |
|  | Первый запрос | [Choice и Score](src/modules/m1_system_one/first_request.py), [Laya в процессе](src/modules/m1_system_one/laya_in_process.py) |
|  | Типы вопросов | [Noul, Choice, Score](src/modules/m1_system_one/noul_choice_score.py), [Один запрос против трёх](src/modules/m1_system_one/parallel_vs_sequential.py) |
|  | Триаж тикетов | [Пример](src/modules/m1_system_one/ticket_triage.py), [Клиент](src/ticketdesk/client.py), [Вопросы](src/ticketdesk/questions.py), [Функция triage](src/ticketdesk/triage.py) |
| **2. Локальные модели** | Рантаймы | [Прогон](src/modules/m2_local_models/run_tickets.py), [Сравнение](src/modules/m2_local_models/compare_runs.py) |
|  | Дообучение | [Тикеты для обучения](src/modules/m2_local_models/finetune/tickets_train.csv) |
| **3. Калибровка** | Dev, hold-out и калибровка | [Датасет](src/ticketdesk/data/tickets.jsonl), [Загрузчик](src/ticketdesk/dataset.py), [Сбор прогона](src/modules/m3_calibration/collect.py), [Чтение прогонов](src/modules/m3_calibration/runs_io.py), [Калибровка](src/ticketdesk/calibration.py), [Надёжность](src/modules/m3_calibration/reliability.py), [Погода](src/modules/m3_calibration/weather.py), [Размер выборки](src/modules/m3_calibration/sample_size.py) |
|  | Пороги | [Выбор порогов](src/modules/m3_calibration/choose_thresholds.py), [Пороги сервиса](src/ticketdesk/thresholds.py) |
|  | Слабости | [Порядок, мнение, кубик](src/modules/m3_calibration/weaknesses.py) |
|  | Интерфейс LLM | [Интерфейс LLM](src/ticketdesk/llm.py) |
| **4. System Design Patterns** | Роутинг | [Роутинг](src/modules/m4_patterns/routing.py) |
|  | Guardrails | [Guards](src/ticketdesk/guards.py), [Демо](src/modules/m4_patterns/guards_demo.py), [Ложные срабатывания](src/modules/m4_patterns/guard_false_alarms.py) |
|  | RAG | [Справка](src/modules/m4_patterns/help_center.py), [Релевантность](src/modules/m4_patterns/rag_relevance.py) |
|  | Map-reduce | [Map-reduce](src/modules/m4_patterns/map_reduce.py) |
|  | Каскад, пайплайн | [Каскад](src/ticketdesk/cascade.py), [Демо каскада](src/modules/m4_patterns/cascade_demo.py), [Пайплайн](src/ticketdesk/pipeline.py), [Демо пайплайна](src/modules/m4_patterns/pipeline_demo.py) |
| **5. Production** | Типизированный триаж | [Типы](src/ticketdesk/typed.py), [Пример](src/modules/m5_production/typed_triage.py) |
|  | Ретраи, fallback | [Resilient](src/ticketdesk/resilient.py), [Сбои](src/modules/m5_production/failures_demo.py), [Перегрузка](src/modules/m5_production/overload_demo.py) |
|  | Наблюдаемость | [Лог решений](src/ticketdesk/decision_log.py), [Запись лога](src/modules/m5_production/log_decisions.py), [Пересчёт](src/modules/m5_production/recompute_from_log.py) |
|  | Стоимость | [Стоимость](src/ticketdesk/cost.py), [Цена успеха](src/modules/m5_production/cost_per_success.py) |
| **6. Практика** | Приложение Ticketdesk | [Приложение](src/ticketdesk/app/app.py) |
|  | Финальный проект | [Данные спама](src/modules/final_project/data/spam.jsonl), [Трассы агента](src/modules/final_project/data/agent_traces.jsonl), [Метки PR](src/modules/final_project/data/pr_labels.jsonl) |

## Приложение

![Превью приложения](static/app_preview_1.png)

![Превью приложения](static/app_preview_2.png)

![Превью приложения](static/app_preview_3.png)

```bash
uv run python -m streamlit run src/ticketdesk/app/app.py
```

## Скрипты

### Линтеры

```bash
uv run ruff format src && uv run ruff check --fix src && uv run mypy src
```

## Лицензия

[MIT](LICENSE)
