---
title: "Final project: build a System One decision service"
description: "Pick a topic, split dev and hold-out data, build a threshold-based service, run one honest evaluation and write a report and business proposal."
---

The final project is a small service built in your own repository. A System One model makes a decision when it is confident; when it is not, the case goes to a human. You evaluate the service on examples it has never seen and write down what the numbers mean for the business. The course estimates two to three hours for the project.

## Three topics

Each topic has a labelled dataset in `src/modules/final_project/data/`. Every file has 40 rows: 10 in `dev` and 30 in `hold_out`. Each row has `id`, `split`, `label` and topic-specific fields. Use `dev` to write questions, inspect errors and choose a threshold; keep `hold_out` untouched until the final single run.

| Topic | Task | Data | Starting question |
|---|---|---|---|
| Spam filter | Decide whether a message is spam | [spam.jsonl](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/final_project/data/spam.jsonl) | `Noul`: “Is this message spam?” |
| Agent judge | Find what went wrong in an agent trace | [agent_traces.jsonl](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/final_project/data/agent_traces.jsonl) | `Choice`: `ok`, `redundant_call`, `premature_exit`, `wrong_arguments` |
| PR labeler | Assign a label to a pull request | [pr_labels.jsonl](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/final_project/data/pr_labels.jsonl) | `Choice`: `bug`, `feature`, `docs`, `chore` |

Notes on the topics:

- **Spam filter** is the easiest start. Errors are not equal: a missed spam message annoys a person, while losing a real message (an invoice, a verification code) can cost money. Decide which error you tolerate more often and reflect that in the threshold. The dataset includes newsletters people subscribed to, store promotions and polite cold emails.
- **Agent judge** is the hardest. A trace contains the task, tool calls and the final answer. Errors look similar: a repeated call and a call with a wrong argument can be hard to tell apart. In the course run, base Laya got 4 of 10 dev traces right. Low accuracy is not a failed project: a report can honestly show that the confidence threshold filters most errors and sends the rest to a human, or that the model does not fit this task.
- **PR labeler** uses the PR title, description and changed file paths as state. Paths often decide: only `README.md` changed means `docs`. Boundary cases include a bug fix that looks like a feature and release changes touching both version and changelog. If you disagree with a label, fix it in your copy and mention this in the report.

## Project setup

Create a separate repository and environment with uv:

```bash
uv init jev-final
cd jev-final
uv add typesafe-sdk
```

Delete the generated `main.py`; it is not needed. Copy the chosen dataset into `data/`. Create `laya.env` in the project root with the local server settings:

```text
TYPESAFE_BASE_URL=http://localhost:5000
TYPESAFE_API_KEY=local
TYPESAFE_DEFAULT_MODEL=laya
```

Start Laya in a separate terminal:

```bash
LAYA_PORT=5000 uv run laya-serve
```

The planned layout:

```text
jev-final/
  data/            # your topic dataset
  laya.env
  topic.py         # questions, state_of, ask
  decide.py        # threshold, fallback, decision log
  evaluate.py      # dev and hold-out evaluation
  pipeline.md      # Mermaid diagram
  REPORT.md
  PROPOSAL.md
  pyproject.toml
```

Add `laya.env` with real keys (if you use Jev) and `decisions.jsonl` to `.gitignore`. Never commit secrets.

## Questions and decision function

`topic.py` contains the question, a function that builds state from a dataset row, and `ask` that returns the chosen label and its probability. For the spam filter:

```python
from typesafe_sdk import Noul, TypeSafeClient

DATA_FILE = "data/spam.jsonl"

SPAM = Noul(
    instructions="...",
    criteria={"true": "...", "false": "..."},
)


def state_of(row: dict) -> str:
    return row["text"]


def ask(client: TypeSafeClient, state: str) -> tuple[str, float]:
    ...
```

For `Choice` topics, return `choice.choice` and `choice.probabilities[choice.choice]`; for `Noul`, map the probability of “yes” to the positive label (`spam`) and the complement to the negative label. Write the exact return shape and test it on one row.

`decide.py` wraps `ask` with a threshold, a fallback and a decision log:

```python
LOG_PATH = Path("decisions.jsonl")
Ask = Callable[[TypeSafeClient, str], tuple[str, float]]


@dataclass(frozen=True)
class Decision:
    label: str | None
    probability: float
    route: str


def decide(client: TypeSafeClient, ask: Ask, state: str, threshold: float) -> Decision:
    started = time.perf_counter()
    try:
        label, probability = ask(client, state)
    except TypeSafeError:
        decision = Decision(label=None, probability=0.0, route="human")
    else:
        route = "auto" if probability >= threshold else "human"
        decision = Decision(label, probability, route)

    record = {
        "state": state,
        "label": decision.label,
        "probability": decision.probability,
        "route": decision.route,
        "threshold": threshold,
        "seconds": round(time.perf_counter() - started, 3),
    }
    with LOG_PATH.open("a", encoding="utf-8") as log:
        log.write(json.dumps(record, ensure_ascii=False) + "\n")
    return decision
```

Three ideas from the course meet here:

- **Cascade**: if the probability is at least the threshold, `route="auto"` and the service acts (puts a message in spam, adds a label, accepts a trace). Otherwise `route="human"`. To add an LLM as a second step, change this branch.
- **Fallback**: a `TypeSafeError` (timeout, unavailable server, bad request) does not crash the process and does not invent an answer. The case gets `route="human"` with no label. Remember that the SDK retries by default, so an unavailable server may take several seconds to fail; set `retry` or `timeout` on `TypeSafeClient` if that is too long.
- **Logger**: every decision is appended to `decisions.jsonl` with the state, label, probability, route, threshold and duration. From this file you can recompute thresholds later without calling the model again.

