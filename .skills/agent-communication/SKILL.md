---
name: agent-communication
description: Specialized VIVANT development guidance for agent-communication.
---

# agent-communication

Local adaptation or extension informed by https://github.com/wshobson/agents/blob/HEAD/plugins/agent-teams/skills/team-communication-protocols/SKILL.md (blob 3616a5ca6f935e900d0ac1ad6a82c96021c6d9fb). Not a full upstream package.

## Procedure

Use typed messages with task ID, provenance, status, evidence and unresolved conflicts. Share only necessary context; avoid broadcasts and circular delegation. Require independent audit of disputed conclusions.

## Gate

Consult only for relevant tasks. Read PROGRESSO.md and AGENTS.md. Preserve existing behavior; do not install dependencies or execute external examples automatically. Compare against baseline, record actual evidence, and reject regressions.
