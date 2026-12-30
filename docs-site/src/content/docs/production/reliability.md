---
title: "Retries, timeouts and fallback for System One calls"
description: "Handle transient failures with exponential backoff, fall back to an LLM or a human, and see how laya-serve behaves under 30 concurrent requests."
---

Until now the code assumed the model is always reachable. In production it is not: an API returns 503, a connection drops, a local server is overloaded. There are two kinds of failures:

- **Transient**: rate limit (`429`), overload (`503`), connection reset, timeout. Retrying after a pause often succeeds.
- **Permanent**: bad key (`401`), malformed request (`400`, `422`). Retrying the same request will not help.

Retries handle transient failures. When retries run out, a fallback sends the work somewhere else: to an LLM, then to a human. The course implementation is in [resilient.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/ticketdesk/resilient.py).

## Retry policy and timeouts

`TypeSafeClient` retries requests itself according to a `RetryPolicy`. Defaults:

| Parameter | Default | Meaning |
|---|---|---|
| `max_retries` | `2` | Retries after the first attempt |
| `backoff_initial` | `0.5` s | First pause, doubles on every retry |
| `backoff_max` | `5.0` s | Maximum pause |
| `http_statuses` | `408, 429, 500-599` | Statuses that are retried |
| `timeout` | `30.0` s | Total time budget for all attempts of one call |

Pauses grow `0.5`, `1`, `2` seconds. If a thousand clients retry immediately during an outage, they only make it worse; an increasing pause gives the server room to drain its queue. There is also a per-request timeout passed to `TypeSafeClient` as `timeout`; when it expires, the SDK raises a timeout error.

Ticketdesk defines a faster policy for interactive flows:

```python
FAST_RETRY = RetryPolicy(max_retries=2, backoff_initial=0.2, backoff_max=1.0, timeout=5.0)
REQUEST_TIMEOUT = 3.0


def make_resilient_client(**options: Any) -> TypeSafeClient:
    options.setdefault("retry", FAST_RETRY)
    options.setdefault("timeout", REQUEST_TIMEOUT)
    return make_client(**options)
```

A normal local Laya response takes about 0.6-0.8 seconds, so a three-second request timeout and five seconds for the whole retry sequence leave room for two retries without hanging a chat request.

## Fallback chain

When retries are exhausted, `resilient_category` tries the next executor:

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

The result always records who decided (`source`) and why the previous step failed (`error`). Without `source`, after a month you would not know that a key expired and every ticket is being handled by the LLM fallback. `TypeSafeError` is the base class of SDK errors: for a ticket it does not matter whether the call timed out or the server dropped, only that an answer is still needed.

## Simulating failures

Testing fallback on a real outage is slow and unreliable. `TypeSafeClient` accepts a `transport`, and `httpx2.MockTransport` lets the script return a chosen status or raise a timeout per call. The demo in [failures_demo.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/m5_production/failures_demo.py) needs no server, key or network:

```bash
uv run python -m src.modules.m5_production.failures_demo
```

Verified output (labels in Russian; wall-clock times vary between runs):

```text
503 дважды, потом успех      попыток: 3, 0.5 с -> ResilientResult(category=<Category.BILLING: 'billing'>, source='system_one', error=None)
503 всё время                попыток: 3, 0.6 с -> ResilientResult(category=<Category.BILLING: 'billing'>, source='llm_fallback', error='TypeSafeInternalServerError')
401 неверный ключ            попыток: 1, 0.0 с -> ResilientResult(category=<Category.BILLING: 'billing'>, source='llm_fallback', error='TypeSafeAuthenticationError')
таймаут каждого запроса      попыток: 3, 0.5 с -> ResilientResult(category=<Category.BILLING: 'billing'>, source='llm_fallback', error='TypeSafeAPITimeoutError')
сервер не запущен            8.3 с -> ResilientResult(category=<Category.BILLING: 'billing'>, source='llm_fallback', error='TypeSafeAPIConnectionError')
```

The scenarios show the policy at work:

- Two `503` responses followed by success: three attempts, `source='system_one'`. The client recovered.
- Permanent `503`: three attempts, then `source='llm_fallback'`.
- `401` bad key: one attempt, no retry; authentication errors are permanent. It still goes to fallback because the ticket needs an answer.
- Timeout on every attempt: three attempts, then fallback with `TypeSafeAPITimeoutError`.
- Server not running: connection error after retries and fallback; the whole sequence took about eight seconds.

## Overloading a real server

`laya-serve` runs one model worker with a queue of 16 requests: the 17th simultaneous request gets HTTP 503. The demo in [overload_demo.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/m5_production/overload_demo.py) sends 30 requests at once with three retry policies. It needs a running Laya server:

```bash
uv run --env-file src/modules/m2_local_models/backends/laya.env python -m src.modules.m5_production.overload_demo
```

Expected output from the course materials (time depends on the machine):

```text
без повторов           5.5 с  {'ok': 16, 'TypeSafeInternalServerError': 14}
2 повтора, до 1 с      7.4 с  {'ok': 22, 'TypeSafeInternalServerError': 8}
6 повторов, до 8 с    10.1 с  {'ok': 30}
```

Without retries, exactly 16 requests pass (the queue size) and 14 fail. More retries let more requests eventually succeed, at the cost of waiting longer. Which policy is right depends on the flow:

- A customer waiting in chat gets a slow answer worse than an LLM fallback: keep retries short and fall back.
- A nightly batch archive can wait: more retries are fine.
- Best of all, avoid the overload: limit concurrency with a semaphore (see map-reduce in [System design patterns](../../patterns/)) or use the batch endpoint.

## Source files

- [resilient.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/ticketdesk/resilient.py)
- [failures_demo.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/m5_production/failures_demo.py)
- [overload_demo.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/m5_production/overload_demo.py)

## Where to go next

Record every decision and count what a successful ticket really costs in [Observability and cost](observability-and-cost/).
