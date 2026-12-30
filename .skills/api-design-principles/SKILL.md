---
name: api-design-principles
description: VIVANT development guidance for api-design-principles.
---

# api-design-principles

Local adaptation informed by https://github.com/wshobson/agents/blob/HEAD/plugins/backend-development/skills/api-design-principles/SKILL.md (upstream blob e914fb423af914a6213a72ea537df179a7768233). Not a complete upstream package.

## Procedure

Define typed request/response contracts, validation, authorization, consistent errors, pagination and idempotency where needed. Preserve existing Hono routes and compatibility. Test malformed inputs and cross-tenant access.

## Verification

Read PROGRESSO.md and relevant code; follow AGENTS.md. Do not execute upstream scripts or add dependencies automatically. Record observed evidence, limitations and the skill used.
