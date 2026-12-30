---
name: adaptive-model-routing
description: Specialized VIVANT development guidance for adaptive-model-routing.
---

# adaptive-model-routing

Local adaptation or extension informed by https://github.com/wshobson/agents/blob/HEAD/plugins/llm-application-dev/skills/langchain-architecture/SKILL.md (blob 5232b4439fd713fe9a5457983407d48387328adc). Not a full upstream package.

## Procedure

Local extension: route using measured task-specific quality, supported capabilities, availability, latency and actual cost. Compare against single-model baseline; escalate only when justified. Bound spend and fallback, avoid unsupported parameters, track uncertainty and regressions.

## Gate

Consult only for relevant tasks. Read PROGRESSO.md and AGENTS.md. Preserve existing behavior; do not install dependencies or execute external examples automatically. Compare against baseline, record actual evidence, and reject regressions.
