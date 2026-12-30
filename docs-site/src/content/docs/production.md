---
title: "System One in production: design, reliability, cost"
description: "Production checklist for System One services: question design, typed results, retries, fallback, decision logs and cost per successful ticket."
---

A prototype asks a model once and prints the answer. A production service has to keep answering when the model is slow, a key expires or the input is odd, and it has to explain later why a decision was made. This section covers the three production topics in the course:

- [Questions and types](questions-and-types/): choosing the question type, writing non-overlapping options, deciding what goes into `state`, and returning `StrEnum` and `dataclass` values instead of raw strings.
- [Reliability](reliability/): retries with exponential backoff, timeouts, fallback to an LLM or a human, and what happens when a local server is overloaded.
- [Observability and cost](observability-and-cost/): logging every decision with probabilities and threshold version, recomputing calibration from the log, and counting cost per successful ticket instead of cost per token.

The code lives in `src/modules/m5_production/` and `src/ticketdesk/`. Each subpage has its own runnable example and expected output.

## Production checklist

| Concern | Question to answer | Where it is covered |
|---|---|---|
| Question design | Does one question ask one thing, with options that do not overlap? | [Questions and types](questions-and-types/) |
| State | Does `state` contain only facts needed for the decision? | [Questions and types](questions-and-types/) |
| Types | Can a typo turn `billing` into a silent fallback? | [Questions and types](questions-and-types/) |
| Failures | What happens on 503, timeout or 401? | [Reliability](reliability/) |
| Fallback | Who decides if System One and the LLM both fail? | [Reliability](reliability/) |
| Observability | Can you recompute a threshold from last month’s decisions? | [Observability and cost](observability-and-cost/) |
| Money | What does one successfully resolved ticket cost? | [Observability and cost](observability-and-cost/) |

Start with [Questions and types](questions-and-types/).
