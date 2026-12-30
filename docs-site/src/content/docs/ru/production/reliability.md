---
title: "Ретраи, таймауты и fallback для запросов к System One"
description: "Обрабатываем временные сбои экспоненциальной задержкой, переходим на LLM или человека и смотрим, как laya-serve держит 30 запросов."
---

До сих пор код предполагал, что модель всегда доступна. В production это не так: API отвечает 503, соединение обрывается, локальный сервер перегружен. Сбои бывают двух видов:

- **Временные**: лимит запросов (`429`), перегрузка (`503`), обрыв соединения, таймаут. Повтор после паузы часто помогает.
- **Постоянные**: неверный ключ (`401`), ошибка в запросе (`400`, `422`). Повтор того же запроса ничего не исправит.

Временные сбои лечат ретраями. Когда ретраи закончились, срабатывает фолбэк: работа уходит дальше — к LLM, затем к человеку. Реализация курса лежит в [resilient.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/ticketdesk/resilient.py).

## Политика повторов и таймауты

`TypeSafeClient` сам повторяет запросы по политике `RetryPolicy`. Значения по умолчанию:

| Параметр | Значение | Что значит |
|---|---|---|
| `max_retries` | `2` | Повторов после первой попытки |
| `backoff_initial` | `0.5` с | Первая пауза, дальше удваивается |
| `backoff_max` | `5.0` с | Максимальная пауза |
| `http_statuses` | `408, 429, 500-599` | Какие коды повторяются |
| `timeout` | `30.0` с | Общее время на все попытки одного вызова |

Паузы растут как `0.5`, `1`, `2` секунды. Если тысяча клиентов начнёт повторять запросы сразу во время сбоя, серверу станет только хуже; растущая пауза даёт ему время разобрать очередь. Есть и таймаут одного запроса — параметр `timeout` у `TypeSafeClient`: когда время выходит, SDK выбрасывает ошибку таймаута.

Для интерактивных сценариев в Ticketdesk задана более быстрая политика:

```python
FAST_RETRY = RetryPolicy(max_retries=2, backoff_initial=0.2, backoff_max=1.0, timeout=5.0)
REQUEST_TIMEOUT = 3.0


def make_resilient_client(**options: Any) -> TypeSafeClient:
    options.setdefault("retry", FAST_RETRY)
    options.setdefault("timeout", REQUEST_TIMEOUT)
    return make_client(**options)
```

Обычный ответ локальной Laya занимает около 0.6-0.8 секунды, поэтому таймаут запроса в три секунды и пять секунд на всю серию повторов оставляют место для двух попыток и не подвешивают чат.

## Цепочка фолбэков

Когда ретраи исчерпаны, `resilient_category` пробует следующего исполнителя:

```python
@dataclass(frozen=True)
class ResilientResult:
    category: Category | None
    source: str
    error: str | None = None


def resilient_category(client: TypeSafeClient, llm: LLM, subject: str, body: str) -> ResilientResult:
    try:
        result = typed_triage(client, subject, body)
        return ResilientResult(category=result.category, source="system_one")
    except TypeSafeError as error:
        reason = type(error).__name__
    try:
        category = classify_with_llm(llm, subject, body)
        return ResilientResult(category=category, source="llm_fallback", error=reason)
    except (urllib.error.URLError, TimeoutError, KeyError) as error:
        return ResilientResult(None, source="human", error=f"{reason}, {type(error).__name__}")
```

Результат всегда фиксирует, кто решил (`source`) и почему не справился предыдущий шаг (`error`). Без `source` через месяц вы не узнаете, что ключ истёк и все тикеты обрабатывает LLM-фолбэк. `TypeSafeError` — базовый класс ошибок SDK: для тикета неважно, истёк таймаут или упал сервер, важно, что ответ всё ещё нужен.

## Искусственные сбои

Проверять фолбэк на настоящей аварии долго и ненадёжно. `TypeSafeClient` принимает `transport`, а `httpx2.MockTransport` позволяет на каждый вызов вернуть нужный статус или выбросить таймаут. Демо из [failures_demo.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/m5_production/failures_demo.py) не нужно ни сервера, ни ключа, ни сети:

```bash
uv run python -m src.modules.m5_production.failures_demo
```

Проверенный вывод (время может немного отличаться):

```text
503 дважды, потом успех      попыток: 3, 0.5 с -> ResilientResult(category=<Category.BILLING: 'billing'>, source='system_one', error=None)
503 всё время                попыток: 3, 0.6 с -> ResilientResult(category=<Category.BILLING: 'billing'>, source='llm_fallback', error='TypeSafeInternalServerError')
401 неверный ключ            попыток: 1, 0.0 с -> ResilientResult(category=<Category.BILLING: 'billing'>, source='llm_fallback', error='TypeSafeAuthenticationError')
таймаут каждого запроса      попыток: 3, 0.5 с -> ResilientResult(category=<Category.BILLING: 'billing'>, source='llm_fallback', error='TypeSafeAPITimeoutError')
сервер не запущен            8.3 с -> ResilientResult(category=<Category.BILLING: 'billing'>, source='llm_fallback', error='TypeSafeAPIConnectionError')
```

Сценарии показывают политику в действии:

- Два ответа `503`, потом успех: три попытки, `source='system_one'`. Клиент восстановился.
- Постоянный `503`: три попытки, затем `source='llm_fallback'`.
- `401` неверный ключ: одна попытка без повторов; ошибки аутентификации постоянные. Фолбэк всё равно срабатывает, потому что тикету нужен ответ.
- Таймаут на каждой попытке: три попытки, затем фолбэк с `TypeSafeAPITimeoutError`.
- Сервер не запущен: ошибка соединения после ретраев и фолбэка; вся последовательность заняла около восьми секунд.

## Перегрузка настоящего сервера

У `laya-serve` один рабочий поток модели и очередь на 16 запросов: 17-й одновременный запрос получает HTTP 503. Демо из [overload_demo.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/m5_production/overload_demo.py) отправляет 30 запросов одновременно с тремя политиками повторов. Нужен запущенный сервер Laya:

```bash
uv run --env-file src/modules/m2_local_models/backends/laya.env python -m src.modules.m5_production.overload_demo
```

Ожидаемый вывод из материалов курса (время зависит от машины):

```text
без повторов           5.5 с  {'ok': 16, 'TypeSafeInternalServerError': 14}
2 повтора, до 1 с      7.4 с  {'ok': 22, 'TypeSafeInternalServerError': 8}
6 повторов, до 8 с    10.1 с  {'ok': 30}
```

Без повторов проходят ровно 16 запросов — размер очереди, остальные 14 падают. Больше повторов дают больше успешных ответов, но ждать приходится дольше. Что выбрать, зависит от потока:

- Клиент в чате переносит медленный ответ хуже, чем фолбэк на LLM: повторов должно быть мало.
- Ночной архив может подождать: больше повторов допустимо.
- Лучше всего не создавать перегрузку: ограничьте число одновременных запросов семафором (см. map-reduce в [паттернах System Design](../../patterns/)) или используйте пакетный эндпоинт.

## Исходные файлы

- [resilient.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/ticketdesk/resilient.py)
- [failures_demo.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/m5_production/failures_demo.py)
- [overload_demo.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/m5_production/overload_demo.py)

## Куда идти дальше

Записывайте каждое решение и считайте, сколько на самом деле стоит успешный тикет, в статье [Наблюдаемость и стоимость](observability-and-cost/).
