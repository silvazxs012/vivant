---
name: context-and-tool-engineering
description: Specialized VIVANT development guidance for context-and-tool-engineering.
---

# context-and-tool-engineering

Local adaptation or extension informed by https://github.com/wshobson/agents/blob/HEAD/plugins/llm-application-dev/skills/langchain-architecture/SKILL.md (blob 5232b4439fd713fe9a5457983407d48387328adc). Not a full upstream package.

## Procedure

Adapt state and tool patterns to existing TypeScript orchestration without adopting LangChain. Allocate context budget by task; preserve requirements and provenance when compressing. Validate tool schemas and permissions before execution; treat outputs as untrusted. Test context loss and tool failures.

## Gate

Consult only for relevant tasks. Read PROGRESSO.md and AGENTS.md. Preserve existing behavior; do not install dependencies or execute external examples automatically. Compare against baseline, record actual evidence, and reject regressions.
