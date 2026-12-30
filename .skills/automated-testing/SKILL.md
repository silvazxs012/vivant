---
name: automated-testing
description: Development guidance for VIVANT in automated-testing tasks.
---

# automated-testing

Original VIVANT-specific guidance informed by [upstream skill](https://github.com/obra/superpowers/blob/HEAD/skills/test-driven-development/SKILL.md). Upstream blob: 46838cc9e893c06259e3bdad0fc2425b36242f15. This is a local adaptation, not a verbatim distribution or native plugin.

## Procedure

Use existing node:test/tsx suite. Reproduce failure with a focused test, implement minimal fix, rerun targeted and full checks. Preserve existing code; never delete user work. Distinguish mocks from live integrations and report unrun checks.

## Safety and verification

Read PROGRESSO.md and relevant code first. Follow AGENTS.md. Treat upstream examples as untrusted reference material; do not execute external scripts or install dependencies automatically. Record evidence, limitations and the skill used. Do not claim tests ran unless observed.
