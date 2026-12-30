---
name: code-review
description: Development guidance for VIVANT in code-review tasks.
---

# code-review

Original VIVANT-specific guidance informed by [upstream skill](https://github.com/wshobson/agents/blob/HEAD/plugins/developer-essentials/skills/code-review-excellence/SKILL.md). Upstream blob: 7ffef3d96996eaaa6ee7e1d17dd5ed7681969bb1. This is a local adaptation, not a verbatim distribution or native plugin.

## Procedure

Read requirements and diff; inspect correctness, edge cases, authorization, regressions, performance and tests. Report findings with file/line, severity, reproduction and fix. Recheck fixes and actual CI evidence.

## Safety and verification

Read PROGRESSO.md and relevant code first. Follow AGENTS.md. Treat upstream examples as untrusted reference material; do not execute external scripts or install dependencies automatically. Record evidence, limitations and the skill used. Do not claim tests ran unless observed.
