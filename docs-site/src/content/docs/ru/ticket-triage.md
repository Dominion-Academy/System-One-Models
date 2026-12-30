---
title: "Триаж тикетов с Jev: категория, срочность и пороги"
description: "Собираем первый классификатор обращений: категории и срочность, один вызов Jev, порог для вероятности и разбор полученного результата."
---

Сквозной проект курса — сервис триажа тикетов поддержки. Триаж здесь означает быструю первичную оценку: куда направить обращение и нужно ли отвечать прямо сейчас. В этой версии сервис задаёт тикету два вопроса:

1. `category` (`Choice`): `billing`, `technical`, `account` или `other`.
2. `urgent` (`Noul`): клиент не может работать или теряет деньги прямо сейчас?

Оба вопроса уходят модели одним запросом. Результат возвращается типизированным объектом `Triage`, а не строкой. Код сервиса живёт в `src/ticketdesk/`, запускаемый скрипт — [ticket_triage.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/m1_system_one/ticket_triage.py).

## Вопросы: категория и срочность

Вопросы описаны один раз в [questions.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/ticketdesk/questions.py):

```python
CATEGORY = Choice(
    instructions="Which kind of problem is described in the support ticket",
    criteria={
        "billing": "Payments, invoices, refunds, subscription charges",
        "technical": "Bugs, errors, API or integration problems",
        "account": "Login, password, profile and account settings",
        "other": "Anything else: feature requests, general questions, feedback",
    },
)

URGENT = Noul(
    instructions="The customer cannot work or loses money right now and needs a quick answer",
    criteria={
        "true": "A blocking problem or a hard deadline, the customer needs help immediately",
        "false": "No blocker and no deadline, the request can wait",
    },
)
```

На классификатор влияют три решения:

- Категории не пересекаются по смыслу. Вход в аккаунт — это `account`, а не `technical`, даже если пользователь видит код ошибки. Граница записана в описаниях вариантов.
- Есть вариант `other`. Без него модель вынуждена запихнуть просьбу про тёмную тему или отзыв в ближайшую категорию.
- Срочность определяется последствиями, а не тоном. Вежливый клиент с демо через час — срочный; злой клиент с просьбой о функции — нет. Тон измеряется отдельно через `Score`.

Тексты вопросов на английском: Jev лучше всего работает с английским, а у Laya есть отдельный английский чекпойнт. На других языках качество заметно ниже.

## Функция triage

[triage.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/ticketdesk/triage.py) превращает ответ модели в dataclass:

```python
URGENT_THRESHOLD = 0.5


@dataclass
class Triage:
    category: str
    category_probability: float
    urgent_probability: float

    @property
    def urgent(self) -> bool:
        return self.urgent_probability >= URGENT_THRESHOLD


def triage(client: TypeSafeClient, ticket: str) -> Triage:
    response = client.system_one(
        state=ticket,
        questions={"category": CATEGORY, "urgent": URGENT},
    )
    category = response.choices["category"]
    return Triage(
        category=category.choice,
        category_probability=category.probabilities[category.choice],
        urgent_probability=response.nouls["urgent"].noul,
    )
```

Что здесь происходит:

- В `state` лежит весь текст тикета, оба вопроса уходят одним вызовом.
- `Triage` — dataclass, поэтому остальной сервис зависит от нашего типа, а не от классов SDK.
- Для категории сохраняется вероятность выбранного варианта, а не поле `confidence`. С вероятностью проще сравнивать порог, и она понадобится для калибровки.
- `Noul` возвращает вероятность, а не «да» или «нет». В логическое значение её превращает порог. Пока это константа `0.5`; в модуле про калибровку её заменит значение, выбранное по цене ошибок.

## Запуск

Запустите Laya, как описано в [быстром старте](../quickstart/), и выполните:

```bash
uv run python -m src.modules.m1_system_one.ticket_triage
```

Скрипт отправляет пять тикетов: двойное списание, падение API, смену почты, просьбу о тёмной теме и проблему со входом перед демо для инвесторов. Ожидаемый результат:

```text
#1 I was charged twice for my annual subscription this month. I...
    category: billing (0.93), urgent: True (0.53)
#2 Our API integration started returning 500 errors on every re...
    category: technical (0.85), urgent: True (0.62)
#3 How do I change the email address on my account? No rush, ju...
    category: account (0.31), urgent: False (0.39)
#4 Hi! Do you have a dark theme for the dashboard? It would be ...
    category: other (0.51), urgent: False (0.40)
#5 I can't log in: the password reset email never arrives, and ...
    category: account (0.91), urgent: False (0.49)
```

Категории выбраны верно во всех пяти случаях. Цифры показывают, где простое правило с порогом начинает пробуксовывать:

- В тикете 5 клиент сообщает о демо для инвесторов через час и получает срочность `0.49`. С порогом `0.5` это `False`: срочное обращение пропущено из-за одной сотой.
- Тикет 1 стал срочным с вероятностью `0.53`, то есть тоже почти на границе.
- Тикет 3 верно попал в `account`, но вероятность выбранной категории — `0.31`. Ответ правильный, уверенности мало.

Порог остаётся догадкой, пока не измерен на реальных ошибках и их цене. Статья [Калибровка](../calibration/) объясняет, как проверить, что означают вероятности, а [Пороги](../thresholds/) — как выбрать их по стоимости ложных тревог и пропусков.

## Исходные файлы

- [ticket_triage.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/m1_system_one/ticket_triage.py)
- [questions.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/ticketdesk/questions.py)
- [triage.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/ticketdesk/triage.py)

## Куда идти дальше

Следующий модуль смотрит внутрь локальных моделей: [Локальные модели: Laya, Kev, Tev1 и OpenJev](../local-models/). Если хочется сначала разобраться с оценкой качества, читайте [Калибровку](../calibration/).
