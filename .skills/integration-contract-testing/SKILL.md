---
name: integration-contract-testing
description: Specialized VIVANT development guidance for integration-contract-testing.
---

# integration-contract-testing

Local adaptation or extension informed by https://github.com/wshobson/agents/blob/HEAD/plugins/javascript-typescript/skills/javascript-testing-patterns/SKILL.md (blob 9102d72c46491ba9b36886fc10603e4583e524d9). Not a full upstream package.

## Procedure

Use existing node:test/tsx infrastructure. Validate provider request/response contracts, streaming, malformed payloads, rate limits, auth errors and fallback with fixtures. Separate live opt-in tests from mocks; no paid calls without approval.

## Gate

Consult only for relevant tasks. Read PROGRESSO.md and AGENTS.md. Preserve existing behavior; do not install dependencies or execute external examples automatically. Compare against baseline, record actual evidence, and reject regressions.
