---
layout: post
title: "Amazon Ergo 1.0 on Bedrock: how to test it with Claude Code and OpenCode"
date: 2026-12-03
description: "Ergo 1.0 is AWS's open-weights coding model. Its specs, prices, and a practical test with Claude Code and OpenCode through a local IAM-signed gateway."
tags: [aws, bedrock, ergo, claude-code, opencode, llm, ai]
draft: false
---

AWS announced **Amazon Ergo 1.0** at re:Invent on 1 December 2026. It is an
open-weights reasoning model for software engineering and multi-step agent
work. You can call it through Amazon Bedrock, or download the weights and run
it yourself.

I wanted to try it in two coding agents: **Claude Code** and **OpenCode**. There
are two practical paths:

1. The AWS-documented setup, which uses a Bedrock API key in
   `AWS_BEARER_TOKEN_BEDROCK`.
2. A local gateway that signs every request with normal AWS credentials. No
   Bedrock API key is needed.

This post uses the second path with the
[bedrock-ergo-gateway](https://github.com/BOPOHA/bedrock-ergo-gateway) project.
It also shows the direct OpenCode configuration for readers who prefer the
AWS API-key path. The gateway configuration was checked with OpenCode 2.4.4,
and the gateway test suite passes. A live Bedrock call needs your own AWS
access.

## What Ergo 1.0 is

| Property | Value |
| --- | --- |
| Architecture | Mixture-of-experts transformer, 1.1 trillion total parameters, 55 billion active per token |
| Weights | Open weights on [Hugging Face](https://huggingface.co/Amazon-FMR/Ergo), under the Amazon Ergo Open-Weights License |
| Context window | 1M tokens; the Bedrock coding-tools guide uses `1048568` |
| Max output | 128K tokens (`131072`) |
| Modalities | Text input, text output |
| Reasoning | Always on. `low`, `medium`, `high`, `xhigh`, and `max` are accepted; `none` returns HTTP 400 |
| APIs on Bedrock | Responses, Chat Completions, Converse, InvokeModel |
| Knowledge cutoff | May 2026 |
| Bedrock data handling | Zero Data Retention and Zero Operator Access; prompts and outputs are not used for training |

The base model ID is `amazon.ergo-1.0`, but it cannot be invoked directly. Use
an inference profile:

| Inference profile | Routing |
| --- | --- |
| `global.amazon.ergo-1.0` | Global cross-Region inference |
| `us.amazon.ergo-1.0` | US Regions only |

On Bedrock, Ergo runs at over 400 output tokens per second. AWS also announced
a **Turbo** mode at up to 2,200 tokens per second. Turbo uses Trainium3SR and
is in limited preview; the generally available Bedrock speed is the lower
number.

The open-weight checkpoints are large. The Hugging Face card lists 626 GB for
MXFP4, 1.17 TB for MXFP8, and 2.22 TB for BF16. Self-hosting integrations exist
for SGLang and vLLM. For most readers, Bedrock is the simpler test.

## Price

Bedrock on-demand prices per million tokens are:

| Inference option | Input | Output | Cache read | Cache write (30 min TTL) |
| --- | ---: | ---: | ---: | ---: |
| Global CRIS, Standard | $1.00 | $3.00 | $0.03 | $1.25 |
| US CRIS, Standard | $1.10 | $3.30 | $0.033 | $1.375 |

Standard, Flex, and Batch tiers have the same rate. Two details matter for
coding agents:

- Reasoning tokens come out of the output budget.
- Each request reserves its output limit against your Bedrock quota. A large
  `max_output_tokens` or `limit.output` can therefore cause throttling even if
  the answer is short. Start with 8192 and raise it only when needed.

## How it performs

Amazon's announcement reports these results. Most evaluations were run by
Amazon; some professional-work results came from public leaderboards.

| Benchmark | Ergo 1.0 | Comparison reported by Amazon |
| --- | ---: | --- |
| AI SWE, held-out FMR-Bench, pass@1 | 65.4 | Best open-weight; Kimi K3.1 Pro 58.6 |
| DeepSWE, pass@1 | 74.2% | Kimi 77.9%; Ergo ranked first among US open-weight models |
| FrontierSWE v2 | 31.5 | Best open-weight; GLM 5.3 30.2 |
| Terminal-Bench 4.0, pass@1 | 46.2% | Kimi 63.3% |
| Ultra Long Horizon, held-out, pass@1 | 20.5 | Best open-weight; Kimi 13.1 |
| GDPval-AA 1.0, weighted | 86.2 | Kimi 89.0; Opus 5.5 90.8 |

Amazon says Ergo is the best open-weight model on its held-out tests and is
faster and cheaper per task than Kimi K3.1 Pro there. Closed models still lead
on several benchmarks. The Hugging Face card also says that first-attempt
accuracy trails the strongest closed models and that general-knowledge and
scientific-reasoning results are weaker than its coding results. Treat the
numbers as directional, and test the model on your own repository.

## Prerequisites

You need:

- An AWS account with access to Ergo in a supported Region.
- An IAM identity that can invoke the model and its inference profiles.
- [uv](https://docs.astral.sh/uv/getting-started/installation/), Python 3.10
  or later, `make`, and Git for the gateway.
- [Claude Code](https://code.claude.com/docs) and/or
  [OpenCode](https://opencode.ai/docs/).

The AWS coding-tools guide gives this IAM policy for the US and Global
profiles:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": [
        "bedrock:InvokeModel",
        "bedrock:InvokeModelWithResponseStream"
      ],
      "Resource": [
        "arn:aws:bedrock:*:*:inference-profile/us.amazon.ergo-1.0",
        "arn:aws:bedrock:*:*:inference-profile/global.amazon.ergo-1.0",
        "arn:aws:bedrock:*::foundation-model/amazon.ergo-1.0"
      ]
    }
  ]
}
```

For an SSO profile, log in first:

```bash
aws sso login --profile YOUR_PROFILE
aws sts get-caller-identity --profile YOUR_PROFILE
```

Check that the inference profiles are visible in your Region:

```bash
aws bedrock list-inference-profiles --type-equals SYSTEM_DEFINED \
  --query "inferenceProfileSummaries[?contains(inferenceProfileId, 'ergo')].inferenceProfileId" \
  --profile YOUR_PROFILE --region us-west-2
```

## Start the local gateway

The gateway listens on `127.0.0.1`, accepts the OpenAI Responses and Chat
Completions routes, signs requests with SigV4, and streams the answer back. It
uses the standard AWS credential chain, so SSO, instance roles, and temporary
credentials work without a Bedrock API key.

```bash
git clone https://github.com/BOPOHA/bedrock-ergo-gateway.git
cd bedrock-ergo-gateway
cp .env.example .env
$EDITOR .env
```

Set at least your profile, and set the Region if the profile has none:

```bash
AWS_PROFILE=YOUR_PROFILE
AWS_REGION=us-west-2
```

There are two start commands:

| Command | Path | Default ports |
| --- | --- | --- |
| `make run-openai` | OpenCode → gateway → Bedrock | Gateway `8000` |
| `make run` | Claude Code or OpenCode → LiteLLM → gateway → Bedrock | LiteLLM `8000`, gateway `8001` |

Both use the same AWS credential chain. `make run` also starts a pinned LiteLLM
proxy, which translates the Anthropic Messages API used by Claude Code.

## Test with OpenCode

Start the direct gateway:

```bash
make run-openai
```

Keep it running. In a second terminal, create `opencode.json` in the project
where you want to use Ergo. You can also merge this into
`~/.config/opencode/opencode.json` for all projects.

```json
{
  "$schema": "https://opencode.ai/config.json",
  "model": "bedrock-ergo/global.amazon.ergo-1.0",
  "providers": {
    "bedrock-ergo": {
      "name": "Bedrock Ergo Gateway",
      "package": "@opencode/ai/providers/openai-compatible",
      "settings": {
        "baseURL": "http://127.0.0.1:8000/v1",
        "apiKey": "sk-ergo-local"
      },
      "models": {
        "global.amazon.ergo-1.0": {
          "name": "Amazon Ergo 1.0",
          "capabilities": {
            "tools": true,
            "input": ["text"],
            "output": ["text"],
            "temperature": false,
            "reasoning": {
              "supported": true,
              "effort": ["low", "medium", "high", "xhigh", "max"]
            }
          },
          "compatibility": {
            "maxTokensField": "max_completion_tokens"
          },
          "limit": {
            "context": 1048568,
            "output": 8192
          },
          "settings": {
            "reasoningEffort": "medium"
          }
        }
      }
    }
  }
}
```

Three details in this file matter:

- `max_completion_tokens` is the output-limit field used by the AWS Ergo Chat
  Completions examples. Do not confuse it with the Anthropic `max_tokens`
  field.
- `reasoningEffort` sets the default effort. The `capabilities.reasoning.effort`
  list creates the `low`, `medium`, `high`, `xhigh`, and `max` variants in
  OpenCode.
- `limit.output` is 8192. Raise it for long answers, up to 131072, but remember
  the quota reservation.

Check that OpenCode reads the configuration and lists the model:

```bash
opencode models
```

Then start OpenCode in your project:

```bash
opencode
```

Use `/models` to select `bedrock-ergo/global.amazon.ergo-1.0` in an existing
session. A variant can also be selected as
`bedrock-ergo/global.amazon.ergo-1.0#high`.

The same `opencode.json` works with `make run`. The base URL stays on port
8000, but the path is then OpenCode → LiteLLM → gateway → Bedrock. With
`make run-openai`, the gateway ignores the `sk-ergo-local` key. With `make run`,
LiteLLM checks it. It is a local placeholder, not an AWS credential.

## Test with Claude Code

Start both services:

```bash
make run
```

In a second terminal:

```bash
export ANTHROPIC_BASE_URL=http://127.0.0.1:8000
export ANTHROPIC_AUTH_TOKEN=sk-ergo-local
export ANTHROPIC_MODEL=global.amazon.ergo-1.0
export ANTHROPIC_SMALL_FAST_MODEL=global.amazon.ergo-1.0
claude
```

Do not set `CLAUDE_CODE_USE_BEDROCK` for this setup. Claude Code talks to
LiteLLM, and LiteLLM talks to the gateway.

There is one common trap. If `~/.claude/settings.json` has an `env` block with
`CLAUDE_CODE_USE_BEDROCK=1`, Claude Code applies it after the shell environment.
It then sends requests directly to Bedrock, skips the proxy, and can fail with
`400 Request metadata contains a value that violates the regular expression`.
A shell export cannot override that settings file. A second settings file can.

Save this as `claude-ergo.json`:

```json
{
  "env": {
    "CLAUDE_CODE_USE_BEDROCK": "0",
    "ANTHROPIC_BASE_URL": "http://127.0.0.1:8000",
    "ANTHROPIC_AUTH_TOKEN": "sk-ergo-local",
    "ANTHROPIC_MODEL": "global.amazon.ergo-1.0",
    "ANTHROPIC_SMALL_FAST_MODEL": "global.amazon.ergo-1.0"
  }
}
```

Start Claude Code with it:

```bash
claude --settings claude-ergo.json
```

Only that run is affected. Your normal Bedrock setup stays unchanged.

## Quick checks without an agent

Check the gateway model list:

```bash
curl -s http://127.0.0.1:8000/v1/models
```

Send a Responses API request. With `make run-openai`, use port 8000. With
`make run`, the gateway is on 8001:

```bash
curl -s http://127.0.0.1:8001/v1/responses \
  -H 'Content-Type: application/json' \
  -d '{
    "model": "global.amazon.ergo-1.0",
    "input": "Reply with one short sentence.",
    "max_output_tokens": 8192,
    "reasoning": {"effort": "medium"}
  }'
```

With `make run`, also test the Anthropic-compatible LiteLLM endpoint:

```bash
curl -s http://127.0.0.1:8000/v1/messages \
  -H 'Authorization: Bearer sk-ergo-local' \
  -H 'Content-Type: application/json' \
  -H 'anthropic-version: 2023-06-01' \
  -d '{
    "model": "global.amazon.ergo-1.0",
    "max_tokens": 8192,
    "messages": [{"role": "user", "content": "Reply with one short sentence."}]
  }'
```

If the gateway request fails, the problem is AWS access, Region, or model ID.
If the gateway works but the LiteLLM request fails, check the model name in the
LiteLLM configuration. If both work but Claude Code fails, Claude Code is not
using the proxy.

## Direct OpenCode without the gateway

If you prefer the AWS API-key path, create a Bedrock API key and export it:

```bash
export AWS_BEARER_TOKEN_BEDROCK=YOUR_BEDROCK_API_KEY
```

Then use this OpenCode configuration. It has the same model settings, but it
points directly at Bedrock:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "model": "bedrock/global.amazon.ergo-1.0",
  "providers": {
    "bedrock": {
      "name": "Amazon Bedrock",
      "package": "@opencode/ai/providers/openai-compatible",
      "settings": {
        "baseURL": "https://bedrock-runtime.us-west-2.amazonaws.com/openai/v1",
        "apiKey": "{env:AWS_BEARER_TOKEN_BEDROCK}"
      },
      "models": {
        "global.amazon.ergo-1.0": {
          "name": "Amazon Ergo 1.0",
          "capabilities": {
            "tools": true,
            "input": ["text"],
            "output": ["text"],
            "temperature": false,
            "reasoning": {
              "supported": true,
              "effort": ["low", "medium", "high", "xhigh", "max"]
            }
          },
          "compatibility": {
            "maxTokensField": "max_completion_tokens"
          },
          "limit": {
            "context": 1048568,
            "output": 8192
          },
          "settings": {
            "reasoningEffort": "medium"
          }
        }
      }
    }
  }
}
```

This path is fine for a quick test. The gateway path avoids storing a Bedrock
API key and uses normal AWS credential rotation instead.

## Common errors

| Error | What to check |
| --- | --- |
| `Invocation of model ID amazon.ergo-1.0 with in-region isn't supported` | Use `global.amazon.ergo-1.0` or `us.amazon.ergo-1.0`, not the base model ID |
| `The provided model identifier is invalid` | Region support and model access for your account |
| `403 AccessDeniedException` | The IAM policy on the identity that makes the call |
| `403` naming `bedrock:InvokeModel` on `project/default` | The Responses API also checks the default Bedrock project. Add that project ARN as a separate statement |
| `429 ThrottlingException` | Lower the output limit or request a quota increase |
| Empty answer with `finish_reason: "length"` | Raise the output limit to at least 8192; reasoning used the whole budget |
| Claude Code shows `Amazon Bedrock` and skips the proxy | `CLAUDE_CODE_USE_BEDROCK` in the `env` block of a settings file; use `--settings` |

