---
title: "Типы вопросов Noul, Choice и Score в System One моделях"
description: "Как устроены Noul, Choice и Score, чем confidence отличается от вероятности и почему три вопроса выгоднее отправить одним запросом."
---

Запрос к System One модели всегда устроен одинаково: один `state` и словарь именованных вопросов. Тип вопроса определяет, что вернётся в ответе. Все примеры на этой странице используют один тикет:

```text
I was charged twice for my annual subscription this month.
I asked for a refund of the duplicate payment two weeks ago and nobody has replied.
```

Перевод:

```text
В этом месяце с меня дважды списали деньги за годовую подписку.
Две недели назад я попросил вернуть деньги за повторную оплату, но мне никто не ответил.
```

Он подходит для всех трёх типов: клиент просит вернуть деньги (`Noul`), обращение относится к одной команде (`Choice`), а тон находится на шкале (`Score`).

Перед запуском примеров поднимите сервер Laya из [быстрого старта](../quickstart/). Код лежит в [noul_choice_score.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/m1_system_one/noul_choice_score.py).

## Три типа в одной таблице

| Тип | Вопрос | Поля ответа |
|---|---|---|
| `Noul` | Верно ли утверждение? | `noul`: вероятность «да» от 0 до 1 |
| `Choice` | Какой вариант подходит? | `choice`, `confidence`, `probabilities` по всем вариантам |
| `Score` | Где текст находится на шкале? | `score`, `legend`, `probabilities` по всем делениям |

### Noul: да или нет

`Noul` получает утверждение в `instructions` и оценивает, насколько оно верно для текста. Необязательный словарь `criteria` объясняет, что считать «да», а что «нет»:

```python
REFUND_REQUESTED = Noul(
    instructions="The customer asks for money back",
    criteria={
        "true": "The customer explicitly asks for a refund or a return of money",
        "false": "The customer does not ask for money back",
    },
)


def ask_noul(client: TypeSafeClient) -> None:
    response = client.system_one(state=TICKET, questions={"refund": REFUND_REQUESTED})
    refund = response.nouls["refund"]
    print(f"noul: {refund.noul}")
```

Ожидаемый ответ:

```text
noul: 0.7371
```

Ответ — вероятность, а не логическое значение. `0.7371` означает «скорее да»: значения около 1 говорят «да», около 0 — «нет», около 0.5 — модель не уверена.

### Choice: один вариант из списка

`Choice` получает словарь `criteria`: ключи — названия вариантов, значения — описания того, что к каждому варианту относится:

```python
DEPARTMENT = Choice(
    instructions="Which team should handle this",
    criteria={
        "billing": "Payment or subscription issues",
        "technical": "Bugs or integration problems",
        "sales": "Pricing or account questions",
    },
)


def ask_choice(client: TypeSafeClient) -> None:
    response = client.system_one(state=TICKET, questions={"department": DEPARTMENT})
    department = response.choices["department"]
    print(f"choice: {department.choice}")
    print(f"confidence: {department.confidence}")
    print(f"probabilities: {department.probabilities}")
```

Ожидаемый ответ:

```text
choice: billing
confidence: 0.7863
probabilities: {'billing': 0.9483, 'technical': 0.0151, 'sales': 0.0366}
```

- `choice` всегда равен одному из ключей `criteria`.
- В `probabilities` по одной вероятности на вариант, их сумма равна 1.
- `confidence` — отдельное число от 0 до 1. Здесь это `0.7863`, а вероятность варианта `billing` — `0.9483`.

Не подменяйте одно поле другим. В классификаторе тикетов с порогом сравнивается вероятность выбранного варианта; `confidence` зависит от реализации модели и не всегда откалиброван.

### Score: позиция на шкале

`Score` получает упорядоченный список `criteria`. Позиция в списке — номер деления, начиная с нуля:

```python
FRUSTRATION = Score(
    instructions="How frustrated the customer appears",
    criteria=[
        "Calm, just stating facts",
        "Frustrated but civil",
        "Very angry, strong language",
    ],
)


def ask_score(client: TypeSafeClient) -> None:
    response = client.system_one(state=TICKET, questions={"frustration": FRUSTRATION})
    frustration = response.scores["frustration"]
    print(f"score: {frustration.score}")
    print(f"legend: {frustration.legend}")
    print(f"probabilities: {frustration.probabilities}")
```

Ожидаемый ответ:

```text
score: 1.1861
legend: {0: 'Calm, just stating facts', 1: 'Frustrated but civil', 2: 'Very angry, strong language'}
probabilities: {0: 0.1627, 1: 0.4884, 2: 0.3488}
```

`score` — взвешенная сумма делений: `0 * 0.1627 + 1 * 0.4884 + 2 * 0.3488 = 1.1861`. Значение попадает между уровнями 1 и 2, потому что модель поделилась между «раздражён, но вежлив» (49%) и «очень зол» (35%). Среднее скрывает это распределение. Если решение зависит от формы распределения, например «передать старшему специалисту», смотрите на `probabilities`.

## Несколько вопросов в одном запросе

Все три вопроса можно передать одним запросом. Ответы придут под теми же ключами и разложатся по типам:

```python
def ask_all(client: TypeSafeClient) -> None:
    response = client.system_one(
        state=TICKET,
        questions={
            "refund": REFUND_REQUESTED,
            "department": DEPARTMENT,
            "frustration": FRUSTRATION,
        },
    )
    print(f"refund: {response.nouls['refund'].noul}")
    print(f"department: {response.choices['department'].choice}")
    print(f"frustration: {response.scores['frustration'].score}")
```

Ожидаемый ответ:

```text
refund: 0.7371
department: billing
frustration: 1.1861
```

Числа совпадают с тремя отдельными запросами. Все ответы также лежат в `response.answers`.

Запустите весь файл, чтобы увидеть четыре блока:

```bash
uv run python -m src.modules.m1_system_one.noul_choice_score
```

## Один запрос вместо трёх

Три отдельных запроса трижды передают текст тикета и трижды платят за накладные расходы вызова. `parallel_vs_sequential.py` отправляет одни и те же вопросы обоими способами и измеряет время через `perf_counter`:

```python
start = perf_counter()
for name, question in QUESTIONS.items():
    client.system_one(state=TICKET, questions={name: question})
sequential = perf_counter() - start

start = perf_counter()
client.system_one(state=TICKET, questions=QUESTIONS)
single = perf_counter() - start
```

Запуск:

```bash
uv run python -m src.modules.m1_system_one.parallel_vs_sequential
```

Один запуск на машине курса:

```text
три запроса подряд: 2.837 с
один запрос с тремя вопросами: 0.549 с
```

Точные цифры зависят от железа и версии модели, но разница в несколько раз повторяется от запуска к запуску. Один запрос с несколькими вопросами — обычный способ работы с System One моделью: `state` передаётся один раз, а вопросы не влияют друг на друга.

Исходник: [parallel_vs_sequential.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/m1_system_one/parallel_vs_sequential.py).

## Куда идти дальше

Соберите первый классификатор в статье [Триаж тикетов](../ticket-triage/). В нём один `Choice` и один `Noul` уходят одним запросом.
