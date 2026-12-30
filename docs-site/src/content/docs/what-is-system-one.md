---
title: "What are System One models? Jev and typed decisions"
description: "Why LLM classification is an expensive if, how System One models return typed probabilities, and what Jev can and cannot do."
---

A System One model answers fixed questions about a text: which category fits, how urgent the message is, whether a statement is true. It does not write an answer. Instead of a paragraph, it returns a chosen option, a score or a probability, with a distribution over the options you supplied.

Jev from TypeSafe is the hosted model that introduced this class in the course. Laya, Kev, Tev1, SemIf and OpenJev are open alternatives that speak the same System One API. This article explains the idea; [Quickstart](../quickstart/) gets a local model running.

## Two modes of thinking

Daniel Kahneman described two modes of thinking in *Thinking, Fast and Slow* (2011):

- **System 1** works quickly and automatically. You finish “bread and ...” without effort, read a billboard in one glance and drive on an empty road.
- **System 2** works slowly and demands attention. You multiply 19 by 84, park between two close cars or check a long proof.

System 1 is not the stupid one. It is fast because the answer does not require deliberation. You do not weigh arguments to decide that a red traffic light means stop.

A large language model (LLM) generates text token by token, and every next token depends on the previous ones. That resembles System 2: the model “thinks aloud”, and a longer answer costs more time and money. Some LLMs also have a separate reasoning mode that produces hidden deliberation before the final reply.

Writing a letter or refactoring code needs that deliberation. “Is this message billing or technical?”, “Is it spam?”, “How urgent is this ticket?” usually do not. A support agent answers such questions in a second after reading the text. These are System 1 tasks.

## An LLM classifier is an expensive `if`

Consider a support inbox. A ticket says: “I was charged twice for my subscription, please refund.” The service must put it into `billing`, `technical`, `sales` or `spam` so that a team or an automated workflow picks it up.

With an LLM, the usual pipeline is: send the ticket with an instruction to answer with one word from the list, then validate and parse the reply. The categories are known in advance. In effect, this is an ordinary `if`, except that a neural network evaluates the condition instead of a regular expression.

The parser has to reject most natural ways an LLM can phrase the same decision. The course example keeps only the exact string `billing`:

```python
CATEGORIES = {"billing", "technical", "sales", "spam"}


def parse_category(reply: str) -> str:
    category = reply.strip()
    if category not in CATEGORIES:
        raise ValueError(f"Не удалось разобрать ответ: {reply!r}")
    return category
```

Run the parser on five replies; no API call or key is needed:

```bash
uv run python -m src.modules.m1_system_one.parse_llm_reply
```

The output is in Russian because the script prints error messages in Russian:

```text
OK     'billing'
ОШИБКА Не удалось разобрать ответ: 'Billing'
ОШИБКА Не удалось разобрать ответ: 'Категория: billing'
ОШИБКА Не удалось разобрать ответ: 'Скорее всего, это billing, так как клиент пишет про двойное списание.'
ОШИБКА Не удалось разобрать ответ: '{"category": "billing"}'
```

All five replies mean `billing`. A capital letter, a prefix, an explanation or a JSON object breaks the strict parser.

Making the parser smarter (lowercase, find the first word, ask the prompt to answer with one word, retry until valid) moves the problem rather than removing it. Lowercasing and taking the first word picks `technical` from “Yes, sorry for the technical errors. Of course, I chose the billing category!”. Retries add more generation calls and cost. JSON mode and structured outputs improve the format, but the model still produces tokens one by one, so latency and price remain.

Confidence is another gap. The strict answer `billing` does not show how certain the model is: it only shows that the sampling procedure produced this word first. Asking the model to state a probability or a confidence level does not give a calibrated number either.

The code is in [parse_llm_reply.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/m1_system_one/parse_llm_reply.py).

## What Jev takes and returns

A System One request has two inputs:

- `state`: everything the model needs to know about the situation. It can be a string, a JSON object or an array of texts. For a support ticket, it is the ticket text.
- `questions`: named questions with a type, instructions and, where needed, criteria. Each question has a key you choose; the answer comes back under the same key.

There are three question types:

| Type | What you ask | What comes back |
|---|---|---|
| `choice` | Which option from a fixed list fits? | The chosen option, `confidence` and probabilities for every option |
| `score` | Where does the text sit on an ordered scale? | A weighted score, the scale legend and probabilities for each level |
| `noul` | Is this statement true? | One number from 0 to 1: the probability of “yes” |

```mermaid
flowchart LR
    S["state<br/>ticket text"] --> J["Jev"]
    Q["questions<br/>choice, score, noul"] --> J
    J --> C["choice<br/>option, confidence,<br/>probabilities"]
    J --> Sc["score<br/>value, legend,<br/>probabilities"]
    J --> N["noul<br/>P(yes)"]
```

One request can carry several questions about the same state. A choice answer contains the selected option, the probability of every option and a separate `confidence` field. A score answer adds a `legend` mapping each number to its description; the score is the weighted average of levels. A `noul` answer is a single probability, not a boolean.

## What Jev does not do

- **It does not write text.** It does not draft replies, generate code or explain its reasoning. If a customer needs an email back, an LLM or a person writes it.
- **It is text-first and strongest in English.** Images, audio and video are not reliably supported yet. Laya has separate English and multilingual checkpoints, and quality is lower outside English.
- **Long contexts are less reliable.** The default limit is 64k tokens per request and 32k per question; an extended mode reaches 262k tokens but is slower and less accurate. Test accuracy on the input lengths you actually use. The course tickets are short.
- **A valid answer is not necessarily a correct answer.** `choice` will return one of your options and `score` will stay inside the scale, but the model can confidently pick the wrong category. Calibration is a separate job.

These limits define the niche. A System One model is useful when the answer space is fixed, the decision has to be fast and cheap, and a probability can route uncertain cases to a stronger model or a human. The next articles show how to run a local model and how the three question types behave in practice.

## Source files

- [parse_llm_reply.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/m1_system_one/parse_llm_reply.py)
- [README.md](https://github.com/Dominion-Academy/System-One-Models/blob/master/README.md)

## Where to go next

Set up the environment in [Quickstart](../quickstart/) and send your first request to Laya. Then read [Noul, Choice and Score](../questions/) for the three question types in detail.
