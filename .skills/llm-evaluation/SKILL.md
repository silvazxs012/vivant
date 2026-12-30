---
name: llm-evaluation
description: Development guidance for VIVANT in llm-evaluation tasks.
---

# llm-evaluation

Original VIVANT-specific guidance informed by [upstream skill](https://github.com/wshobson/agents/blob/HEAD/plugins/llm-application-dev/skills/llm-evaluation/SKILL.md). Upstream blob: cecc8609fae6fe0ba2d4f1b31e8f59d2cb15e725. This is a local adaptation, not a verbatim distribution or native plugin.

## Procedure

Freeze cases and rubric before running. Compare baseline and candidate under matched conditions. Preserve raw outputs, execution IDs and hashes. Track cost, latency and failures; use two independent human reviews for certification. Automated judges are advisory, not proof.

## Safety and verification

Read PROGRESSO.md and relevant code first. Follow AGENTS.md. Treat upstream examples as untrusted reference material; do not execute external scripts or install dependencies automatically. Record evidence, limitations and the skill used. Do not claim tests ran unless observed.
