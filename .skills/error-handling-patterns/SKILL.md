---
name: error-handling-patterns
description: VIVANT development guidance for error-handling-patterns.
---

# error-handling-patterns

Local adaptation informed by https://github.com/wshobson/agents/blob/HEAD/plugins/developer-essentials/skills/error-handling-patterns/SKILL.md (upstream blob 856a064920bde207de4360afa66d8b9a39afd55f). Not a complete upstream package.

## Procedure

Classify validation, transient, authorization and permanent errors. Use typed results, bounded retries with jitter, cancellation and circuit breakers. Never retry non-idempotent effects blindly. Preserve cause and report partial failures.

## Verification

Read PROGRESSO.md and relevant code; follow AGENTS.md. Do not execute upstream scripts or add dependencies automatically. Record observed evidence, limitations and the skill used.
