---
title: "Noul, Choice and Score: System One question types explained"
description: "How Noul, Choice and Score questions work, what confidence and probabilities mean, and why one request beats three separate calls."
---

A System One request always has the same shape: one `state` and a dictionary of named questions. The question type decides what comes back. All examples on this page use this ticket:

```text
I was charged twice for my annual subscription this month.
I asked for a refund of the duplicate payment two weeks ago and nobody has replied.
```

It works for all three types: the customer asks for money back (`Noul`), the case belongs to one team (`Choice`) and the tone is on a scale (`Score`).

Start the Laya server from [Quickstart](../quickstart/) before running the examples on this page. The code lives in [noul_choice_score.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/m1_system_one/noul_choice_score.py).

## Three types in one table

| Type | Question | Answer fields |
|---|---|---|
| `Noul` | Is this statement true? | `noul`: probability of “yes” from 0 to 1 |
| `Choice` | Which option fits? | `choice`, `confidence`, `probabilities` for every option |
| `Score` | Where does the text sit on a scale? | `score`, `legend`, `probabilities` for every level |

### Noul: yes or no

`Noul` takes an `instructions` statement and estimates how true it is for the state. The optional `criteria` dictionary explains what counts as “true” and “false”:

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

Expected output:

```text
noul: 0.7371
```

The answer is a probability, not a boolean. `0.7371` means “probably yes”; values near 1 mean yes, values near 0 mean no, and 0.5 means the model has no preference.

### Choice: one option out of many

`Choice` takes a dictionary in `criteria`: keys are option names, values are descriptions of what belongs to each option:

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

Expected output:

```text
choice: billing
confidence: 0.7863
probabilities: {'billing': 0.9483, 'technical': 0.0151, 'sales': 0.0366}
```

- `choice` is always one of the keys in `criteria`.
- `probabilities` has one entry per option and sums to 1.
- `confidence` is a separate number from 0 to 1. Here it is `0.7863`, while the probability of `billing` is `0.9483`.

Do not substitute one field for the other. The probability of the chosen option is what you compare with a threshold in the ticket classifier later; `confidence` depends on the model implementation and is not always calibrated.

### Score: a position on a scale

`Score` takes an ordered list in `criteria`. The position in the list is the level number, starting from zero:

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

Expected output:

```text
score: 1.1861
legend: {0: 'Calm, just stating facts', 1: 'Frustrated but civil', 2: 'Very angry, strong language'}
probabilities: {0: 0.1627, 1: 0.4884, 2: 0.3488}
```

`score` is the weighted sum of levels: `0 * 0.1627 + 1 * 0.4884 + 2 * 0.3488 = 1.1861`. The value falls between levels 1 and 2 because the model is split between “frustrated but civil” (49%) and “very angry” (35%). A single average hides that split. When a decision depends on the shape of the distribution, such as “escalate to a senior agent”, read `probabilities`.

## Several questions in one request

You can combine all three questions in one call. They come back under the same keys, grouped by type:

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

Expected output:

```text
refund: 0.7371
department: billing
frustration: 1.1861
```

The numbers match the three separate calls. All answers are also available in `response.answers`.

Run the whole file to see all four blocks:

```bash
uv run python -m src.modules.m1_system_one.noul_choice_score
```

## One request instead of three

Sending three questions separately repeats the ticket text three times and pays the call overhead three times. `parallel_vs_sequential.py` sends the same questions both ways and measures wall-clock time with `perf_counter`:

```python
start = perf_counter()
for name, question in QUESTIONS.items():
    client.system_one(state=TICKET, questions={name: question})
sequential = perf_counter() - start

start = perf_counter()
client.system_one(state=TICKET, questions=QUESTIONS)
single = perf_counter() - start
```

Run it:

```bash
uv run python -m src.modules.m1_system_one.parallel_vs_sequential
```

One run on the course machine:

```text
три запроса подряд: 2.837 с
один запрос с тремя вопросами: 0.549 с
```

The exact numbers depend on the hardware and the model checkpoint, but the gap repeats across runs. A single request with several questions is the normal way to use System One models: the state is sent once and the questions do not affect each other.

Source: [parallel_vs_sequential.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/m1_system_one/parallel_vs_sequential.py).

## Where to go next

Build the first ticket classifier in [Ticket triage](../ticket-triage/). It uses one `Choice` and one `Noul` in a single request.
