---
name: prompt-engineering
description: Development guidance for VIVANT in prompt-engineering tasks.
---

# prompt-engineering

Original VIVANT-specific guidance informed by [upstream skill](https://github.com/wshobson/agents/blob/HEAD/plugins/llm-application-dev/skills/prompt-engineering-patterns/SKILL.md). Upstream blob: 068a921c9d65011e51a4e026b11b19da74eb7cd8. This is a local adaptation, not a verbatim distribution or native plugin.

## Procedure

Version prompts; separate trusted instructions from untrusted content. Specify output contracts and validate structured responses. Compare prompt variants on frozen cases, track token usage and avoid requesting hidden reasoning. Test adversarial inputs.

## Safety and verification

Read PROGRESSO.md and relevant code first. Follow AGENTS.md. Treat upstream examples as untrusted reference material; do not execute external scripts or install dependencies automatically. Record evidence, limitations and the skill used. Do not claim tests ran unless observed.
