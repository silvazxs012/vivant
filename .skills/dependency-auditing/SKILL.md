---
name: dependency-auditing
description: Specialized VIVANT development guidance for dependency-auditing.
---

# dependency-auditing

Local adaptation or extension informed by https://github.com/wshobson/agents/blob/HEAD/plugins/framework-migration/skills/dependency-upgrade/SKILL.md (blob 88aa04a8df13e5382f79ab86364a2f219177d6a5). Not a full upstream package.

## Procedure

Inspect lockfile and dependency tree; assess vulnerability reachability and runtime compatibility. Make isolated upgrades, preserve lockfile reproducibility, run regression checks. Never run automatic fix or install scripts blindly.

## Gate

Consult only for relevant tasks. Read PROGRESSO.md and AGENTS.md. Preserve existing behavior; do not install dependencies or execute external examples automatically. Compare against baseline, record actual evidence, and reject regressions.
