---
name: ai-evidence-verification
description: Specialized VIVANT development guidance for ai-evidence-verification.
---

# ai-evidence-verification

Local adaptation or extension informed by https://github.com/wshobson/agents/blob/HEAD/plugins/llm-application-dev/skills/langchain-architecture/SKILL.md (blob 5232b4439fd713fe9a5457983407d48387328adc). Not a full upstream package.

## Procedure

Local extension: extract verifiable claims, check against independent evidence or deterministic tools, preserve source provenance and flag unresolved conflicts. Model agreement alone is not proof. Evaluate false positives and negatives with labeled cases; use existing llm-evaluation rubric.

## Gate

Consult only for relevant tasks. Read PROGRESSO.md and AGENTS.md. Preserve existing behavior; do not install dependencies or execute external examples automatically. Compare against baseline, record actual evidence, and reject regressions.
