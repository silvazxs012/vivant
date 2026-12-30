---
name: security-audit
description: Development guidance for VIVANT in security-audit tasks.
---

# security-audit

Original VIVANT-specific guidance informed by [upstream skill](https://github.com/wshobson/agents/blob/HEAD/plugins/security-scanning/skills/stride-analysis-patterns/SKILL.md). Upstream blob: 458a8074cda1ef9b24fa8cbbda6dc0a7498426d2. This is a local adaptation, not a verbatim distribution or native plugin.

## Procedure

Map trust boundaries and STRIDE threats. Check tenant isolation, prompt injection, tool permissions, SSRF, secrets, logging and rate limits. Require explicit authorization for external side effects. Add negative tests and record residual risks.

## Safety and verification

Read PROGRESSO.md and relevant code first. Follow AGENTS.md. Treat upstream examples as untrusted reference material; do not execute external scripts or install dependencies automatically. Record evidence, limitations and the skill used. Do not claim tests ran unless observed.
