---
layout: post
title: "Three speeds of agentic coding: spend reasoning where it pays"
date: 2026-12-03
description: "A practical token budget for coding agents: cheap one-shot tasks, routine infrastructure work, and deep architecture sessions. Effort levels, model choice, context hygiene, and prompt caching in Claude Code and OpenCode."
tags: [claude-code, opencode, llm, ai, tokens, productivity, bedrock]
draft: false
---

The [previous post]({{< relref "2026-12-03-amazon-ergo-1-0-claude-code-opencode.md" >}})
ended with two caveats that matter for daily work: Ergo always reasons, and
reasoning tokens come out of the output budget. That raises a useful question.
How much reasoning does a task actually need?

Not every task deserves the same budget. I split my work into three cases:

1. **Simple, one-shot tasks**: rewrite a paragraph, rename a symbol, review a
   small PR. I want an answer, not a deliberation.
2. **Routine engineering**: add a service to Terragrunt/HCL by copying an
   existing one, or add an endpoint to a web service. The pattern is already in
   the repository; the agent mostly has to follow it.
3. **Research and design**: a new project, an architecture decision, a migration
   plan. Here deep reasoning is the point, and paying for it is correct.

This post is about matching the model, the reasoning effort, and the session
habits to each case. The examples use Claude Code and OpenCode, and the same
ideas apply to Ergo through the gateway from the previous post.

## What actually costs tokens

Before tuning reasoning, it helps to know where the tokens go.

Three things set the price of a token: the model, whether it is input or output,
and whether it is cached. Output costs roughly 5x input on Claude models, and
thinking tokens are billed as output. On Ergo, the Global Standard prices are
$1.00 per million input tokens and $3.00 per million output tokens.

The part that surprises people is volume, not price. A coding agent does not
send your prompt once. It sends the whole conversation again on every step:
system prompt, tool definitions, `CLAUDE.md`, every file it read, every command
output, and your messages. One small fix can take five requests, and each
request carries everything before it.

Prompt caching makes those re-reads cheap. A cache read costs a fraction of
normal input; on Ergo it is $0.03 per million tokens against $1.00 for input.
But cheap is not free, and the cached content still occupies the context window.
The practical conclusion is:

- **Reasoning effort controls the expensive output tokens.**
- **Context hygiene controls the large volume of input tokens.**
- **Model choice multiplies both.**

Lowering effort while leaving a bloated session untouched only solves the
smaller half of the bill.

## Measure first

Do not guess. Both tools can show where the tokens went.

In Claude Code:

```text
/usage
/context
```

`/usage` shows session tokens and cost, and on subscription plans it breaks
usage down by skill, subagent, plugin, and MCP server. It also flags patterns
such as long context or frequent cache misses. `/context` shows what is loaded
before you have typed anything. Run it once in a fresh session; the result is
often a large `CLAUDE.md` and MCP servers you forgot about.

In OpenCode:

```bash
opencode stats --days 7 --models
opencode stats --days 7 --cost --json
opencode stats --days 7 --project .
```

Save a baseline before changing habits, then compare after a week. Cost figures
from a local tool are estimates; your provider bill is the final word.

## Case 1: simple, one-shot tasks

Examples: rewrite a function comment, convert a config format, review a small
PR, explain an error message.

The right default here is a cheaper model and low effort. You are going to read
the result immediately, so extra deliberation adds latency and output tokens
without adding much value.

Claude Code:

```text
/model haiku
/effort low
```

For a one-shot review from the shell:

```bash
claude -p "Review the current diff for correctness bugs. Skip style." \
  --model sonnet --effort low
```

For scripted runs, add hard limits: `--max-turns` and, with `-p`,
`--max-budget-usd`. A task that should take three steps should not be allowed to
turn into thirty.

OpenCode has the same idea through variants and one-shot runs:

```bash
opencode run --model bedrock-ergo/global.amazon.ergo-1.0#low \
  "Rewrite this error message to be clearer"
```

For recurring small jobs, define a subagent with a cheap model instead of
letting it inherit the main session's model:

```markdown
---
description: Reviews changed files for correctness only
mode: subagent
model: bedrock-ergo/global.amazon.ergo-1.0#low
---

Review the current changes. Report only bugs and regressions, with file and
line references. Skip style and refactoring suggestions.
```

