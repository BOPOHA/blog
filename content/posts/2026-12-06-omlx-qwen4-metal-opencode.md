---
layout: post
title: "oMLX on a 32 GB Mac: Qwen4, Metal memory, and standalone OpenCode tests"
date: 2026-12-06
description: "A follow-up to my MLX setup: oMLX 0.8.5, Metal kernels, MoE and hybrid Qwen models, real model/KV-cache memory numbers, and repeatable standalone OpenCode tests on an M1 Max with 32 GB."
tags: [llm, mlx, omlx, qwen, qwen4, opencode, apple-silicon, local-ai, ai]
draft: false
---

The [previous post]({{< relref "2026-11-08-local-llm-mac-mlx-opencode.md" >}}) was
about making a local coding agent work with `mlx_lm.server`. This one is about
what changed after that: a new runtime, **oMLX 0.8.5**, and models that are not
just smaller dense networks in a 4-bit format.

I use the same machine: an M1 Max MacBook Pro with 32 GB of RAM, macOS 27, and
OpenCode 2.2.7. The tests are small, single runs. They are not a model
leaderboard. They are a reproducible check of three things that matter to me:
does the model call tools, does it finish the task, and what does it cost in
memory and time?

All the tooling is in one repository:
[BOPOHA/local-coder-mlx](https://github.com/BOPOHA/local-coder-mlx). It has the
`Makefile` that installs oMLX and starts the server (`make`, `make qwen4`,
`make serve MODEL=...`), the smoke and cache tests (`make test`,
`make cache-test`), an example OpenCode config, and the standalone OpenCode test
runner with the four prompts and the fixture used below. The older
`mlx_lm.server` setup from the previous post is the second commit in that
repository's history.

## Three changes at once

### 1. The models are different

The easy way to run a model locally used to be "take a dense model and quantize
it". The two models I use now are more interesting than that.

**Qwen3-Coder-30B-A3B-Instruct-4bit** is a mixture-of-experts model. It has about
30B parameters, but only about 3B are active for a token. The 4-bit MLX build is
about 16.8 GB, which leaves room for a useful KV cache on a 32 GB machine.

**Qwen4-35B-A3B-oQ3e-mtp** combines several ideas:

- 35B parameters with about 3B active, plus a 20B n-gram embedding and a 2B
  multi-token prediction (MTP) head;
- a hybrid of Gated DeltaNet and Qwen Sparse Attention (QSA), rather than full
  attention in every layer;
- vision input as well as text;
- an oQ mixed-precision quantization built for oMLX. "oQ3e" is not a promise
  that every tensor is exactly 3 bits; different tensors get different
  precision.

The important part for a small Mac is the n-gram table. Keeping it in RAM makes
the checkpoint too large to be comfortable here. oMLX can keep that table on
SSD and read only the rows it needs. The model card says about 30.9 GB on disk
and about 18.1 GB of weights resident with SSD N-gram Offload. oMLX reported
17.0-17.25 GB resident for the loads in this post, with a 17.66 GB local
estimate.

The model also has an MTP head, so speculative decoding is part of the model
rather than an external draft model.

### 2. oMLX is a runtime, not just a server command

[oMLX](https://github.com/jundot/omlx) still uses MLX, so the work still ends up
on Apple's Metal GPU. The difference is everything around the model:

- continuous batching and multi-model serving;
- native Metal kernels for attention, sparse indexing, low-bit operations, and
  quantized matrix multiplication;
- an OpenAI-compatible API and an Anthropic Messages endpoint;
- a paged KV cache with a hot RAM tier and a cold SSD tier;
- per-model settings, LRU eviction, and a memory guard;
- a dashboard and an optional macOS menu-bar app.

The 0.8.5 wheel includes prebuilt `.metallib` kernels and the Python extensions
that load them. I did not need Xcode or a source build. This is what I mean by
"models converted to support Metal": the checkpoint is in MLX format, and the
runtime has Metal kernels for the operations that model actually uses.

### 3. The memory limit is now explicit

For these tests I raised the macOS GPU wired limit:

```bash
sudo sysctl iogpu.wired_limit_mb=27000
```

That is 27,000 MB, shown by oMLX as a 26.4 GB Metal cap. It resets after a
reboot. I did **not** disable the oMLX memory guard. The server used a 26 GB
custom ceiling, a 2 GB hot KV cache, a 50 GB SSD cache, and one concurrent
request.

oMLX correctly warned that the 26.4 GB Metal cap is below its 30 GB static
ceiling. That is fine for this experiment; the point is to see the limit, not to
pretend it is not there.

## Model memory and KV cache

These numbers come from oMLX logs. "Resident" is what the engine reported after
loading. "Full checkpoint" is its accounting for all model files. The units are
the ones printed by oMLX, so treat them as approximate.

| Model | Resident / estimate | Full checkpoint | KV estimate from oMLX | Context used |
| --- | --- | --- | --- | --- |
| Qwen3-Coder-30B-A3B 4-bit | 15.98 GB / 16.80 GB | 16.80 GB | 6.00 MB per 64-token block, about 96 KB/token | 32K |
| Qwen4-35B-A3B oQ3e + MTP | 17.02-17.25 GB / 17.66 GB | 30.17 GB | 22.73 KB/token | 128K |

The KV estimate is more useful than a single "KV cache size" number, because it
explains what changes with context:

- Qwen3-Coder has 48 KV caches. At 96 KB/token, 32K tokens are about **3.0 GiB**.
- Qwen4 has only 10 KV caches in the log, because most layers are linear or
  sparse. At 22.73 KB/token, 128K tokens are about **2.8 GiB**. Its Gated
  DeltaNet state is stored separately; the SSD cache log included about 1.44 GB
  of GDN sidecars during these runs.

The 2 GB hot cache is a cap for the RAM tier, not an extra 2 GB of model
weights. When a request needs more, oMLX reserves capacity and uses the SSD
tier. During the agent tests, prompt sizes were roughly 13K-16K tokens, and the
log showed per-request reservations such as:

| Model | Prompt | Logged reservation |
| --- | ---: | ---: |
| Qwen3-Coder | 13,280-16,732 tokens | +0.02 to +0.45 GB |
| Qwen4 | 13,306-16,344 tokens | +0.16 to +0.23 GB |

The reservations are not the total cache size. The SSD cache also contains
older blocks and GDN sidecars, so a 10 GB cache directory after several tests
is not a 10 GB KV cache for one request.

Process RSS is another trap. The test runner recorded these ranges:

| Model | oMLX process RSS after a test |
| --- | ---: |
| Qwen3-Coder | 17.3-17.9 GB |
| Qwen4 | 8.0-8.9 GB |

Qwen4 looks "smaller" by RSS because its large n-gram table is memory-mapped and
kept on SSD. That does not make the table free. Use oMLX's resident estimate
and the model card together, not RSS alone.

## The standalone OpenCode tests

Each test starts OpenCode 2.2.7 in standalone mode:

```bash
opencode --standalone run \
  --model omlx/mlx-community/Qwen4-35B-A3B-oQ3e-mtp \
  --agent build \
  --format json \
  --archived \
  "$PROMPT"
```

`--standalone` starts a private OpenCode server instead of using the shared
background service. That matters for timing: a title request or another session
cannot queue in front of the test. Each run gets a fresh directory and the
default `build` agent. I did not use `--auto`.

I used the `build` agent for both models. In a pilot with the trimmed `local`
agent, Qwen3-Coder answered with a code block instead of calling the write tool
for the longer prompts. That is a useful reminder: a smaller prompt is not a
win if the model stops being an agent.

The prompts are below. Save one into `prompt.txt`, then run the command above
with `"$(cat prompt.txt)"`. The test harness checks the resulting files; it does
not judge the prose in the model's final answer.

### Test 1: Pomodoro page (target: 1-5 minutes)

```text
Create a single file named index.html in the current directory. Use the write tool to create it directly; do not paste the implementation in your reply. It must be a self-contained Pomodoro timer with inline CSS and JavaScript and no external resources.

Requirements:
- Show a 25:00 countdown and Start, Pause, and Reset buttons.
- Start counts down once per second; Pause stops it; Reset restores 25:00.
- At 00:00 show "Done!" and disable Start until Reset.
- Use a short page title, readable responsive styling, and accessible button labels.
- Do not create any other files.
```

Checks: `index.html` exists, contains `25:00` and the three controls, and has no
external `src` or `href`.

### Test 2: Notes app (target: 2-7 minutes)

```text
Create a small notes app in the current directory using exactly these files: index.html, styles.css, and app.js. Use the write tool to create the files directly; do not paste the implementation in your reply. Do not use external libraries, fonts, or network requests.

Requirements:
- A labeled input and an Add button create a note.
- Show all notes, with a Delete button per note and a visible empty state.
- A search field filters notes as the user types.
- Persist notes in localStorage and restore them on reload.
- Render note text with textContent, not innerHTML.
- Use responsive, readable styling and accessible labels.
```

Checks: all three files exist, `node --check app.js` passes, `localStorage` and
`textContent` are present, and the page has no external resources.

### Test 3: Python todo CLI (target: 5-10 minutes)

```text
Create a Python 3 command-line todo app in the current directory using only the standard library. Create exactly these files: todo.py, test_todo.py, and README.md. Use the write/edit tools to create files directly and the bash tool to run the tests; do not paste the implementation in your reply.

Requirements:
- todo.py uses argparse and supports: add TEXT, list, done ID, remove ID.
- Store tasks in JSON. Use the TODO_FILE environment variable as the file path when set, otherwise todo.json in the current directory.
- list prints each task ID, status, and text. done marks a task complete. remove deletes it.
- Handle a missing or corrupt JSON file with a clear error instead of a traceback.
- test_todo.py uses unittest and covers add, list, done, and remove.
- README.md shows example commands.
- Run the tests and make sure they pass. Do not modify files outside the current directory.
```

Checks: all three files exist, `python3 -m py_compile` passes, and
`python3 -m unittest -v` passes with `TODO_FILE` pointed at a temporary file.

### Test 4: production WordPress CloudFront with optional WAF

The last test is different. It is not a web page. It checks whether a model can
produce a small piece of production infrastructure from a sanitized input file.
The reference implementation uses Terragrunt, a shared CloudFront template, and
an optional WAF. The test keeps that shape but replaces every domain, account,
IP address, and secret with fictional values. Nothing from the production
repository is copied into the test.

The fixture has three files. `site-inputs.json` is the only site-specific input:

```json
{
  "domain": "example.com",
  "aliases": ["example.com", "www.example.com"],
  "policy_key_prefix": "example_com",
  "origin_domain_name": "origin.example.com",
  "origin_host": "www.example.com",
  "origin_protocol_policy": "https-only",
  "origin_read_timeout": 30,
  "origin_connection_attempts": 3,
  "origin_keepalive_timeout": 60,
  "acm_config_path": "../../common-resources/acm/example.com",
  "waf_config_path": "../../waf/example.com",
  "normalize_function_config_path": "../function-example-normalize",
  "long_ttl_paths": ["/all-review", "/all-review/*"],
  "long_ttl_seconds": 1200,
  "enable_waf": true,
  "waf_rate_limit": 2000,
  "waf_managed_rule_groups": [
    {"name": "AWSManagedRulesCommonRuleSet", "priority": 10},
    {"name": "AWSManagedRulesKnownBadInputsRuleSet", "priority": 20},
    {"name": "AWSManagedRulesWordPressRuleSet", "priority": 30}
  ]
}
```

`providers.tf` supplies the AWS provider, the optional `enable_waf` variable,
and three locals read from the JSON file:

```hcl
terraform {
  required_version = ">= 1.5"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = ">= 5.0"
    }
  }
}

provider "aws" {
  region = "us-east-1"
}

variable "enable_waf" {
  description = "Create and attach the optional WAF Web ACL"
  type        = bool
  default     = true
}

locals {
  site_inputs             = jsondecode(file("${path.module}/site-inputs.json"))
  policy_key_prefix       = local.site_inputs.policy_key_prefix
  waf_rate_limit          = local.site_inputs.waf_rate_limit
  waf_managed_rule_groups = local.site_inputs.waf_managed_rule_groups
}
```

`terragrunt.hcl` is also supplied, so the test measures the site configuration
and WAF rather than whether the model can spell a filename:

```hcl
include "root" {
  path = find_in_parent_folders("root.hcl")
}

include "envcommon" {
  path   = "${get_repo_root()}/_envcommon/cloudfront/wordpress-siteground.hcl"
  expose = true
}
```

The model must write `site.hcl`, `waf.tf`, and `README.md` with this prompt:

```text
Create the site-specific configuration for a production WordPress CloudFront distribution in the current directory. Read site-inputs.json for every site-specific value. Do not use real domains, account IDs, IP addresses, or secrets; use only the fictional values in that file.

The directory already contains site-inputs.json, providers.tf, and a complete terragrunt.hcl. Leave those three files unchanged. providers.tf defines local.policy_key_prefix, local.waf_rate_limit, and local.waf_managed_rule_groups from site-inputs.json; use those locals.

Create these three files:

1. site.hcl
   - Define a locals block with domain, aliases, policy_key_prefix, origin_domain_name, origin_host, origin_protocol_policy, acm_config_path, waf_config_path, normalize_function_config_path, long_ttl_paths, long_ttl_seconds, origin_read_timeout, origin_connection_attempts, and origin_keepalive_timeout.
   - Use the values from site-inputs.json.

2. waf.tf
   - Define one aws_wafv2_web_acl resource and no other AWS resources. Use scope CLOUDFRONT and default allow.
   - Use count = var.enable_waf ? 1 : 0. The enable_waf variable is already defined in providers.tf.
   - Use local.policy_key_prefix for names and local.waf_rate_limit for the rate limit.
   - Add the three AWS managed rule groups from local.waf_managed_rule_groups, in their listed priority order. Use a dynamic rule block to keep the file short.
   - Add one rate-based rule with aggregate_key_type = "IP" and block action. Do not nest another statement inside it.
   - Every rule needs visibility_config with cloudwatch_metrics, metric_name, and sampled_requests.
   - Add an output named web_acl_arn. Do not put account IDs, domains, IPs, or secrets in this file.

3. README.md
   - Explain the deploy order: ACM certificate, normalize function, WAF, then this CloudFront stack.
   - State that the origin must reject direct traffic and that no secret belongs in site.hcl.

After writing the files, run terraform init -backend=false -input=false and terraform validate. Fix any validation errors, then stop. Do not run plan or apply.
```

The verifier checks the site values, the Terragrunt include, the WAF scope and
rules, the `web_acl_arn` output, and runs `terraform validate`. It also rejects
production identifiers. This is the one test where the model is allowed to run
Terraform commands, and it still must not run `plan` or `apply`.
#### DevOps test result

| Model | Time | Steps / tools | Result |
| --- | ---: | ---: | --- |
| Qwen3-Coder | about 14 min | 46 / 49 | Fail: missing TTL values and invalid WAF |
| Qwen4 | 71 s | 4 / 7 | Pass: `terraform validate` |

The fixture is intentionally small, but the WAF part still requires valid
Terraform. Qwen4 passed; Qwen3-Coder did not. I used the same task for the
sampling follow-up below.

## Results

Token counts are summed over all OpenCode steps, so they are not the size of a
single prompt. "Cache read" is also cumulative. The times are wall-clock time
for the whole standalone session, including title generation and tool calls.

| Test | Model | Time | Steps / tools | Output tokens | Result |
| --- | --- | ---: | ---: | ---: | --- |
| 1. Pomodoro | Qwen3-Coder | 50 s | 2 / 1 | 1,227 | **Pass** |
| 1. Pomodoro | Qwen4 | 57 s | 2 / 1 | 1,444 | **Pass** |
| 2. Notes | Qwen3-Coder | 59 s | 4 / 3 | 1,601 | **Pass** |
| 2. Notes | Qwen4 | 38 s | 2 / 3 | 2,233 | **Pass** |
| 3. Todo CLI | Qwen3-Coder | DNF, over 10 min | 14 / 14 | 2,825+ | **Fail** |
| 3. Todo CLI | Qwen4 | 51 s | 3 / 4 | 2,840 | **Pass** |

For the first two tests, the cumulative cache reads were:

| Test | Qwen3-Coder input / cache read | Qwen4 input / cache read |
| --- | ---: | ---: |
| 1. Pomodoro | 5,668 / 22,016 | 2,473 / 26,624 |
| 2. Notes | 4,943 / 50,944 | 2,124 / 26,624 |

Qwen3-Coder did not finish test 3. It wrote the files, then spent more than ten
minutes trying to repair a syntax error in `todo.py`. I stopped it at about 12
minutes. The partial file still had:

```text
for task in sorted(tasks["tasks"].values(), key=lambda x: x["id"]):
                                                                ^
SyntaxError: unterminated string literal
```

Qwen4 passed the same test in 51 seconds, and its `test_todo.py` ran 12 tests
successfully. This is one run, not a general verdict, but it is exactly the
kind of difference a chat-only benchmark misses: one model kept calling tools
without recovering, and the other finished.

### Direct smoke and cache checks

The standalone tests are not a clean tokens-per-second benchmark, because they
include tool calls and long prompts. The direct checks were simpler:

| Check | Qwen3-Coder | Qwen4 |
| --- | ---: | ---: |
| Short smoke decode | 65.88 tok/s | about 41-53 tok/s |
| Fresh-prefix turn 1 | 4.8 s, 0 cached | 14.3 s, 0 cached |
| Following turn | 1.1 s, 3,072 cached | 4.2 s, 2,048 cached |
| Third turn | 0.8 s, 3,072 cached | 0.8 s, 3,117 cached |

The cache works for both models. It is the difference between an agent that
re-reads the whole conversation every step and one that can continue it.

## Sampling follow-up: did temperature cause the tool loops?

After the first test round, I noticed that the Qwen3-Coder entry in
`opencode.json` did not set `temperature`, `top_p`, or `top_k`. It only set the
repetition controls:

```json
"options": {
  "repetition_penalty": 1.05,
  "repetition_context_size": 128
}
```

That means the earlier runs depended on whatever default OpenCode and the
OpenAI-compatible provider used. It does **not** prove that they used
`temperature: 0`. I did not have request-body logs for those runs, so I am not
going to invent a baseline.

For the follow-up, I made the sampling explicit:

```json
"options": {
  "temperature": 0.7,
  "top_p": 0.8,
  "top_k": 20,
  "repetition_penalty": 1.05,
  "repetition_context_size": 128
}
```

I then ran oMLX with trace logging for one short OpenCode request and read the
request body. It contained exactly:

```json
{
  "model": "mlx-community/Qwen3-Coder-30B-A3B-Instruct-4bit",
  "temperature": 0.7,
  "top_p": 0.8,
  "top_k": 20,
  "repetition_penalty": 1.05,
  "repetition_context_size": 128
}
```

So the follow-up requests really used these values.

### What the values mean

- `temperature: 0` is greedy decoding: always take the most likely next token.
  It can make some models repeat themselves, but it does not by itself create an
  infinite loop.
- `temperature: 0.7` samples from a distribution. It is less deterministic than
  greedy decoding and gives the model a chance to choose a different repair
  path.
- `top_p: 0.8` keeps the smallest set of tokens whose cumulative probability is
  80%. It cuts off the long tail of unlikely tokens.
- `top_k: 20` limits each step to the 20 most likely tokens. The two limits work
  together; this is not "pick randomly from the whole vocabulary".
- The repetition penalty is unchanged. It penalizes repeated tokens, but it
  cannot diagnose a bad edit or make a model run the right test.

The values are explicit, not a claim that they are universally best. They are
the sampling settings I wanted to test, and the important part is that they are
now visible in the request.

### Re-running only the affected tests

I repeated `03-todo` and `04-cloudfront-wp` with fresh directories, the same
prompts, and Qwen3-Coder. The results were:

| Test | Run | Time | Steps / tools | Result |
| --- | --- | ---: | ---: | --- |
| 03-todo, previous settings unknown | baseline | about 12 min | 14 / 14 | Fail: syntax error, stopped |
| 03-todo, explicit 0.7 | 1 | about 13 min (stopped) | 59 / 76 | Fail: unit tests |
| 03-todo, explicit 0.7 | 2 | 601 s (timeout) | 40 / 40 | Fail: unit tests |
| 04-cloudfront-wp, previous settings unknown | baseline | about 14 min | 46 / 49 | Fail: missing TTL values and invalid WAF |
| 04-cloudfront-wp, explicit 0.7 | 1 | 900 s (timeout) | 41 / 40 | Fail: WAF validation |
| 04-cloudfront-wp, explicit 0.7 | 2 | 901 s (timeout) | 12 / 11 | Fail: README missing, WAF invalid |

The short version: **the explicit sampling settings did not fix either task.** All four follow-up runs failed. The tool-call counts changed, but there was no consistent improvement in duration or completion. Qwen3-Coder still went through edit/test/repair cycles, and in the CloudFront runs it also spent time looking for WAF syntax examples.

This does not prove that temperature never matters. It means `temperature: 0` is not a sufficient explanation for these particular failures. The model's tool-use and debugging behavior is the more useful thing to test next.

A tool loop is not the same as a repetition loop. The model can write a bad
file, run a test, read the error, make another bad edit, and repeat that cycle
with different text every time. Temperature may change the path, but the
useful signal is whether the model can repair its own work within a bounded
number of steps.

## What 128K did not prove

Qwen4 was configured for a 128K context during these tests. That did **not**
test a 128K prompt. OpenCode sent roughly 13K-16K tokens per request, and the
KV cache grows with actual use. There was no out-of-memory failure in this
round.

A real 128K stress test needs a prompt that fills the context. Lower the
context if you want a controlled comparison:

```bash
make qwen4 QWEN4_CONTEXT=32768
```

Then set Qwen4's `limit.context` to `32768` in `opencode.json` as well. Keep
the memory guard on. A refused request or Metal `Insufficient Memory` is a
normal result; it is better than swapping the whole machine to death.

## Repeat with Qwen3.6 or another context size

A useful next test is `Jundot/Qwen3.6-35B-A3B-oQ4e-mtp`. It is another 35B-A3B
MoE, with an oQ4e quant and an MTP head, at about 22.1 GB. I did not run it in
this round, so I am not claiming a result for it.

Add it to the `omlx` provider in `opencode.json`:

```json
"Jundot/Qwen3.6-35B-A3B-oQ4e-mtp": {
  "name": "Qwen3.6 35B A3B oQ4e MTP",
  "limit": {
    "context": 32768,
    "output": 8192
  }
}
```

Start oMLX with the generic target:

```bash
make serve MODEL=Jundot/Qwen3.6-35B-A3B-oQ4e-mtp HOT_CACHE_MAX_SIZE=2GB
```

Then run the same three prompts, changing only the model:

```bash
MODEL=Jundot/Qwen3.6-35B-A3B-oQ4e-mtp
opencode --standalone run \
  --model "omlx/$MODEL" \
  --agent build \
  --format json \
  --archived \
  "$(cat prompt.txt)"
```

For a context experiment, change both the server's per-model
`max_context_window` and OpenCode's `limit.context` to 32768, 65536, or 131072.
Record the model resident memory, the KV estimate, the time, and whether the
files pass the checks. Do not change the model and the context in the same
run, or you will not know which one caused the difference.

## What I take from this

- The new models are not just "a 4-bit model, but bigger". MoE active parameters,
  hybrid attention, MTP, and n-gram offload all change the memory/speed
  trade-off.
- oMLX's Metal kernels and tiered KV cache make these models practical in a
  coding agent, but the model must still use the tools correctly.
- KV cache is a per-token cost, not a fixed number. Qwen4's hybrid layout makes
  128K plausible on paper; that does not mean every 128K prompt will fit.
- Test the agent, not only the chat. Qwen3-Coder was faster in the short smoke
  test and passed the two web tasks, but Qwen4 was the only one of the two that
  finished the Python task in this run.
- Making sampling explicit did not rescue the loops. The useful result was not
  "lower temperature is better" or "higher temperature is better"; it was that
  the request is now measurable and the failures still look like tool-use and
  debugging behavior.
- RSS alone is misleading with mmap and SSD offload. Use the runtime's resident
  estimate, KV estimate, cache logs, and actual task time together.