---
name: github-actions-templates
description: VIVANT development guidance for github-actions-templates.
---

# github-actions-templates

Local adaptation informed by https://github.com/wshobson/agents/blob/HEAD/plugins/cicd-automation/skills/github-actions-templates/SKILL.md (upstream blob 5ac7daca99df001d1ac400df67ce80b092f952b1). Not a complete upstream package.

## Procedure

Inspect existing workflows and lockfile. Use least privilege, pinned trusted actions, npm ci where supported, test/check/build gates and explicit timeouts. Never expose secrets to untrusted PRs; verify actual workflow results.

## Verification

Read PROGRESSO.md and relevant code; follow AGENTS.md. Do not execute upstream scripts or add dependencies automatically. Record observed evidence, limitations and the skill used.
