---
title: "Калиброванные вероятности: кривые, ECE и Brier score"
description: "Проверяем, совпадает ли уверенность модели с реальностью: кривые надёжности, ECE, Brier, dev и hold-out, доверительный интервал."
---

Вероятность полезна, только если совпадает с частотой событий. Если синоптик говорит «70% дождя» много дней подряд и дождь идёт примерно в 7 случаях из 10, его прогнозы калиброваны. Здесь разбирается, как проверить это для ответов модели и почему одной точности недостаточно.

## Два разных свойства: точность и калибровка

Синоптик в городе, где дождь идёт 30% дней, может каждый день говорить «30% дождя». Прогноз идеально калиброван: среди всех дней с прогнозом 30% дождь был в 30% случаев. И он бесполезен, потому что не говорит, будет ли дождь сегодня.

У классификатора так же. Модель может быть точной в среднем и переуверенной на отдельных тикетах. Калибровка отвечает, можно ли читать число `0.8` как «80% таких случаев верны». Сначала курс проверяет это на игрушечном прогнозе погоды, где числа можно пересчитать руками.

## Корзины надёжности

В `src/modules/m3_calibration/weather.py` десять дней: вероятность дождя по прогнозу синоптика и факт, шёл ли дождь.

| Дни | Прогноз | Дождь был |
|---|---|---|
| 1-4 | `0.1` | в 1 случае из 4 |
| 5-6 | `0.5` | в 1 случае из 2 |
| 7-10 | `0.9` | в 3 случаях из 4 |

`reliability_bins` из `src/ticketdesk/calibration.py` делит диапазон вероятностей на корзины (по умолчанию 5) и для каждой непустой корзины считает:

- `mean_probability` — средний прогноз в корзине;
- `observed` — долю случаев, когда событие произошло;
- `count` — сколько случаев попало в корзину.

```python
def reliability_bins(
    probabilities: list[float], outcomes: list[bool], n_bins: int = 5
) -> list[Bin]:
    bins = []
    for index in range(n_bins):
        low, high = index / n_bins, (index + 1) / n_bins
        inside = [
            (p, y)
            for p, y in zip(probabilities, outcomes, strict=True)
            if low <= p < high or (index == n_bins - 1 and p == 1.0)
        ]
        if not inside:
            continue
        bins.append(
            Bin(
                low=low,
                high=high,
                count=len(inside),
                mean_probability=sum(p for p, _ in inside) / len(inside),
                observed=sum(y for _, y in inside) / len(inside),
            )
        )
    return bins
```

Запустите пример с погодой:

```bash
uv run python -m src.modules.m3_calibration.weather
```

Проверенный вывод:

```text
forecaster
  bin        n   mean p   observed
  0.0-0.2    4   0.10     0.25  #####
  0.4-0.6    2   0.50     0.50  ##########
  0.8-1.0    4   0.90     0.75  ###############
  ECE: 0.120, Brier: 0.218

always 50%
  bin        n   mean p   observed
  0.4-0.6   10   0.50     0.50  ##########
  ECE: 0.000, Brier: 0.250

forecaster: ECE = 0.12, Brier = 0.218
always 50%: ECE = 0.00, Brier = 0.250
```

Средняя корзина честная: средний прогноз `0.50`, дождь в половине дней. Крайние — нет: `0.10` дал дождь в 25% случаев, а `0.90` — в 75%.

## ECE: ожидаемая ошибка калибровки

Чтобы свести таблицу к одному числу, считается взвешенная средняя разница между прогнозом и фактом:

`ECE = sum(count / total * abs(mean_probability - observed))`

Для синоптика: `0.4 * |0.10 - 0.25| + 0.2 * |0.50 - 0.50| + 0.4 * |0.90 - 0.75| = 0.12`. В среднем обещание расходится с реальностью на 12 процентных пунктов. Чем ближе к 0, тем честнее прогноз.

```python
def expected_calibration_error(
    probabilities: list[float], outcomes: list[bool], n_bins: int = 5
) -> float:
    total = len(probabilities)
    return sum(
        b.count / total * abs(b.mean_probability - b.observed)
        for b in reliability_bins(probabilities, outcomes, n_bins)
    )
```

ECE зависит от `n_bins`; сравнивать модели можно только при одинаковом числе корзин. У него есть слепое пятно: «всегда 50%» на выборке 50/50 получает `ECE = 0.00`, хотя ничего не различает. Поэтому нужен второй показатель.

## Brier score

Brier score оценивает каждый случай отдельно и возводит ошибку в квадрат:

`Brier = mean((p - y)^2)`, где `y` равен `1` для события и `0` иначе.