## Evaluation and threshold choice

`evaluate.py` loads one split (`dev` or `hold_out`), asks the model once per example, and prints how results change across thresholds:

```python
THRESHOLDS = [0.5, 0.6, 0.7, 0.8, 0.9]


def summarize(results, threshold):
    auto = [(true, label) for true, label, probability in results if probability >= threshold]
    correct = sum(1 for true, label in auto if true == label)
    return len(auto), correct
```

Run it on dev:

```bash
uv run --env-file laya.env python evaluate.py dev
```

The output has four columns:

```text
dev: 10 examples, correct without a threshold: 9
threshold  auto  accuracy_in_auto  auto_share
0.5        10    0.90             1.00
0.6        10    0.90             1.00
0.7        8     0.88             0.80
0.8        7     0.86             0.70
0.9        2     1.00             0.20
```

(Example from the course for the spam filter; your numbers depend on the model, topic and criteria.)

How to choose a threshold:

- Decide the error budget before looking at hold-out. For spam, a missed spam message is cheap and a lost real message is expensive. For the agent judge, a false `ok` is more dangerous than a false failure flag.
- Pick the lowest threshold where auto accuracy meets your goal and the human share is acceptable. In the example above, raising `0.5 → 0.8` removed three cases from auto without improving accuracy: it just sent more work to people. At `0.9` accuracy is `1.00` on only two examples; that number proves nothing.
- Ten examples are noisy: one example shifts accuracy by 10 percentage points. Before fixing a threshold, add your own 10-20 labelled examples to dev, rerun, and inspect errors. Refine `criteria` if errors look alike.
- Fix the threshold and write down why. After that do not change it based on hold-out.

## One honest hold-out run

Run the evaluation on hold-out once, with the threshold fixed:

```bash
uv run --env-file laya.env python evaluate.py hold_out
```

Ignore the other threshold rows. To inspect errors in the automatic part, pass the threshold as a second argument and print misclassified rows:

```python
if len(sys.argv) > 2:
    threshold = float(sys.argv[2])
    for row, (true, label, probability) in zip(rows, results):
        if probability >= threshold and label != true:
            print(f"{row['id']}: true {true}, got {label} ({probability:.2f})")
```

Record six numbers for the report: hold-out size, threshold, how many went to `auto`, how many of those were correct, how many went to a human, and how many errors remained in `auto`. The last two matter most: they show workload on people and unnoticed mistakes.

## Pipeline diagram, report and proposal

Draw your pipeline as Mermaid in `pipeline.md`. It must show the input, the question and its type, the two threshold branches, a separate API-error branch, what the human does, and where the human decision is written. Example for the spam filter:

```mermaid
flowchart TD
    A["Incoming message"] --> B{"Jev: is this spam?"}
    B -->|"spam, P >= threshold"| C["Spam"]
    B -->|"not spam, P >= threshold"| D["Inbox"]
    B -->|"P < threshold"| E["Manual review"]
    B -->|"API error or timeout"| E
    E --> F["Human decides"]
```

`REPORT.md` answers “how much can we trust this service?”:

1. Task and model: topic, question type, which model and where it runs.
2. Data: source, counts for dev and hold-out, who labelled, your additions or label edits.
3. Threshold choice: value and rule.
4. One hold-out table row: examples, threshold, auto, correct in auto, to human, errors in auto.
5. Error analysis: three or four mistakes and why they happened.
6. Limitations: small hold-out, synthetic data, one model, one run.

Write numbers with their sample size (“9 correct out of 10 in auto”, not “90% accuracy”).

`PROPOSAL.md` is a one-page business proposal: the task, the service, the schema from `pipeline.md`, the hold-out result, and a cost calculation for 1000 cases:

```text
cost = model_cost + (1000 * human_share * review_cost)
       + (1000 * auto_share * (1 - auto_accuracy) * error_cost)
```

For example, if 50% go to a human at `$0.30` per review and auto accuracy is 90% with an error cost of `$2`: review costs `500 * 0.30 = 150`, errors cost `500 * 0.10 * 2 = 100`, total `$250` versus `$300` for full manual handling. Raise the error cost to `$5` and errors cost `$250`, total `$400`: the same service is now more expensive than manual work. That is why the proposal names its error and review prices, shows which price flips the conclusion, describes the manual review loop and ends with one recommendation: launch, run a limited pilot, or do not launch, with the condition that would change it.

## Self-check before submitting

- The repository is public, contains no `.env` or keys, and `.gitignore` lists `.env` and `decisions.jsonl`.
- A fresh clone works with `uv sync` and `uv run --env-file laya.env python evaluate.py dev`.
- `topic.py` has a question with described options; `decide` sends low-confidence and failed calls to a human and logs every decision; `pipeline.md` has the diagram.
- The threshold was fixed on dev before hold-out; any edits after hold-out are disclosed in limitations.
- `REPORT.md` gives sample sizes for every number and analyses at least three errors.
- `PROPOSAL.md` fits on one page, names review and error prices, states which price changes the conclusion, and ends with a recommendation and a condition.

## Source files

- [spam.jsonl](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/final_project/data/spam.jsonl)
- [agent_traces.jsonl](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/final_project/data/agent_traces.jsonl)
- [pr_labels.jsonl](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/final_project/data/pr_labels.jsonl)

## Where to go next

You have built and evaluated a decision service. To revisit any part, go back to [Questions and types](../production/questions-and-types/), [Reliability](../production/reliability/), [Observability and cost](../production/observability-and-cost/) or the [Ticketdesk app](../ticketdesk-app/).
