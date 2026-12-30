---
name: async-programming
description: Specialized VIVANT development guidance for async-programming.
---

# async-programming

Local adaptation or extension informed by https://github.com/wshobson/agents/blob/HEAD/plugins/javascript-typescript/skills/modern-javascript-patterns/SKILL.md (blob a7739c7372c520ae6370fad2d8ee0b1a9c1a057d). Not a full upstream package.

## Procedure

Use bounded concurrency, propagate AbortSignal, release resources in finally, and distinguish independent allSettled tasks from dependent tasks. Test timeout, cancellation, race conditions and partial failures.

## Gate

Consult only for relevant tasks. Read PROGRESSO.md and AGENTS.md. Preserve existing behavior; do not install dependencies or execute external examples automatically. Compare against baseline, record actual evidence, and reject regressions.
