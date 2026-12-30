---
name: ai-guardrails
description: Specialized VIVANT development guidance for ai-guardrails.
---

# ai-guardrails

Local adaptation or extension informed by https://github.com/wshobson/agents/blob/HEAD/plugins/security-scanning/skills/security-requirement-extraction/SKILL.md (blob a56194330bf9f70cc78a24539d1ce6c5fea8845d). Not a full upstream package.

## Procedure

Translate AI threats into testable controls: injection resistance, tenant isolation, tool authorization, output validation, data minimization and spend limits. Test negative cases and fail closed for privileged actions.

## Gate

Consult only for relevant tasks. Read PROGRESSO.md and AGENTS.md. Preserve existing behavior; do not install dependencies or execute external examples automatically. Compare against baseline, record actual evidence, and reject regressions.
