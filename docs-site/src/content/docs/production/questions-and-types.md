---
title: "Designing questions and typed results for System One"
description: "Pick the right question type, keep option boundaries disjoint, control what enters state, and return StrEnum and dataclass results instead of strings."
---

In a prototype the questions come from the course. In a real service you write them, and the wording decides more than the choice of model: the model answers exactly the question it was given and chooses only among the options it received. This article covers four design decisions and applies them to `ticketdesk`.

## Choose the question type from the answer you need

| What the code needs | Type | What comes back |
|---|---|---|
| A branch into one of two paths | `Noul` | Probability of “yes” |
| A branch into one of N paths | `Choice` | Option and probabilities for all options |
| A threshold or a ranking along a degree | `Score` | Average level and probabilities for each level |

Examples from ticket triage:

- “Send an urgent ticket to on-call”: two outcomes, so `Noul`.
- “Route to marketing, support or engineering”: several mutually exclusive outcomes, so `Choice`.
- “Move an angry customer’s ticket up the queue”: needs a degree, so `Score`.

Two common mistakes follow from the table. Using `Noul` (“Is the customer angry?”) instead of `Score` loses the gradation. Using several `Noul` questions (“Is it about payments?”, “Is it about bugs?”, “Is it about access?”) instead of one `Choice` lets several answers be true at once, or none; the ticket can be “about payments and bugs” simultaneously. `Choice` forces one option. If a ticket needs several answers, send several questions in one request.

## Keep option boundaries disjoint

`Choice` options should not overlap and should cover everything that can arrive. Consider this version:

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

It has three defects:

1. **Overlap.** “I cannot log in, the page returns 403” is both `technical` (an error) and `account` (login). The model picks one, probabilities split, and the choice depends on wording.
2. **No escape hatch.** “Add a dark theme” fits none of the options, but the model must choose one and lands in `technical` or `account`.
3. **Vague boundaries.** “Problems with the product” covers almost everything and steals cases from the other options.

The version from `src/ticketdesk/typed.py` fixes them:

```python
CATEGORY_CRITERIA = {
    Category.BILLING: "Payments, invoices, refunds, subscription charges",
    Category.TECHNICAL: "Bugs, errors, API or integration problems",
    Category.ACCOUNT: "Login, password, profile and account settings",
    Category.OTHER: "Anything else: feature requests, general questions, feedback",
}
```

Write descriptions with the words customers actually use, not abstract labels. If a login error always belongs to `account`, say so in the description. Add `other` so unusual tickets have an honest destination. A quick paper test: take ten real tickets and decide for each which option it belongs to. If you hesitate between two, the model will hesitate too.

## Decide what enters state

`state` is everything the model sees about the situation. Put in what a support agent would use to make the decision, and leave out anything that pulls attention away:

```python
def build_state(subject: str, body: str) -> str:
    return f"Subject: {subject}\n\n{body}"
```

What stays outside state:

- **Comments and opinions.** A note “the operator thinks this is not urgent” shifts the model toward the operator’s opinion; the model then reads that instead of the customer’s facts.
- **Facts that code can check.** The customer’s plan lives in the database. If routing depends on it, check it with an ordinary `if` instead of asking the model to guess the plan.
- **The whole conversation history “just in case”.** A long state dilutes attention.
- **Unnecessary personal data.** Address and phone do not affect category. The less leaves for an external API, the lower the risk.

To test, remove a fragment from state and compare answers on a sample. If nothing changes, the fragment is unnecessary. If answers change, inspect what the fragment is doing.

## Move from strings to enums and dataclasses

In the first classifier, `category.choice` returns a string such as `"billing"`. This works until someone writes `"biling"` without one `l`: no exception, no match in `if`, and tickets silently fall into the default branch. [typed.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/ticketdesk/typed.py) replaces strings with enums:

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

`StrEnum` stores the exact strings sent to `Choice`: `Category.BILLING.value == "billing"`. `IntEnum` fits `Score`, whose levels are numbers `0`, `1`, `2`. The criteria dictionary uses enum keys and is converted when building the question:

```python
CATEGORY = Choice(
    instructions="Which kind of problem is described in the support ticket",
    criteria={category.value: text for category, text in CATEGORY_CRITERIA.items()},
)
```

The option list now lives in one place. If a `SALES` category is added, mypy and the `match` statements point to every place that must handle it. The mapping to real queues is a pure function:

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

`typed_triage` combines three questions and returns a frozen dataclass:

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

Details worth keeping:

- `Category(category.choice)` validates the string and turns it into an enum value; an unknown option raises instead of leaking a bad string.
- Frustration is taken from the most likely level in `probabilities`, not from the fractional `score`. `IntEnum` needs an integer level.
- `frozen=True` makes the result immutable; nobody down the pipeline can silently overwrite `category`.

## Run typed triage

Start Laya as in [Quickstart](../../quickstart/) and run:

```bash
uv run python -m src.modules.m5_production.typed_triage
```

The script sends three tickets — a duplicate charge, an API outage and a dark-theme request — and for each prints the `TypedTriage` object and a second line with the queue and frustration name:

```text
<subject>: <TypedTriage object>
    route: <billing-team | engineering | account-support | general-queue>, angry: <CALM | ANNOYED | ANGRY>
```

The exact probabilities and the chosen level depend on the checkpoint and run. The category, route and frustration name are already typed values, so the rest of the service never parses strings.

## Source files

- [typed_triage.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/m5_production/typed_triage.py)
- [typed.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/ticketdesk/typed.py)

## Where to go next

Learn what happens when the model is unavailable in [Reliability](reliability/), then add decision logs and cost accounting in [Observability and cost](observability-and-cost/).
