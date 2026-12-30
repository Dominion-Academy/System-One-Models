---
title: "Быстрый старт: запускаем Laya и первый запрос к System One"
description: "Клонируем репозиторий курса, ставим зависимости через uv, запускаем laya-serve, проверяем /health и отправляем первый запрос через typesafe-sdk."
---

Этот быстрый старт готовит окружение для всех примеров курса. Нужны Git и [uv](https://docs.astral.sh/uv/getting-started/installation/); отдельно ставить Python не нужно. В `pyproject.toml` указан Python 3.14 или новее, и uv сам скачает подходящий интерпретатор, если его нет.

## Клонирование и установка

Откройте терминал в папке, где храните проекты:

```bash
git clone https://github.com/Dominion-Academy/System-One-Models.git
cd System-One-Models
```

Проверьте uv и установите зависимости:

```bash
uv --version
uv sync
```

`uv sync` читает `pyproject.toml` и `uv.lock`, создаёт `.venv` и ставит `typesafe-sdk`, `laya`, `streamlit` и инструменты разработки. Активировать окружение не нужно: команды запускаются через `uv run`.

Все команды курса выполняются из корня репозитория. Если запустить модуль из другой папки, Python ответит `ModuleNotFoundError: No module named 'src'`.

## Запуск локального сервера

Облачному API Jev нужен ключ TypeSafe и оплата вызовов. В курсе используется Laya — открытая модель, которая принимает запросы в том же формате. Laya ставится Python-пакетом и поднимает HTTP-сервер командой `laya-serve`.

Откройте второй терминал и оставьте сервер работать в нём:

```bash
LAYA_PORT=5000 uv run laya-serve
```

В Windows PowerShell переменная задаётся так:

```powershell
$env:LAYA_PORT = "5000"; uv run laya-serve
```

Первый запуск скачивает веса модели, поэтому занимает больше времени, чем последующие. Когда в логе появится строка вида `Uvicorn running on http://0.0.0.0:5000`, сервер готов.

Откройте в браузере `http://localhost:5000/health`. Сервер вернёт JSON с загруженными чекпойнтами, их ревизиями и устройством:

```json
{
  "status": "ok",
  "loaded": ["english", "multilingual", "typed-decisions"],
  "device": "cpu"
}
```

В полном ответе есть ещё ревизии и устройство для каждого чекпойнта. Laya сама выбирает версию: `english` для английского текста и `multilingual` для остальных языков.

Документация сервера открыта на `http://localhost:5000/docs`. В Swagger UI можно проверить `GET /health`, но заполнить `POST /v1/systemone` там не получится: локальный сервер не описывает тело этого запроса в OpenAPI-схеме. JSON придётся отправлять через `curl` или Python SDK. Полезные маршруты:

| Маршрут | Что делает |
|---|---|
| `GET /health` | Проверяет, что сервер жив, и показывает загруженные чекпойнты |
| `POST /v1/systemone` | Один state и до 64 вопросов |
| `POST /v1/systemone/batch` | До 64 состояний за один запрос |
| `POST /v1/route` | Показывает, какой чекпойнт выбрала бы Laya |

## Первый запрос

`src/modules/m1_system_one/first_request.py` отправляет один тикет с тремя вопросами: отдел (`Choice`), раздражение (`Score`) и срочность (`Noul`). Запрос идёт через `TypeSafeClient` из `typesafe-sdk`:

```python
from typesafe_sdk import Choice, Noul, Score, TypeSafeClient

with TypeSafeClient(base_url="http://localhost:5000", api_key="local", model="jev-latest") as client:
    response = client.system_one(
        state=TICKET,
        questions={
            "department": Choice(
                instructions="Which team should handle this",
                criteria={
                    "billing": "Payment or subscription issues",
                    "technical": "Bugs or integration problems",
                    "sales": "Pricing or account questions",
                },
            ),
            "frustration": Score(...),
            "is_urgent": Noul(...),
        },
    )
```

Запустите пример из корня репозитория в первом терминале:

```bash
uv run python -m src.modules.m1_system_one.first_request
```

Ожидаемый результат:

```text
department: technical (confidence 0.6051)
probabilities: {'billing': 0.0679, 'technical': 0.8853, 'sales': 0.0468}
frustration: 1.1316
is_urgent: 0.7917
usage: input_tokens=196 output_tokens=0
```

Последние знаки могут немного отличаться от запуска к запуску и от версии чекпойнта. Обратите внимание на два разных числа для выбранного отдела: `confidence` равен `0.6051`, а `probabilities['technical']` — `0.8853`. Это разные поля. `output_tokens=0` ожидаемо: модель возвращает типизированные ответы, а не сгенерированный текст.

Что важно в коде:

- `base_url` по умолчанию равен `https://api.typesafe.ai`, здесь он указывает на локальный сервер Laya.
- `api_key="local"` нужен, потому что SDK не запускается без ключа. Laya его не проверяет, если сервер не запущен с `LAYA_API_KEY`.
- `Choice`, `Score` и `Noul` дают подсказки типов в редакторе.
- Ответы разложены по типам: `response.choices`, `response.scores`, `response.nouls`; все они также лежат в `response.answers`.

Исходник: [first_request.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/m1_system_one/first_request.py).

## Laya прямо в Python-процессе

Laya — ещё и обычная Python-библиотека. Для одиночного скрипта можно не поднимать HTTP-сервер, а вызвать `Router` напрямую. Пример лежит в `laya_in_process.py`:

```python
from laya import Router

router = Router()
result = router.predict(
    TICKET,
    {
        "department": {
            "type": "choice",
            "instructions": "Which team should handle this",
            "criteria": {...},
        },
        "frustration": {"type": "score", "instructions": "...", "criteria": [...]},
        "is_urgent": {"type": "noul", "instructions": "..."},
    },
)
print(result["answers"]["department"]["choice"])
```

Запуск:

```bash
uv run python -m src.modules.m1_system_one.laya_in_process
```

Ожидаемый результат:

```text
technical
1.1316
0.7917
english
```

Первый запуск дольше остальных, потому что библиотека загружает веса. `Router` сам выбирает чекпойнт по языку, поэтому последняя строка — `english`. Библиотека может напечатать `RuntimeWarning: laya: this checkpoint ships invalid temperatures...`. Предупреждение приходит из Laya, работе примера не мешает и означает, что `confidence` этого чекпойнта нельзя считать откалиброванным. Калибровке посвящён отдельный модуль.

Исходник: [laya_in_process.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/m1_system_one/laya_in_process.py).

## Частые ошибки

- **`ModuleNotFoundError: No module named 'src'`** — команда запущена не из корня репозитория. Перейдите в корень и повторите.
- **Ошибка соединения** — Laya не запущена, работает на другом порту или ещё скачивает веса. Проверьте `http://localhost:5000/health`.
- **Порт 5000 занят** — укажите другой порт в `LAYA_PORT` и передайте тот же адрес клиенту.
- **Первый ответ долгий** — сервер загружает веса при старте, но первый запрос всё равно прогревает модель. Следующие быстрее.

## Куда идти дальше

Разберите [Noul, Choice и Score](../questions/): как устроен каждый тип вопроса и чем отличаются поля ответа. Для практического классификатора переходите к [триажу тикетов](../ticket-triage/).
