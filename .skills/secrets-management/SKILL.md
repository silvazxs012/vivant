---
name: secrets-management
description: VIVANT development guidance for secrets-management.
---

# secrets-management

Local adaptation informed by https://github.com/wshobson/agents/blob/HEAD/plugins/cicd-automation/skills/secrets-management/SKILL.md (upstream blob c00863fdcda03aa8c7e7aef73ca12fff1d193d89). Not a complete upstream package.

## Procedure

Keep credentials in approved environment or secret stores. Redact logs, restrict scopes, separate environments and document rotation. Never commit secrets or execute example credential commands; obtain approval before changing credentials.

## Verification

Read PROGRESSO.md and relevant code; follow AGENTS.md. Do not execute upstream scripts or add dependencies automatically. Record observed evidence, limitations and the skill used.
