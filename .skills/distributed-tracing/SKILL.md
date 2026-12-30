---
name: distributed-tracing
description: VIVANT development guidance for distributed-tracing.
---

# distributed-tracing

Local adaptation informed by https://github.com/wshobson/agents/blob/HEAD/plugins/observability-monitoring/skills/distributed-tracing/SKILL.md (upstream blob 2ae052f1f640f4302eefda0720243af477f99781). Not a complete upstream package.

## Procedure

Correlate request, execution, agent and provider spans. Measure queue time, latency, retries and token usage. Redact prompts and credentials; bound retention and overhead. Test trace propagation through parallel tasks.

## Verification

Read PROGRESSO.md and relevant code; follow AGENTS.md. Do not execute upstream scripts or add dependencies automatically. Record observed evidence, limitations and the skill used.
