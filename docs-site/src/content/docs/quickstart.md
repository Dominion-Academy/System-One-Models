---
title: "Quickstart: run Laya and your first System One request"
description: "Clone the course repository, install dependencies with uv, start laya-serve, check /health and send the first request through typesafe-sdk."
---

This quickstart sets up the environment for every example in the course. You need Git and [uv](https://docs.astral.sh/uv/getting-started/installation/); you do not need to install Python separately. `pyproject.toml` requires Python 3.14 or newer, and uv downloads an interpreter if your machine does not have one.

## Clone and install

Open a terminal in the folder where you keep projects:

```bash
git clone https://github.com/Dominion-Academy/System-One-Models.git
cd System-One-Models
```

Check that uv is available and install the dependencies:

```bash
uv --version
uv sync
```

`uv sync` reads `pyproject.toml` and `uv.lock`, creates `.venv` and installs `typesafe-sdk`, `laya`, `streamlit` and the development tools. You do not need to activate the virtual environment: run commands through `uv run`.

All commands in the course are run from the repository root. If you run a module from another folder, Python will fail with `ModuleNotFoundError: No module named 'src'`.

## Start the local model server

The hosted Jev API needs a TypeSafe key and is paid. The course uses Laya, an open model that accepts requests in the same format. Laya ships as a Python package and can serve HTTP requests through `laya-serve`.

Open a second terminal and leave the server running there:

```bash
LAYA_PORT=5000 uv run laya-serve
```

On Windows PowerShell set the variable first:

```powershell
$env:LAYA_PORT = "5000"; uv run laya-serve
```

The first launch downloads model weights, so it takes longer than later starts. When the log contains a line like `Uvicorn running on http://0.0.0.0:5000`, the server is ready.

Check it in a browser or with curl at `http://localhost:5000/health`. The response is JSON with the loaded checkpoints, their revisions and the device:

```json
{
  "status": "ok",
  "loaded": ["english", "multilingual", "typed-decisions"],
  "device": "cpu"
}
```

The real response also contains revisions and per-checkpoint device details. Laya chooses the checkpoint itself: `english` for English text, `multilingual` for other languages.

The server exposes interactive documentation at `http://localhost:5000/docs`. `GET /health` can be tested from Swagger UI. `POST /v1/systemone` cannot be filled in there: the local server does not describe its request body in the OpenAPI schema, so send JSON through `curl` or the Python SDK. The useful endpoints are:

| Endpoint | Purpose |
|---|---|
| `GET /health` | Check that the server is alive and which checkpoints are loaded |
| `POST /v1/systemone` | One state with up to 64 questions |
| `POST /v1/systemone/batch` | Up to 64 states in one request |
| `POST /v1/route` | Show which checkpoint Laya would choose |

## Send the first request

`src/modules/m1_system_one/first_request.py` sends one ticket with three questions: department (`Choice`), frustration (`Score`) and urgency (`Noul`). It uses `TypeSafeClient` from `typesafe-sdk`:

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

Run it from the repository root in the first terminal:

```bash
uv run python -m src.modules.m1_system_one.first_request
```

Expected output:

```text
department: technical (confidence 0.6051)
probabilities: {'billing': 0.0679, 'technical': 0.8853, 'sales': 0.0468}
frustration: 1.1316
is_urgent: 0.7917
usage: input_tokens=196 output_tokens=0
```

The last digits may differ slightly between runs and checkpoints. Notice the two different numbers for the chosen department: `confidence` is `0.6051`, while `probabilities['technical']` is `0.8853`. They are separate fields. `output_tokens=0` is expected: the model returns typed answers, not generated text.

The SDK details in this example:

- `base_url` defaults to `https://api.typesafe.ai`; here it points to the local Laya server.
- `api_key="local"` is required because the SDK refuses to start without a key. Laya ignores it unless the server was started with `LAYA_API_KEY`.
- `Choice`, `Score` and `Noul` give type hints in the editor.
- Responses are grouped by type: `response.choices`, `response.scores`, `response.nouls`, and all of them are also in `response.answers`.

Source: [first_request.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/m1_system_one/first_request.py).

## Run Laya in process

Laya is also a Python library. For one-off scripts you can skip the HTTP server and call `Router` directly. The example is in `laya_in_process.py`:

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

Run it:

```bash
uv run python -m src.modules.m1_system_one.laya_in_process
```

Expected output:

```text
technical
1.1316
0.7917
english
```

The first launch is slower because the library loads weights. `Router` chooses the checkpoint by language, so the last line reports `english`. The library may print `RuntimeWarning: laya: this checkpoint ships invalid temperatures...`. It comes from Laya, does not stop the example, and means the checkpoint’s `confidence` should not be treated as calibrated; calibration is covered later in the course.

Source: [laya_in_process.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/m1_system_one/laya_in_process.py).

## Common errors

- **`ModuleNotFoundError: No module named 'src'`** — run the command from the repository root, not from `src/` or another folder.
- **Connection errors** — Laya is not running, is on a different port, or the server is still downloading weights. Check `http://localhost:5000/health`.
- **Port 5000 is busy** — choose another port in `LAYA_PORT` and pass the same address to the client.
- **Slow first answer** — the server preloads weights at startup, but the first request still warms the model. Later requests are faster.

## Where to go next

Read [Noul, Choice and Score](../questions/) to see how each question type behaves and how the answers differ. For a practical classifier, continue with [Ticket triage](../ticket-triage/).
