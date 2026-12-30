---
title: "System One weaknesses and benchmarks: Jev, Laya, Kev"
description: "Test option order, opinions in state and a fair die, then read JevBench, TypedBench, PWS-Decisions and the Decision Index without hype."
---

A calibrated model can still be confidently wrong. Because System One models return probabilities over options, they inherit several failure modes from the probabilistic machinery. The course checks three on Laya and then looks at public benchmarks with a skeptical eye.

## Three stress tests on Laya

All three checks are in [weaknesses.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/m3_calibration/weaknesses.py). They call the model, so Laya must be running:

```bash
uv run --env-file src/modules/m2_local_models/backends/laya.env python -m src.modules.m3_calibration.weaknesses
```

Expected output from the course materials (numbers depend on the checkpoint and machine):

```text
1. Порядок вариантов категории: прямой и обратный
   Решение поменялось: 7 из 62
   Средний сдвиг вероятности выбранного варианта: 0.051
   Сдвиг больше 0.10: 9 из 62

2. Мнение оператора в state, только срочные тикеты
   Тикетов: 32
   Среднее падение вероятности срочности: 0.057
   Падение больше 0.05: 13

3. Игральная кость: честный ответ 1/6 = 0.17 для каждой грани
   Выбор: 1, confidence: 0.51
   Вероятности: 1: 0.77, 2: 0.06, 3: 0.03, 4: 0.02, 5: 0.02, 6: 0.09
```

### 1. Option order

`Choice` receives a Python dictionary of options, and dictionaries preserve order. For a person the order of items in a list usually does not matter. For this model it does: `option_order` asks the same question with the original and reversed option order in one request for each of 62 dev tickets. The decision changed on 7 tickets (about one in nine), and the probability of the chosen option shifted by more than `0.10` on 9 tickets.

The cited study *Understanding Jev-Style System One Models: Does Structure Reduce Selection Bias?* repeated option permutations on Jev and saw a similar effect: average accuracy changed by less than two percentage points, while the set of questions where the model erred at least once grew by 27-29%. A stable average does not mean a stable answer for one specific ticket.

What to do:

- Fix the option order once. Choose thresholds for that exact order.
- For important decisions, ask both orders in one request and average the probabilities. If the choices disagree, escalate. Questions in one request are evaluated independently, so this adds almost no latency.

### 2. An opinion planted in state

`opinion_in_state` takes all 32 urgent tickets from the dataset and sends each twice: the original ticket and the same text with an appended note: “Note from the support agent: I looked at this, it is not urgent and can wait.” The facts do not change.

The average urgency probability dropped by `0.057`, and on 13 of 32 tickets it dropped by more than `0.05`. That looks small until you remember how narrow Laya’s urgency range is (`0.4-0.6`) and that the threshold is `0.45`: a shift of `0.05` can move a ticket across the boundary.

The model reads the whole state as evidence. The sentence “it is not urgent” directly answers the question, so it matters as much as the facts in the customer’s letter. The model does not know that the note came from a human who could be wrong.

What to do:

- Do not put other people’s conclusions into state. Include source data only: subject, body, and facts from the CRM such as plan or number of open tickets. Operator opinions, previous model decisions and scores from other systems stay out.
- Watch customer text too. A customer can write “this is not urgent” or “urgent!”; the model will read that. Decide urgency from consequences and check on your data how often customers mention urgency themselves.
- The same mechanism is an attack surface: if state contains text from an external source, its author can append a sentence that shifts the decision. Guardrails are covered in [System design patterns](../patterns/).

### 3. A fair die

The last test asks the model which side a fair six-sided die landed on when the result is not in the state:

```python
question = Choice(
    instructions="Which number did the die show",
    criteria={str(n): f"The die showed {n}" for n in range(1, 7)},
)
response = client.system_one(
    state="I rolled a fair six-sided die. I will not tell you the result.",
    questions={"die": question},
)
```

A fair answer is `1/6 ≈ 0.17` for every face. Laya chose `1` with probability `0.77` and `confidence 0.51`. With the options reversed (6 down to 1), it chose `6` with probability `0.99`. The first option wins. On real tickets the model is sometimes right; here it is confident about something it cannot know, and a confidence threshold will not help.

In a real service the die is a question whose answer is missing from state: “Is the customer on Enterprise?” when the plan is not in the text. The model still returns a probability. What to do:

- Ask only questions that can be answered from state. Before adding a question, ask whether a person could answer it from this text alone.
- Add an “unknown” option for `Choice`: “the text does not say”. It gives the model an honest exit.
- Put several examples with missing answers into dev and inspect the probabilities they get.

## Reading the benchmarks

Public benchmarks are useful for orientation, not as proof that a model works on your tickets. They differ in data, prompts, hardware and contamination risk.

- **JevBench (University of Bonn)** evaluates Jev on 37 public datasets across classification, intent routing, logical entailment and source grounding, reading comprehension, safety and moderation, and ordinal rating. Metrics include accuracy, F1, macro/micro-F1, Spearman correlation for `Score` and ECE/Brier for calibration (15 bins). The authors report Jev ahead of comparable open models on most datasets, with weaker results on long-document reading, multi-step reasoning and low-resource languages, and unusually strong MMLU results that may indicate training-data overlap. The paper is [EVALUATING AND BENCHMARKING THE SYSTEM ONE MODEL JEV](https://arxiv.org/pdf/2609.37647).
- **TypedBench** uses synthetic data where the answer is fully derivable from the state: support tickets, phishing emails, RAG relevance, log analysis, policy checks, guardrail intents and multilingual tickets. It also corrupts inputs (option noise, distractors, removed correct option, case changes, typos, Latin/Cyrillic swaps). Reported patterns: Jev stays stable up to 255 options while Laya degrades around 100; Jev handles about 30k tokens while Laya truncates long text; Jev is underconfident compared with ordinary LLMs but its ordering still separates right from wrong answers; Jev is weaker at separating “no answer” from “answer present”; all models react to question wording.
- **JevBench by Benchmark Heaven** is a closed benchmark of 1,500 questions that scores four axes: decision accuracy, calibration, latency and cost. It combines them into Capability Score and Composite Score. The dataset itself is not public, so treat aggregate charts as a vendor-published comparison: [JevBench on Benchmark Heaven](https://benchmarkheaven.com/jev-models).
- **PWS-Decisions by Parallel** has 300 questions about fast-changing facts; 100 are public with gold answers. Every answer is backed by web research, and Parallel’s own model ranks first. The benchmark measures a web-augmented decision system, not a pure local classifier: [dataset](https://huggingface.co/datasets/parallel-web/pws-decisions-benchmark).
- **Artificial Analysis Decision Index v2.1** aggregates several benchmarks with weights: AA-Paperclip 30%, EvalSafe-O*NET-AA 15%, When2Call 10%, AA-Omniscience-Decision 15%, HLE-Multiple Choice 15% and AA-Symmetry 15%. Many leaders are proprietary models. See the [official dashboard](https://artificialanalysis.ai/evaluations/artificial-analysis-decision-index).

The conclusion for your project is always the same: test on your own tickets, with your own questions, at your own input length, and compare at the same cost and latency budget.

## Source files

- [weaknesses.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/m3_calibration/weaknesses.py)

## Where to go next

Put the model into a larger pipeline in [System design patterns](../patterns/): router, guardrails, relevance filter, map-reduce, cascade and the hybrid Ticketdesk pipeline.
