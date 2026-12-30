---
name: multi-agent-orchestration
description: Development guidance for VIVANT in multi-agent-orchestration tasks.
---

# multi-agent-orchestration

Original VIVANT-specific guidance informed by [upstream skill](https://github.com/obra/superpowers/blob/HEAD/skills/dispatching-parallel-agents/SKILL.md). Upstream blob: 3fa091b348bbe0a18eaa0e17e9092c97f7005cbe. This is a local adaptation, not a verbatim distribution or native plugin.

## Procedure

Map tasks into a DAG; parallelize only independent tasks with isolated state. Define scope, inputs, output schema, budget and acceptance criteria per agent. Validate results and conflicts before synthesis; test dependency failures, cancellation and fallback.

## Safety and verification

Read PROGRESSO.md and relevant code first. Follow AGENTS.md. Treat upstream examples as untrusted reference material; do not execute external scripts or install dependencies automatically. Record evidence, limitations and the skill used. Do not claim tests ran unless observed.
