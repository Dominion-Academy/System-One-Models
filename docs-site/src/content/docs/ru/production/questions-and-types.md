---
title: "Проектирование вопросов и типизированных ответов System One"
description: "Выбираем тип вопроса, разделяем границы вариантов, контролируем содержимое state и возвращаем StrEnum и dataclass вместо строк."
---

В прототипе вопросы приходят из курса. В реальном сервисе вы пишете их сами, и формулировка решает больше, чем выбор модели: модель отвечает ровно на заданный вопрос и выбирает только из переданных вариантов. Здесь четыре решения по проектированию и их применение в `ticketdesk`.

## Тип вопроса из нужного ответа

| Что нужно коду | Тип | Что приходит |
|---|---|---|
| Ветка на один из двух путей | `Noul` | Вероятность «да» |
| Ветка на один из N путей | `Choice` | Вариант и вероятности всех вариантов |
| Порог или сортировка по степени | `Score` | Средний уровень и вероятности делений |

Примеры из триажа тикетов:

- «Отправить срочный тикет дежурному» — два исхода, нужен `Noul`.
- «Передать в маркетинг, поддержку или разработку» — несколько взаимоисключающих исходов, нужен `Choice`.
- «Поднять в очереди тикет раздражённого клиента» — нужна степень, нужен `Score`.

Отсюда две типичные ошибки. Взять `Noul` («Клиент раздражён?») вместо `Score` — потерять градацию. Задать несколько `Noul` («Это про оплату?», «Это про баги?», «Это про доступ?») вместо одного `Choice` — получить тикет, который одновременно «про оплату и баги» или вообще ни про что. `Choice` заставляет выбрать один вариант. Если на тикет нужно несколько ответов, отправляйте несколько вопросов одним запросом.

## Границы вариантов

Варианты `Choice` не должны пересекаться и должны покрывать всё, что может прийти. Вот плохой набор:

```python
BAD_CATEGORY = Choice(
    instructions="Which kind of problem is described in the support ticket",
    criteria={
        "billing": "Problems with payments",
        "technical": "Problems with the product",
        "account": "Problems with the account",
    },
)
```

У него три дефекта:

1. **Пересечение.** «Не могу войти, страница отдаёт 403» — это и `technical` (ошибка), и `account` (вход). Модель выберет что-то одно, вероятности разделятся, а выбор будет зависеть от формулировки.
2. **Нет выхода.** «Добавьте тёмную тему» не подходит ни под один вариант, но модель обязана выбрать и попадёт в `technical` или `account`.
3. **Размытые границы.** «Problems with the product» покрывает почти всё и забирает случаи у других вариантов.

Исправленная версия из `src/ticketdesk/typed.py`:

```python
CATEGORY_CRITERIA = {
    Category.BILLING: "Payments, invoices, refunds, subscription charges",
    Category.TECHNICAL: "Bugs, errors, API or integration problems",
    Category.ACCOUNT: "Login, password, profile and account settings",
    Category.OTHER: "Anything else: feature requests, general questions, feedback",
}
```

Пишите описания словами клиентов, а не абстрактными ярлыками. Если ошибка входа всегда относится к `account`, напишите это в описании. Добавьте `other`, чтобы у необычного тикета был честный адрес. Быстрая проверка на бумаге: возьмите десять реальных тикетов и решите, в какой вариант попадёт каждый. Если вы сами колеблетесь между двумя, модель тоже будет колебаться.

## Что класть в state

`state` — всё, что модель видит о ситуации. Кладите туда то, по чему решение принимает сотрудник поддержки, и не кладите то, что уводит внимание:

```python
def build_state(subject: str, body: str) -> str:
    return f"Subject: {subject}\n\n{body}"
```

Что остаётся за пределами state:

- **Комментарии и мнения.** Пометка «оператор считает, что это не срочно» сдвигает решение к мнению оператора; модель читает его вместо фактов клиента.
- **Факты, которые проверяет код.** Тариф клиента лежит в базе. Если от него зависит маршрут, проверьте его обычным `if`, а не просите модель угадать тариф.
- **Вся история переписки «на всякий случай».** Длинный state рассеивает внимание.
- **Лишние персональные данные.** Адрес и телефон не влияют на категорию. Чем меньше уходит во внешний API, тем ниже риск.