Уверенный верный прогноз `0.9` стоит `0.01`, уверенный неверный `0.9` — `0.81`, а `0.5` всегда стоит `0.25`. У синоптика среднее `0.218`, у «всегда 50%» — `0.250`. ECE отвечает на вопрос «можно ли верить числу», Brier добавляет «различает ли предсказатель случаи вообще». Смотрите на оба.

## Тикеты и выборки

Набор курса — `src/ticketdesk/data/tickets.jsonl`: 120 синтетических тикетов на английском, по 30 на категорию и 32 срочных. Одна строка выглядит так:

```json
{"id": "t001", "split": "dev", "subject": "Charged twice", "body": "I was charged twice for the annual plan today. My card is now over its limit and payroll runs tomorrow. Please refund one charge.", "category": "billing", "urgent": true}
```

Поле `split` делит данные на две части:

- **dev** (62 тикета): здесь смотрят ошибки, меняют формулировки вопросов и подбирают пороги сколько угодно раз;
- **hold-out** (58 тикетов): не трогают до финальной проверки и запускают один раз, чтобы получить честную оценку.

Если подбирать порог на всех 120 тикетах, часть его «лучшего» значения объясняется случайностью выборки. Hold-out показывает такую подгонку. `src/ticketdesk/dataset.py` загружает строки в объекты `LabeledTicket`; `load_tickets("dev")` возвращает одну часть.

На маленьких выборках оценки шумные. `sample_size.py` считает 95% доверительный интервал Уилсона для измеренной точности 0.80:

```bash
uv run python -m src.modules.m3_calibration.sample_size
```

Проверенный вывод:

```text
Измерили точность 0.80. Где на самом деле точность модели (95%)?
     20 примеров: от 0.58 до 0.92
     58 примеров: от 0.67 до 0.88
    100 примеров: от 0.71 до 0.87
    200 примеров: от 0.74 до 0.85
    400 примеров: от 0.76 до 0.84
   1000 примеров: от 0.77 до 0.82
```

На 58 тикетах точность 0.80 означает где-то от 0.67 до 0.88. Две модели с 0.78 и 0.82 на такой выборке неразличимы, а чтобы сузить интервал вдвое, нужно примерно вчетверо больше данных. Перед разметкой задайте бюджет ошибок («не больше 1 пропущенного срочного тикета на 100»): он определяет нужный размер выборки. На 32 срочных примерах бюджет «1 на 100» проверить нельзя.

## Прогон Laya по выборке

`src/modules/m3_calibration/collect.py` прогоняет `typed_triage` по всем 120 тикетам и пишет `runs/<метка>.jsonl`: одна строка на тикет с истинной меткой, предсказанной категорией и вероятностями. Нужен запущенный сервер Laya:

```bash
uv run --env-file src/modules/m2_local_models/backends/laya.env python -m src.modules.m3_calibration.collect laya
```

Прогон уже лежит в репозитории как `runs/laya.jsonl`, поэтому для анализа сервер не нужен:

```bash
uv run python -m src.modules.m3_calibration.reliability laya dev
```

Проверенный вывод:

```text
laya, dev: 62 тикетов
Точность категории: 0.63
База 'всегда billing': 0.26

Категория: вероятность выбранного варианта против доли верных
  bin        n   mean p   observed
  0.2-0.4   10   0.36     0.00
  0.4-0.6   23   0.48     0.52  ##########
  0.6-0.8   14   0.71     0.93  ###################
  0.8-1.0   15   0.87     0.93  ###################
  ECE: 0.140, Brier: 0.150

Срочность: вероятность 'да' против доли срочных
  bin        n   mean p   observed
  0.2-0.4    4   0.39     0.00
  0.4-0.6   54   0.47     0.24  #####
  0.6-0.8    4   0.69     1.00  ####################
  ECE: 0.244, Brier: 0.193
```

Точность категории `0.63` лучше базы «всегда billing» `0.26`. При вероятности выше `0.6` модель права 27 раз из 29, ниже `0.4` — ни разу. У срочности почти все ответы сжаты в `0.4-0.6`, где реально срочны только 24%. Низкие вероятности выглядят полезными для сортировки, но само число пока нельзя читать как настоящую вероятность. В статье [Пороги](../thresholds/) видно, как превратить такие вероятности в решения с учётом цены ошибок.

## Исходные файлы

- [weather.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/m3_calibration/weather.py)
- [sample_size.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/m3_calibration/sample_size.py)
- [collect.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/m3_calibration/collect.py)
- [reliability.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/m3_calibration/reliability.py)
- [calibration.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/ticketdesk/calibration.py)
- [tickets.jsonl](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/ticketdesk/data/tickets.jsonl)

## Куда идти дальше

По измеренным вероятностям выберите [пороги и цену ошибок](../thresholds/), затем проверьте вероятностные слабости модели в статье [Слабости и бенчмарки](../weaknesses-and-benchmarks/).
