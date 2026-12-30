---
title: "System One runtimes: laya-serve, Ollama, Kev and Ollaya"
description: "Launch local System One runtimes, switch backends with TYPESAFE_* environment files, run the ticket set and compare answers and latency."
---

A model file with weights does not answer HTTP requests by itself. A runtime (also called an inference engine) loads the weights, starts a local server and runs the model on each request. All runtimes in this course expose the same `POST /v1/systemone` route, so the same `TypeSafeClient` code works with any of them.

The course examples are in `src/modules/m2_local_models/`. The comparison script also works offline: the repository includes two recorded runs.

## One client, several backends

So far the examples passed `base_url`, `api_key` and `model` explicitly. For several backends that would mean copying scripts. `TypeSafeClient` reads three environment variables instead:

| Variable | Meaning |
|---|---|
| `TYPESAFE_BASE_URL` | Server address |
| `TYPESAFE_API_KEY` | Key; required by the SDK even when a local server ignores it |
| `TYPESAFE_DEFAULT_MODEL` | Model name sent in the request |

Explicit constructor arguments override the environment. When you call `TypeSafeClient()` with no arguments, the environment decides everything.

The backend profiles live in `src/modules/m2_local_models/backends/`:

```text
# laya.env
TYPESAFE_BASE_URL=http://localhost:5000
TYPESAFE_API_KEY=local
TYPESAFE_DEFAULT_MODEL=laya
```

```text
# ollama.env
TYPESAFE_BASE_URL=http://localhost:11434
TYPESAFE_API_KEY=ollama
TYPESAFE_DEFAULT_MODEL=tev1:4b
```

`uv run` can load a profile with `--env-file`:

```bash
uv run --env-file src/modules/m2_local_models/backends/laya.env python -m src.modules.m2_local_models.run_tickets laya
```

The script sends five tickets through `triage`, prints one line per ticket and writes `src/modules/m2_local_models/runs/<label>.json`. The first argument is the label and the output file name. A run needs the matching server:

```bash
uv run --env-file src/modules/m2_local_models/backends/ollama.env python -m src.modules.m2_local_models.run_tickets ollama_tev1
```

## laya-serve

`laya-serve` is a small FastAPI application around the same `Router` from the `laya` package that you called in process in [Quickstart](../quickstart/). It adds HTTP handling around it.

| Route | What it does |
|---|---|
| `POST /v1/systemone` | One state and up to 64 questions, Jev-compatible response |
| `POST /v1/systemone/batch` | Up to 64 states in one request |
| `POST /v1/route` | Select a checkpoint without running the model |
| `GET /health` | Server status, loaded checkpoints and devices |

Checkpoints are preloaded at startup while `LAYA_PRELOAD=1`, so startup is slow. Each request runs in a worker thread; by default there is one worker and a queue of 16 requests. Two parallel requests queue up, and the 17th gets HTTP 503. Use the batch endpoint for real parallel work.

Laya adds fields on top of the Jev response: `routing` at the top level, plus `answer_confidence` and `action` in each answer. The header `x_jev_confidence` is calculated with Jev’s formula from the same probabilities; if you move a confidence threshold from Jev to Laya, compare that field rather than Laya’s `confidence`. The SDK does not expose these extra fields; read them from the raw response if you need them.

Configuration is through environment variables:

| Variable | Default | Purpose |
|---|---|---|
| `LAYA_HOST` | `0.0.0.0` | Bind address |
| `LAYA_PORT` | `8000` | Port; the course uses `5000` |
| `LAYA_MODELS` | all checkpoints | Checkpoints to load at startup, for example `english` |
| `LAYA_PRELOAD` | `1` | `0` loads checkpoints on first request |
| `LAYA_DEVICE` | automatic | `cpu`, `cuda` or `mps` |
| `LAYA_API_KEY` | none | If set, require `Authorization: Bearer <key>` |
| `LAYA_MAX_CONCURRENT` | `16` | Concurrent request limit |
| `LAYA_MAX_LOADED` | `2` | How many checkpoints stay in memory |
| `LAYA_EXTRA_MODELS` | none | Extra checkpoints as JSON `{"name": "path"}` |
| `LAYA_JEV_STRICT` | `0` | Return only Jev fields |

## Ollama and Tev1