## Caveats

- Ergo is text-only. It cannot read screenshots or diagrams.
- It always reasons. Simple requests can spend tokens on reasoning before the
  answer.
- It can produce plausible but wrong answers and non-working code. Run tests
  and review changes before merging.
- The open-weight checkpoints are hundreds of GB to several TB. Bedrock is the
  practical way to try it unless you already have a large inference cluster.
- Bedrock charges for inference. Keep an eye on the output limit and your
  quota.

## Sources

- [AWS: Amazon Ergo-1.0 model card](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-ergo-1-0.html)
- [AWS: Use Amazon Ergo-1.0 with coding tools](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-ergo-1-0-coding-tools.html)
- [AWS: What's New announcement](https://aws.amazon.com/about-aws/whats-new/2026/11/amazon-ergo-open-weight-foundation-model-amazon-bedrock/)
- [Amazon: Introducing Amazon Ergo](https://www.aboutamazon.com/amazon-ergo)
- [Hugging Face: Amazon-FMR/Ergo model card](https://huggingface.co/Amazon-FMR/Ergo)
- [OpenCode: provider configuration](https://opencode.ai/docs/providers/) and
  [configuration reference](https://opencode.ai/docs/config/)
- [BOPOHA/bedrock-ergo-gateway](https://github.com/BOPOHA/bedrock-ergo-gateway)