One caveat about "turning thinking off". On Opus 5.5, Sonnet 5.5, Haiku 5.5,
Fable, and Ergo, thinking cannot be disabled. Effort is the control. On older
models with a fixed thinking budget, `MAX_THINKING_TOKENS=0` can disable
thinking for a session; adaptive-reasoning models ignore a nonzero budget. Do
not copy that variable into an Ergo setup and expect `none` to work: Ergo
returns HTTP 400 for it.

## Case 2: routine engineering

Examples: add a new service to the infrastructure by copying an existing
Terragrunt stack, or add an endpoint next to ten similar endpoints.

This is the case where a medium budget pays for itself. The model needs to read
the local pattern, make a consistent change, and verify it. Too little
reasoning produces a plausible copy with the wrong names. Too much produces a
redesign of a module you only wanted to extend.

The biggest savings here are not in the effort setting. They are in the prompt
and the feedback loop:

- **Point at the pattern.** Name the service or endpoint to copy and the exact
differences. "Add a `billing` service like `orders`, same queue and alarms,
  but with the retention value from `common.hcl`" beats "add a new service".
- **Attach files with `@` instead of making the agent search for them.** The
  file lands in the first request, so there is no grep-and-read detour.
- **Give it a check.** A `terragrunt validate`, a unit test, a lint command, or
  an OpenAPI diff. When the agent can verify its own work, you stop paying for
  correction rounds.
- **Keep team procedures in skills, not in every prompt.** A "new service"
  skill that describes your module layout, naming rules, and required tags
  loads only when used. The same text in `CLAUDE.md` is paid for on every
  unrelated task.

A short plan is cheap insurance for anything touching more than two or three
files. In Claude Code, use plan mode before implementation, or ask for a file
list first. A plan costs a few hundred tokens; a wrong multi-file diff costs the
implementation, the revert, and the second attempt.

For OpenCode, the built-in `plan` agent explores without editing normal project
files, and `build` is the normal coding agent. A useful split is to plan with a
stronger model and implement with a cheaper one.

## Case 3: research, planning, and architecture

This is where you should stop optimizing and buy the reasoning. A new project
layout, a data model, a security boundary, or a migration strategy can be wrong
in ways that are expensive to discover later.

Use the high end deliberately:

```text
/effort high
/effort xhigh
/effort max
```

`max` is for a hard problem you want worked through without you, such as a
security review. On ordinary tasks it tends to overthink, so do not leave it on
as a default. If only one message needs deep reasoning, put `ultrathink` in that
prompt instead of changing the session setting.

Claude Code also has `opusplan`: Opus during plan mode, Sonnet for execution.
That matches the shape of the work. Spend the strong reasoning on the plan, then
let a cheaper model carry it out.

A pattern that works well:

1. Start a research session with high effort. Ask the agent to interview you
   until the requirements are clear, then write `SPEC.md`.
2. Review and edit the spec yourself. This is the highest-leverage step.
3. Start a fresh session with medium effort and implement from the spec.
4. Use a separate reviewer, or a fresh session, to compare the result against
   the spec.

The fresh session matters. The research conversation contains dead ends and
alternatives you rejected. The implementation only needs the decisions.

## Settings that apply to all three cases

### Clear between unrelated tasks

`/clear` costs nothing and stops the next task from re-reading the previous
one. `/rename` first if you want to resume later. Use `/compact` with a focus
when you are continuing the same task and need the history summarized:

```text
/compact keep the API changes, the test commands, and the open failures
```

Compaction reads the whole conversation to summarize it, so it is itself a
large request. Prefer `/clear` when you do not need continuity.

### Change model and effort at cheap moments

The prompt cache is keyed on the request prefix, and model and effort are part
of that key. Switching either in the middle of a long conversation re-prefills
the whole history at full price. The cheap moments are the start of a session
or right after `/clear`. This does not mean never switch; it means decide the
budget before you start, not after forty turns.

### Keep the base context small

`CLAUDE.md` loads at every session start and rides along on every request. Keep
it under roughly 200 lines and limit it to what the agent cannot discover from
the code: build commands, deploy rules, misleading directories, team decisions.
Move workflow-specific instructions into skills, which load on demand.

