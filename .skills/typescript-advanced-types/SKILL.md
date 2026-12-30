---
name: typescript-advanced-types
description: VIVANT development guidance for typescript-advanced-types.
---

# typescript-advanced-types

Local adaptation informed by https://github.com/wshobson/agents/blob/HEAD/plugins/javascript-typescript/skills/typescript-advanced-types/SKILL.md (upstream blob cd33c7af985cae6311454d88c2e5e5c377b877c4). Not a complete upstream package.

## Procedure

Use discriminated unions for agent and provider states, constrained generics and exhaustive checks. Validate unknown external data at runtime. Prefer readable types over clever abstractions; add compile-time and runtime regression checks.

## Verification

Read PROGRESSO.md and relevant code; follow AGENTS.md. Do not execute upstream scripts or add dependencies automatically. Record observed evidence, limitations and the skill used.