Проверка на практике: уберите фрагмент из state и сравните ответы на выборке. Если ничего не изменилось, фрагмент лишний. Если изменилось, разберитесь, что этот фрагмент делает.

## От строк к enum и dataclass

В первом классификаторе `category.choice` возвращает строку вроде `"billing"`. Это работает, пока никто не напишет `"biling"` без одной `l`: исключения нет, в `if` совпадения нет, и тикеты молча уходят в ветку по умолчанию. В [typed.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/ticketdesk/typed.py) строки заменены перечислениями:

```python
class Category(StrEnum):
    BILLING = "billing"
    TECHNICAL = "technical"
    ACCOUNT = "account"
    OTHER = "other"


class Frustration(IntEnum):
    CALM = 0
    ANNOYED = 1
    ANGRY = 2
```

`StrEnum` хранит точные строки для `Choice`: `Category.BILLING.value == "billing"`. `IntEnum` подходит для `Score`, где уровни — числа `0`, `1`, `2`. Словарь критериев использует enum-ключи и превращается в вопрос так:

```python
CATEGORY = Choice(
    instructions="Which kind of problem is described in the support ticket",
    criteria={category.value: text for category, text in CATEGORY_CRITERIA.items()},
)
```

Список вариантов теперь хранится в одном месте. Если добавится `SALES`, mypy и `match` укажут все места, где нужна обработка. Отображение в реальные очереди — чистая функция:

```python
def route(category: Category) -> str:
    match category:
        case Category.BILLING:
            return "billing-team"
        case Category.TECHNICAL:
            return "engineering"
        case Category.ACCOUNT:
            return "account-support"
        case Category.OTHER:
            return "general-queue"
```

`typed_triage` объединяет три вопроса и возвращает неизменяемый dataclass:

```python
@dataclass(frozen=True)
class TypedTriage:
    category: Category
    category_probability: float
    urgent_probability: float
    frustration: Frustration


def typed_triage(client: TypeSafeClient, subject: str, body: str) -> TypedTriage:
    response = client.system_one(
        state=build_state(subject, body),
        questions={"category": CATEGORY, "urgent": URGENT, "frustration": FRUSTRATION},
    )
    category = response.choices["category"]
    probabilities = response.scores["frustration"].probabilities
    most_likely_level = max(probabilities, key=lambda level: probabilities[level])
    return TypedTriage(
        category=Category(category.choice),
        category_probability=category.probabilities[category.choice],
        urgent_probability=response.nouls["urgent"].noul,
        frustration=Frustration(most_likely_level),
    )
```

Что здесь важно:

- `Category(category.choice)` проверяет строку и превращает её в enum; неизвестный вариант вызовет ошибку, а не утечёт плохой строкой.
- Раздражение берётся из самого вероятного уровня в `probabilities`, а не из дробного `score`: `IntEnum` требует целый уровень.
- `frozen=True` делает результат неизменяемым; никто ниже по пайплайну не перезапишет `category` молча.

## Запуск typed-триажа

Запустите Laya из [быстрого старта](../../quickstart/) и выполните:

```bash
uv run python -m src.modules.m5_production.typed_triage
```

Скрипт отправляет три тикета — двойное списание, падение API и просьбу о тёмной теме — и для каждого печатает объект `TypedTriage`, а второй строкой очередь и название раздражения:

```text
<тема>: <объект TypedTriage>
    route: <billing-team | engineering | account-support | general-queue>, angry: <CALM | ANNOYED | ANGRY>
```

Конкретные вероятности и выбранный уровень зависят от чекпойнта и запуска. Категория, маршрут и раздражение уже типизированы, поэтому остальной сервис не разбирает строки.

## Исходные файлы

- [typed_triage.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/m5_production/typed_triage.py)
- [typed.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/ticketdesk/typed.py)

## Куда идти дальше

Посмотрите, что происходит, когда модель недоступна, в статье [Надёжность](reliability/), а затем добавьте лог решений и расчёт стоимости в [Наблюдаемость и стоимость](observability-and-cost/).
