---
name: hybrid-search-implementation
description: VIVANT development guidance for hybrid-search-implementation.
---

# hybrid-search-implementation

Local adaptation informed by https://github.com/wshobson/agents/blob/HEAD/plugins/llm-application-dev/skills/hybrid-search-implementation/SKILL.md (upstream blob b83323b2561bd62be3d1eb9c93b2531ff11dc14e). Not a complete upstream package.

## Procedure

Compare lexical and semantic retrieval on labeled queries; enforce authorization before ranking. Fuse ranks, deduplicate and preserve provenance. Measure recall, precision, latency and cost before adopting paid embeddings or rerankers.

## Verification

Read PROGRESSO.md and relevant code; follow AGENTS.md. Do not execute upstream scripts or add dependencies automatically. Record observed evidence, limitations and the skill used.
