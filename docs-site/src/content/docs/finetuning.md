---
title: "Fine-tune Laya on tickets: CSV, JSONL and laya-train"
description: "Prepare labelled tickets, check them with laya-train --dry-run, understand epochs, loss and overfitting, and connect a tuned checkpoint to Laya."
---

A base Laya checkpoint has read English text and learned to choose among options, but it has not seen your product, your categories or your idea of a billing ticket. Fine-tuning continues training on a small labelled sample of your examples so the model adapts to your domain.

The course does not run a full training job: it needs a GPU or Apple Silicon and hours of compute. You can check the data pipeline locally with `--dry-run`, inspect the terms behind the command and see how a tuned checkpoint connects to `laya-serve`.

## Before training

Fine-tuning costs time and data, so first try the cheaper options:

1. Rewrite the question instructions and option descriptions. Many errors come from overlapping categories.
2. Try another open model, for example Kev instead of Laya.
3. Run a sample through hosted Jev. If Jev makes the same mistakes, the problem is likely in the labels or the question, not in the model.

The Laya repository reports a reference result on the `typed-decisions` dataset (2000 decisions): the base English checkpoint gets accuracy `0.362`, while the fine-tuned `laya-typed-decisions` checkpoint gets `0.766`.

## Terms you will meet

- **Labelled data** are pairs of text and the correct answer: a ticket and its category. A person creates the labels; model quality cannot exceed label quality.
- **Epoch** is one full pass through all training examples. Models are usually trained for several epochs.
- **Loss function** measures how far the model’s answer is from the correct one. Training adjusts weights to reduce it. `laya-train` has `--loss rlcd` (default) and `--loss soft-ce`.
- **Encoder and head.** The encoder reads the text and turns it into vectors; the head turns the option representations into probabilities. `--freeze-encoder` trains only the head, which is faster and safer on small datasets.
- **Temperature** is selected after training for each question type on a held-out part of the data (10% by default).
- **Overfitting** means the model memorized training examples and fails on new ones. A symptom is near-perfect training accuracy with much lower validation accuracy, so part of the data is always held out.

## Data formats

The CSV is enough when there is one question, such as category classification. The course file `src/modules/m2_local_models/finetune/tickets_train.csv` has 24 tickets, six per category:

```csv
text,category
"My card was charged $49 twice for the same invoice.",billing
"The webhook endpoint returns a 502 error for every event since this morning.",technical
"I cannot log in, the password reset email never arrives.",account
"Do you plan to add a dark theme to the dashboard?",other
```

Two details matter:

- The 24 tickets are written separately from the five test tickets in the first module. Testing on training texts gives pretty but useless numbers.
- 24 examples are a demonstration, not enough for a real model. The original Laya fine-tuning used 6000 decisions.

For JSONL, each line is one example. It supports several questions and expected answers per ticket:

```json
{
  "state": "Our API integration started returning 500 errors 20 minutes ago.",
  "questions": {
    "category": {
      "type": "choice",
      "instructions": "Which kind of problem is described",
      "criteria": {
        "billing": "Payments",
        "technical": "Bugs and integrations",
        "account": "Login and settings",
        "other": "Anything else"
      }
    },
    "urgent": {
      "type": "noul",
      "instructions": "The customer cannot work right now"
    }
  },
  "expected": {"category": "technical", "urgent": true}
}
```

`expected` holds the gold answer per question: an option key for `choice`, `true` or `false` for `noul`, a level number for `score`. Instead of `expected` you can pass probabilities under `gold` (for example from Jev) and train the model to match that distribution; this is distillation.

The question ID must match the key used at inference. The course triage service asks `category` and `urgent`, so training must use the same names. For CSV, pass `--question-id=category`.

## Check the data with a dry run

The `--dry-run` flag reads the data, builds training items and prints statistics without loading weights or training. First run may download configuration and tokenizer files from Hugging Face:

```bash
uv run laya-train --data src/modules/m2_local_models/finetune/tickets_train.csv --text-column text --label-column category --question-id category --instructions "Which kind of problem is described in the support ticket" --base english --dry-run
```

Verified output (progress bars and download warnings omitted):

```text
dry-run: 24 rows read, 24 valid items, skipped: {}
dry-run: optimizer budget: 22 train item(s), effective batch up to 64 (micro_batch 8 x grad_accum 8), 4 optimizer updates over 4 epoch(s)
```

The flags mean:

- `--data`: `.csv` or `.jsonl` file;
- `--text-column`, `--label-column`: CSV column names;
- `--question-id`: the question key the model will see at inference;
- `--instructions`: the instruction used during training;
- `--base english`: starting checkpoint;
- `--dry-run`: validate data without training.

Two items from the 24 rows were held out for temperature selection, leaving 22 optimizer items. The dry run requires network access on the first run; after that, cached files are reused.

## Real training and serving

Real training is the same command without `--dry-run` and with an output folder:

```bash
uv run laya-train --data src/modules/m2_local_models/finetune/tickets_train.csv --text-column text --label-column category --question-id category --instructions "Which kind of problem is described in the support ticket" --base english --out ./tickets-checkpoint
```

This needs a GPU or Apple Silicon and is not run in the course. The output folder receives weights (`model.safetensors`), `encoder/`, `tokenizer/`, `rl_agent_config.json` and `questions.json`. Laya also provides notebooks for a Kaggle 2xT4 GPU and for Apple Silicon MPS; see the [Laya fine-tuning documentation](https://nandhakishorm.github.io/laya/finetune/).

To serve the tuned checkpoint, pass it through `LAYA_EXTRA_MODELS`:

```bash
LAYA_EXTRA_MODELS='{"tickets": "./tickets-checkpoint"}' LAYA_PORT=5000 uv run laya-serve
```

Now send `model: "tickets"` in requests. Keep in mind that thresholds chosen for base Laya do not transfer to the tuned model: its probabilities must be calibrated again on your data.

## Source files

- [tickets_train.csv](https://github.com/Dominion-Academy/System-One-Models/blob/master/src/modules/m2_local_models/finetune/tickets_train.csv)

## Where to go next

Read [Calibration](../calibration/) to measure whether the model’s probabilities can be trusted, or [Runtimes](../runtimes/) to compare backends before training.
