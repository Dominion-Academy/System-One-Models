---
title: "Дообучение Laya на тикетах: CSV, JSONL и laya-train"
description: "Готовим размеченные тикеты, проверяем их через laya-train --dry-run, разбираем эпохи, функцию потерь и переобучение, подключаем чекпойнт."
---

Базовый чекпойнт Laya умеет читать английский текст и выбирать среди вариантов, но он не видел ваш продукт, ваши категории и ваше понимание того, что такое тикет про оплату. Дообучение продолжает обучение на небольшой размеченной выборке ваших примеров, чтобы модель подстроилась под предметную область.

Полное обучение в курсе не запускается: нужны GPU или Apple Silicon и часы времени. Локально можно проверить подготовку данных через `--dry-run`, разобраться в терминах и посмотреть, как дообученный чекпойнт подключается к `laya-serve`.

## До обучения

Дообучение стоит времени и данных, поэтому сначала проверьте варианты дешевле:

1. Перепишите инструкцию вопроса и описания вариантов. Много ошибок возникает из-за пересечения категорий.
2. Попробуйте другую открытую модель, например Kev вместо Laya.
3. Прогоните выборку через облачный Jev. Если Jev ошибается там же, проблема, скорее всего, в разметке или вопросе, а не в модели.

В репозитории Laya приведён контрольный результат на датасете `typed-decisions` (2000 решений): базовая английская версия получает точность `0.362`, а дообученная `laya-typed-decisions` — `0.766`.

## Термины

- **Размеченные данные** — пары «текст и правильный ответ»: тикет и его категория. Метки ставит человек; качество модели не поднимется выше качества разметки.
- **Эпоха** — один полный проход по всем обучающим примерам. Обычно модели учат несколько эпох.
- **Функция потерь** показывает, насколько ответ модели далёк от правильного. Обучение подбирает веса, чтобы уменьшить её значение. У `laya-train` есть `--loss rlcd` (по умолчанию) и `--loss soft-ce`.
- **Энкодер и голова.** Энкодер читает текст и превращает его в векторы; голова превращает представления вариантов в вероятности. Флаг `--freeze-encoder` обучает только голову: это быстрее и безопаснее на малых данных.
- **Температура** подбирается после обучения для каждого типа вопроса на отложенной части данных (по умолчанию 10%).
- **Переобучение** — модель запомнила обучающие примеры и плохо отвечает на новых. Признак: почти идеальная точность на обучении и заметно ниже на проверке. Поэтому часть данных всегда откладывают.

## Форматы данных

CSV достаточно, когда вопрос один — например, выбор категории. В файле `src/modules/m2_local_models/finetune/tickets_train.csv` лежат 24 тикета, по шесть на категорию:

```csv
text,category
"My card was charged $49 twice for the same invoice.",billing
"The webhook endpoint returns a 502 error for every event since this morning.",technical
"I cannot log in, the password reset email never arrives.",account
"Do you plan to add a dark theme to the dashboard?",other
```

Важны две детали:

- Эти 24 тикета написаны заново и не совпадают с пятью тестовыми тикетами первого модуля. Проверка на обучающих текстах даёт красивые, но бесполезные цифры.
- 24 примера — демонстрация, а не данные для настоящей модели. В оригинальном дообучении Laya использовали 6000 решений.

В JSONL каждая строка — один пример. Формат поддерживает несколько вопросов и ожидаемых ответов на тикет:

```json
{
  "state": "Our API integration started returning 500 errors 20 minutes ago.",
  "questions": {
    "category": {
      "type": "choice",
      "instructions": "Which kind of problem is described",
      "criteria": {
        "billing": "Payments",
        "technical": "Bugs and integrations",
        "account": "Login and settings",
        "other": "Anything else"
      }
    },
    "urgent": {
      "type": "noul",
      "instructions": "The customer cannot work right now"
    }
  },
  "expected": {"category": "technical", "urgent": true}
}
```

В `expected` лежит правильный ответ на каждый вопрос: ключ варианта для `choice`, `true` или `false` для `noul`, номер уровня для `score`. Вместо `expected` можно передать вероятности в `gold` (например, от Jev) и учить модель повторять это распределение — это дистилляция.

Идентификатор вопроса должен совпадать с ключом при вызове модели. Сервис тикетов спрашивает `category` и `urgent`, значит при обучении нужны те же имена. Для CSV имя задаётся флагом `--question-id=category`.

## Проверка данных без обучения

Флаг `--dry-run` читает данные, собирает обучающие примеры и печатает статистику, не загружая веса и не запуская обучение. При первом запуске он может скачать конфигурацию и токенизатор с Hugging Face:

```bash
uv run laya-train --data src/modules/m2_local_models/finetune/tickets_train.csv --text-column text --label-column category --question-id category --instructions "Which kind of problem is described in the support ticket" --base english --dry-run
```

Проверенный вывод (без полос прогресса и предупреждений загрузки):

```text
dry-run: 24 rows read, 24 valid items, skipped: {}
dry-run: optimizer budget: 22 train item(s), effective batch up to 64 (micro_batch 8 x grad_accum 8), 4 optimizer updates over 4 epoch(s)
```

Что означают флаги:

- `--data` — файл `.csv` или `.jsonl`;
- `--text-column`, `--label-column` — названия колонок CSV;
- `--question-id` — ключ вопроса, который модель увидит при вызове;
- `--instructions` — инструкция, используемая при обучении;
- `--base english` — стартовый чекпойнт;
- `--dry-run` — проверить данные без обучения.

Два примера из 24 отложены для подбора температуры, поэтому на обучение осталось 22 объекта. Для dry-run нужен доступ к сети при первом запуске; дальше используются файлы из кэша.

## Реальное обучение и запуск модели

Для обучения нужна та же команда без `--dry-run` и с папкой результата:

```bash
uv run laya-train --data src/modules/m2_local_models/finetune/tickets_train.csv --text-column text --label-column category --question-id category --instructions "Which kind of problem is described in the support ticket" --base english --out ./tickets-checkpoint
```

Нужны GPU или Apple Silicon, поэтому в курсе обучение не запускается. В папке результата появятся веса (`model.safetensors`), каталоги `encoder/` и `tokenizer/`, файлы `rl_agent_config.json` и `questions.json`. В репозитории Laya есть ноутбуки для Kaggle с 2xT4 и для Apple Silicon MPS; подробности в [документации по дообучению Laya](https://nandhakishorm.github.io/laya/finetune/).

Чтобы поднять дообученный чекпойнт, передайте его через `LAYA_EXTRA_MODELS`:

```bash
LAYA_EXTRA_MODELS='{"tickets": "./tickets-checkpoint"}' LAYA_PORT=5000 uv run laya-serve
```

Теперь в запросах можно указывать `model: "tickets"`. Пороги, подобранные для базовой Laya, не переносятся на дообученную модель: её вероятности нужно калибровать заново на ваших данных.

## Исходные файлы

- [tickets_train.csv](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/m2_local_models/finetune/tickets_train.csv)

## Куда идти дальше

[Калибровка](../calibration/) покажет, можно ли доверять вероятностям модели, а [Рантаймы](../runtimes/) помогут сравнить бэкенды до обучения.