MCP servers also add tool names and instructions. Disable the ones you are not
using, and prefer a CLI such as `gh` or `aws` when it does the same job without
a tool listing.

### Keep noisy output out of the conversation

Test output, build logs, and `git log` stay in the context for the rest of the
session. Use quiet flags and targeted commands. Put the two or three commands
you run all day in `CLAUDE.md`, with the quiet flags you would type yourself.

For commands that are still noisy, a hook can filter output before the model
sees it. This Claude Code `PreToolUse` hook keeps only the last 100 lines of a
test run:

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash",
        "hooks": [
          {
            "type": "command",
            "command": "~/.claude/hooks/filter-test-output.sh"
          }
        ]
      }
    ]
  }
}
```

```bash
#!/bin/bash
input=$(cat)
cmd=$(echo "$input" | jq -r '.tool_input.command')

pattern='^(npm test|pytest|go test)( [^;&|<>`$#\\[:cntrl:]]*)?$'
if [[ "$cmd" =~ $pattern ]]; then
  filtered_cmd="$cmd 2>&1 | tail -n 100"
  echo "$input" | jq --arg filtered "$filtered_cmd" \
    '{hookSpecificOutput: {hookEventName: "PreToolUse", updatedInput: (.tool_input + {command: $filtered})}}'
else
  echo "{}"
fi
```

Subagents are the other option: the verbose output stays in the child context
and only a summary returns. They are not free, because the child runs its own
requests, so give simple subagents a cheaper model.

### Watch work that runs while you are not typing

A scheduled loop, a goal check, or a background agent can send full-context
requests while the session is idle. Each one carries the whole conversation.
Stop loops you no longer need, and do not leave an agent team running for a
task that a single session can finish.

## A simple default policy

| Case | Claude Code | OpenCode | Reasoning | Verification |
| --- | --- | --- | --- | --- |
| Rewrite, small PR review | `haiku` or `sonnet`, `/effort low` | `#low`, `opencode run` | Minimal | You read the result |
| Terragrunt/HCL copy, new endpoint | `sonnet`, default `medium` | default variant, `build` agent | Enough to follow the pattern | `validate`, tests, lint |
| Architecture, new project | `opus`, `opusplan`, or `fable`; `/effort high` or `xhigh` | `#high` or `#max`, `plan` then `build` | Deliberate and deep | Spec review plus tests |
| One hard question in routine work | `ultrathink` in that prompt | switch variant for that run | One-off | Normal checks |

Two rules keep the table honest. First, match the model to the job, not to your
habit; leaving the strongest model as the default for everything is one of the
most common causes of surprise spend. Second, low effort does not remove the
need for review. A cheap wrong answer is still wrong.

## Caveats

- The exact model names and effort levels change. Check `/model`, `/effort`, and
  `opencode models` in your own installation.
- A lower effort level can miss edge cases. Use it where you are reviewing every
  result anyway, not for unattended work.
- Cache behavior depends on the provider and the plan. A subscription, an API
  key, and Bedrock do not have the same cache lifetime.
- Local cost figures are estimates. Measure a baseline, change one habit, and
  compare against your provider bill.

The goal is not to use fewer tokens everywhere. It is to stop spending deep
reasoning on work that is already decided, and to spend it freely on the work
that is not.

## Sources

- [Claude Code: Manage costs effectively](https://code.claude.com/docs/en/costs)
- [Claude Code: Model configuration](https://code.claude.com/docs/en/model-config)
- [Claude Code: Best practices](https://code.claude.com/docs/en/best-practices)
- [Claude: Maximizing the value of your Claude Code sessions](https://claude.com/blog/maximizing-the-value-of-your-claude-code-sessions)
- [Claude Platform: Effort](https://platform.claude.com/docs/en/build-with-claude/effort)
- [OpenCode: Models and variants](https://opencode.ai/docs/models/)
- [OpenCode: Agents](https://opencode.ai/docs/agents/)
- [OpenCode: CLI and stats](https://opencode.ai/docs/cli/)
- [OpenCode: Configuration](https://opencode.ai/docs/config/)