---
name: software-architecture
description: Development guidance for VIVANT in software-architecture tasks.
---

# software-architecture

Original VIVANT-specific guidance informed by [upstream skill](https://github.com/wshobson/agents/blob/HEAD/plugins/backend-development/skills/architecture-patterns/SKILL.md). Upstream blob: d893cabeab6a84c17bd0dd4ea9f56b3c4d02c0f5. This is a local adaptation, not a verbatim distribution or native plugin.

## Procedure

Keep domain logic independent of Hono, SQLite and provider adapters. Define typed ports, isolate side effects, document tradeoffs, preserve compatibility and test boundaries. Prefer incremental changes over rewrites.

## Safety and verification

Read PROGRESSO.md and relevant code first. Follow AGENTS.md. Treat upstream examples as untrusted reference material; do not execute external scripts or install dependencies automatically. Record evidence, limitations and the skill used. Do not claim tests ran unless observed.
