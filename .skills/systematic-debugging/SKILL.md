---
name: systematic-debugging
description: VIVANT development guidance for systematic-debugging.
---

# systematic-debugging

Local adaptation informed by https://github.com/obra/superpowers/blob/HEAD/skills/systematic-debugging/SKILL.md (upstream blob 49ac00f03e8d6cd4e5bcc231baab562530e0841d). Not a complete upstream package.

## Procedure

Reproduce the symptom; collect sanitized logs, exact inputs and recent changes. Trace the failure across provider, orchestrator and storage boundaries. Form one falsifiable hypothesis, test it, fix the root cause and add a regression test.

## Verification

Read PROGRESSO.md and relevant code; follow AGENTS.md. Do not execute upstream scripts or add dependencies automatically. Record observed evidence, limitations and the skill used.
