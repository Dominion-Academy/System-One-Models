---
title: "Local System One models: Laya, Kev, Tev1 and OpenJev"
description: "How Laya, Kev, SemIf, Tev1 and OpenJev turn a state and options into probabilities, and how to choose between open and hosted models."
---

Jev is closed: TypeSafe does not publish its architecture. The company describes it as a new architecture with a parallel sampler, trained with RLCD (Reinforcement Learning for Calibrated Decisions), reading a state once and scoring all questions. Several open models implement the same input and output format. This article explains how they get probabilities without generating text.

The material goes into encoder, decoder and diffusion architectures. If you have not studied transformers before, you can skip straight to [Runtimes](../runtimes/): no runnable example depends on this page.

## From options to probabilities

Three terms explain how every model below produces an answer:

- A **token** is a piece of text the model splits the input into. The model works with token IDs and their vectors.
- A **logit** is a raw score for an option before it becomes a probability. A larger logit means the model leans toward that option, but a logit itself is not a probability.
- **Softmax** turns a list of logits into probabilities between 0 and 1 that sum to 1. For logits `2.0, 1.0, 0.1` it gives approximately `0.66, 0.24, 0.10`.
- **Temperature** changes how sharp the distribution is. With temperature `2` the same logits give `0.50, 0.30, 0.19`; with temperature `0.5` they give `0.86, 0.12, 0.02`.

For System One models, the options replace the vocabulary of generated tokens:

```mermaid
flowchart LR
    S["state"] --> M["model"]
    Q["question and options"] --> M
    M --> L["one logit per option"]
    L --> P["softmax with temperature"]
    P --> A["option probabilities"]
```

All three question types fit the same scheme:

- `Choice` is a question with several options. Probabilities go directly to those options.
- `Noul` is a choice between two options, “no” and “yes”. The answer is the probability of “yes”.
- `Score` is a set of ordered levels 0, 1, 2 and so on. The model scores each level; the score value is the weighted average of levels.

The models differ in where the option logits come from. None of them generates a sequence of answer tokens: one pass over the input is enough, which is where the speed comes from.

## Laya: an encoder with a scoring head

For each question Laya builds one token sequence from the question, the options and the state:

```text
[CLS] choice question: Which kind of problem is described in the support ticket [SEP]
[MASK] billing: Payments, invoices, refunds, subscription charges
[MASK] technical: Bugs, errors, API or integration problems
[MASK] account: Login, password, profile and account settings
[MASK] other: Anything else ... [SEP]
```

`[CLS]`, `[SEP]` and `[MASK]` are special tokens of BERT-like models: start, separator and mask. Laya uses `[MASK]` as the marker in front of each option. A `noul` question has two options, `false` and `true`; a `score` question uses `level 0: ...`, `level 1: ...`.

The encoder is ModernBERT-large (421M parameters) for English and mmBERT-base (322M) for other languages. Unlike a decoder, an encoder lets every token attend to all tokens. The vectors at the masked option positions contain information from the whole text and the options. A small `scorer` head, a few linear layers, turns each option vector into a logit. Softmax then applies a temperature chosen for each question type and number of options.

That temperature detail explains the warning in [Quickstart](../quickstart/): the checkpoint ships temperatures that make `confidence` uncalibrated. Laya’s `confidence` is `1 - normalized entropy` of the distribution. Because temperature changes probabilities, it also changes `confidence`. Pick the temperature on held-out data before trusting it.

Laya was trained with RLCD. Unlike RLHF, where a reward reflects whether a person liked the answer, here the reward asks whether the stated probability matches how often the model is right. Long states are truncated: the model first builds the question and option tokens, then cuts the state to fit the remaining context, for example 8192 tokens.

