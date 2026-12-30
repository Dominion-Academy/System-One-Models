---
title: "Ticket triage with Jev: category, urgency and thresholds"
description: "Build the first support-ticket classifier: define categories and urgency, call Jev once, turn probabilities into decisions and read the output."
---

The running project of the course is a support-ticket triage service. Triage is a short first assessment: where should the ticket go and does it need an answer right now? In this version the service asks two questions about every ticket:

1. `category` (`Choice`): `billing`, `technical`, `account` or `other`.
2. `urgent` (`Noul`): is the customer blocked or losing money right now?

Both questions go to the model in one request. The result is returned as a typed `Triage` object, not as a string. The service code lives in `src/ticketdesk/`; the runnable script is [ticket_triage.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/m1_system_one/ticket_triage.py).

## Questions: category and urgency

The questions are defined once in [questions.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/ticketdesk/questions.py):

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

Three choices shape the classifier:

- The categories do not overlap by intent. A login problem is `account`, not `technical`, even if the user sees an error code. The boundary is written into the option descriptions.
- `other` exists. Without it the model must squeeze a dark-theme request or a feedback email into the nearest category.
- Urgency is defined by consequences, not by tone. A polite customer facing a demo in an hour is urgent; an angry customer asking for a feature is not. Tone is measured separately with `Score`.

The texts are in English because Jev works best in English and Laya has a dedicated English checkpoint. Quality on other languages is noticeably lower.

## The triage function

[triage.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/ticketdesk/triage.py) turns the raw response into a dataclass:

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

What happens inside:

- `state` is the full ticket text, and both questions are sent in one call.
- `Triage` is a dataclass, so the rest of the service depends on our own type rather than on SDK classes.
- For the category, the function stores the probability of the chosen option, not `confidence`. The probability is easier to compare with a threshold and will be used for calibration later.
- `Noul` returns a probability, not “yes” or “no”. A threshold turns it into a boolean. At this stage the threshold is the constant `0.5`; the calibration module replaces it with a value chosen from error costs.

## Run the classifier

Start Laya as described in [Quickstart](../quickstart/) and run:

```bash
uv run python -m src.modules.m1_system_one.ticket_triage
```

The script sends five tickets: a duplicate charge, a failing API, an email change, a dark-theme request and a login problem before an investor demo. Expected output:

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

The categories are correct for all five tickets. The numbers show where the simple threshold rule starts to strain:

- Ticket 5 mentions an investor demo in an hour and gets urgency `0.49`. With threshold `0.5` it becomes `False` — a missed urgent ticket caused by one hundredth.
- Ticket 1 is marked urgent with `0.53`, so it is almost at the boundary as well.
- Ticket 3 is correctly placed in `account`, but the chosen category has probability `0.31`. The answer is right; the model is not sure.

The threshold is a guess until it is measured against real errors and their price. [Calibration](../calibration/) explains how to check whether probabilities mean anything, and [Thresholds](../thresholds/) shows how to choose them from the cost of false alarms and missed tickets.

## Source files

- [ticket_triage.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/m1_system_one/ticket_triage.py)
- [questions.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/ticketdesk/questions.py)
- [triage.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/ticketdesk/triage.py)

## Where to go next

The next module looks inside local models: [Local models: Laya, Kev, Tev1 and OpenJev](../local-models/). If you want the evaluation path first, read [Calibration](../calibration/).