Ollama is the best-known tool for running models locally. It added support for decision models in late September and ships Tev1 (`tev1:4b`). Install Ollama from [ollama.com/download](https://ollama.com/download) and check that the version is 0.35 or newer:

```bash
ollama --version
```

Pull the model; the first pull downloads weights:

```bash
ollama pull tev1:4b
```

Ollama usually runs as a background server on port 11434. Start it with the CPU flag if it is not running and you have no GPU:

```bash
GGML_VK_VISIBLE_DEVICES=-1 ollama serve
```

```powershell
$env:GGML_VK_VISIBLE_DEVICES = "-1"; ollama serve
```

Then run the ticket set with the Ollama profile:

```bash
uv run --env-file src/modules/m2_local_models/backends/ollama.env python -m src.modules.m2_local_models.run_tickets ollama_tev1
```

## Kev

Kev’s server is built for GPU or Apple Silicon and batches incoming requests. Clone it next to the course repository, not inside it:

```bash
git clone https://github.com/jaredpalmer/kev.git
cd kev
uv sync --extra serve
KEV_DTYPE=bf16 uv run --extra serve python -m kev.serve --run jaredpalmer/kev-0.8b --port 8009
```

The main flags are `--run` (checkpoint ID or folder), `--host`, `--port` and `--device`. Other settings use `KEV_*` variables, including `KEV_API_KEY`, `KEV_DTYPE`, `KEV_BACKEND` and `KEV_TRUNCATE_STATES`. Inside `kev.serve`, one model thread takes up to 64 queued requests (`MAX_BATCH`) and runs them in one call to `probs_batch`; the response to each request is returned separately. That is dynamic batching instead of laya-serve’s one-request worker. Endpoints: `POST /v1/systemone` and `GET /v1/models`.

## Ollaya

Ollaya is a single binary, like Ollama, but it runs System One models and answers on `/v1/systemone`. Install it:

```powershell
irm https://ollaya.dev/install.ps1 | iex
```

```bash
curl -fsSL https://ollaya.dev/install.sh | sh
```

Ollaya’s daemon starts on demand. A separate worker process handles requests and exits after `OLLAYA_KEEP_ALIVE` idle time (default `5m`). Weights are downloaded from Hugging Face; configuration comes from `ollaya.dev`. Useful environment variables: `OLLAYA_MAX_LOADED_MODELS` (`3`), `OLLAYA_KEEP_ALIVE` (`5m`), `OLLAYA_MAX_QUEUE` (`512`), `OLLAYA_LOAD_TIMEOUT` (`5m`) and `OLLAYA_DEVICE` (`auto`). A full queue returns 503 with `Retry-After: 1`.

The course shows the `winnow:e4b` model with `http://localhost:11435`; without an NVIDIA GPU it is slow, and the course recommends Laya on CPU instead. Connect with the same three `TYPESAFE_*` variables. Besides Jev-compatible routes, Ollaya has its own `/api/*` endpoints for pulling and inspecting models.

## vLLM and SGLang

vLLM and SGLang are high-throughput inference servers for production, built for server GPUs and many concurrent requests. Both target ordinary language models; `/v1/systemone` was added in autumn 2026 by reading the logits of an LLM and computing option probabilities in the same way as the general scheme from [Local models](../local-models/). For a few local requests `laya-serve` or Ollama is simpler.

## Compare two runs

[compare_runs.py](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/m2_local_models/compare_runs.py) reads two JSON files from `runs/` and prints a table plus summary numbers. The files `laya.json` and `ollama_tev1.json` are already in the repository, so this command needs no server or key:

```bash
uv run python -m src.modules.m2_local_models.compare_runs laya ollama_tev1
```

The script prints labels in Russian. With labels translated, the verified output is:

```text
#  category laya          category ollama_tev1   urgency (P yes)
1  billing 0.93           billing 1.00           0.53 / 0.85
2  technical 0.85         technical 1.00         0.62 / 1.00
3  account 0.31           account 0.98           0.39 / 0.09
4  other 0.51             other 0.99             0.40 / 0.06
5  account 0.91           account 0.92           0.49 / 1.00

Category matches: 5 of 5
Urgency decisions match: 4 of 5
laya: average 1103 ms per ticket
ollama_tev1: average 8493 ms per ticket
```

Timing varies by machine, and five tickets include the slow first call of each backend. How to read the result:

- **Categories** matched for all five tickets. When backends disagree, look at probabilities: `0.40` against `0.38` is a borderline case, while `0.95` against `0.90` means the models see different things.
- **Urgency** matched four times. The threshold `0.5` turns `0.51` and `0.49` into opposite decisions even when the models mostly agree. [Thresholds](../thresholds/) chooses the threshold from data.
- **Latency** on five tickets is noisy. Run each backend twice and compare the second runs to remove model loading and warm-up.

Run the real comparison with your servers using `run_tickets` from the section above; it writes new files into `runs/` with the labels you pass.

## Where to go next

[Fine-tuning Laya](../finetuning/) shows how to adapt a checkpoint to your own tickets. If you want to evaluate the models first, read [Calibration](../calibration/).