Repository: [NandhaKishorM/laya](https://github.com/NandhaKishorM/laya), license Apache-2.0.

## Kev: a decoder with a pointing head

Kev is based on Qwen 3.5 (0.8B, 4B or 9B). The base model stays frozen; a trained LoRA adapter is merged when the model is loaded. The input uses its own special tokens:

```text
<state> ...state text...
<q> instruction <opt> option 1 </opt> <opt> option 2 </opt> ... <decide>
<q> instruction <opt> option 1 </opt> <opt> option 2 </opt> ... <decide>
```

In a decoder, attention is causal: a token cannot see future tokens. Kev adds a mask so that tokens of one question cannot see tokens of another question, while the cached state representation is reused across questions. For choosing an option, a pointing head compares the closing vector of each `</opt>` token with the `<decide>` token at the end of the question. Softmax turns those scores into probabilities.

The probability formulas differ by type:

- `choice`: softmax over options; `confidence = (p_max - 1/K) / (1 - 1/K)` where `K` is the number of options.
- `noul`: the probability of “yes”.
- `score`: the expected level under the distribution, starting from 0.

Temperature is one value per model version. The authors note that `confidence` is not measured accuracy. Limitations from the model card and course: each question is a separate row, so many questions over a long state cost more than one; option order can affect the answer; training used mostly short states up to 384 tokens, so long documents need separate checks.

Repository: [jaredpalmer/kev](https://github.com/jaredpalmer/kev), license Apache-2.0.

## SemIf: read the logits of a frozen LLM

SemIf (formerly OpenJev; not to be confused with the diffusion `openjev` server below) trains nothing. It takes a frozen Qwen 3.5 4B, inserts the state, criterion and options into a chat prompt and reads the model’s own logits for the option letters in one forward pass. No text is generated and no token is sampled.

The system message is fixed:

```text
Apply the supplied criterion to the supplied evidence. Choose exactly one listed option.
Respond with only its uppercase letter, with no explanation or reasoning.
```

The user message is JSON with `evidence`, `criterion` and `options`, where each option has a letter (`A`, `B`, `C`, ...) and a description. The option IDs from your code (`billing`, `technical`) never reach the model: it sees only letters and descriptions, and the calling code maps the letter back. The clarity of the descriptions therefore carries almost all the quality. SemIf masks the tens of thousands of other vocabulary logits and applies softmax to the option letters only.

Every letter must be a single token, and the number of options must be between 2 and 16. Too long a prompt (default maximum 4096 tokens) raises an error.

Repository: [TheoLeeCJ/SemIf-OpenJev](https://github.com/TheoLeeCJ/SemIf-OpenJev), license MIT.

## Tev1: a fine-tuned Qwen that answers with a letter

Together AI built Tev1 from Qwen 3.5 4B fine-tuned on triples of “state, question, list of options, correct letter”. The release is called `Tev1-4B-experimental`; the authors describe it as an experiment inspired by Jev, not a separate architecture. Unlike Laya and Kev, Tev1 keeps the ordinary Qwen language head and is trained to emit one letter. Options are labelled `A`, `B`, `C`; the request uses `temperature: 0`, `max_tokens: 8` and reasoning mode disabled. The service reads the chosen letter and logprobs of the letter tokens, and maps the letter back to your option key.

Training used LoRA rank 8, one epoch and sequences up to 2048 tokens on 37,840 examples: language and topic classification, policy checks, routing and synthetic classification. Together AI reports about $17 and 25 minutes in their fine-tuning service. The authors warn that logprobs show preference, not calibrated confidence; by how it reads probabilities, Tev1 is closer to SemIf than to Laya, with trained weights.

- Repository: [togethercomputer/tev1](https://github.com/togethercomputer/tev1), license MIT.
- Weights: [togethercomputer/Tev1-4B-experimental](https://huggingface.co/togethercomputer/Tev1-4B-experimental).

## OpenJev: a diffusion canvas

A usual decoder writes text left to right. A discrete diffusion model starts with a canvas of fixed length, fills some positions with noise and predicts tokens for all positions in one pass. OpenJev uses such a model for System One tasks.

For a request with several questions the server builds a canvas of up to 64 tokens. Questions are numbered `q1`, `q2`, `q3`; your option IDs are kept on the server and mapped back by question number. The template has known tokens and one noise token for each answer. The answer label is a single token:

| Question type | Labels | What is computed |
|---|---|---|
| `noul` | `yes`, `no` | Probability of `yes` |
| `choice` | `A`, `B`, `C`, ... | Probability of each option letter |
| `score` | `0`, `1`, `2`, ... | Expected level: sum of `i * p_i` |

The model cannot write outside the schema: the slot only accepts a label token. After reading the canvas, the server checks the entropy of each slot. If any slot has entropy above `0.1`, it makes three more reads with a different noise sample and averages the probabilities of four reads. One uncertain question causes the whole request to be re-read; those extra reads are not included in `usage.input_tokens`. `confidence` for `choice` and `score` is `1 - H(p) / ln K`, where `H` is entropy and `K` is the number of options. It is not accuracy and cannot be compared directly with Laya’s or Kev’s `confidence`.

Repository: [razorback16/openjev](https://github.com/razorback16/openjev), license Apache-2.0.

## Licenses and model choice

Open weights do not always mean an open license. Check the License field on the model’s Hugging Face page before using it in a product:

- **Apache-2.0 and MIT** allow commercial use; keep the license text and attribution.
- **CC BY-NC 4.0** means non-commercial use only.

Start model choice from constraints that cannot be avoided:

- Data cannot leave your infrastructure: use a local model.
- Maximum accuracy without running infrastructure: use a frontier hosted model.
- You have hardware and labelled domain data: fine-tune an open model.

Do not trust vendor comparisons as final answers. Their benchmarks and hardware differ from yours, so run your own examples on your own tickets.

## Running the models

There is no single command for all five architectures: each has its own runtime. [Runtimes](../runtimes/) shows how to start `laya-serve`, Ollama with Tev1, Kev and Ollaya, and how to compare their outputs on the same ticket set. [Fine-tuning](../finetuning/) covers adapting Laya to your data.
