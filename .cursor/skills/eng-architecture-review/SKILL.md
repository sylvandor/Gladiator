---
name: eng-architecture-review
description: Use when a task proposes a consequential architecture decision, the user asks to review service, persistence, API, security, or deployment boundaries, or the user asks to find deepening opportunities in the codebase.
---

# Architecture decision review

1. Read the actual requirement and current architecture. Separate facts from assumptions. Read `GLOSSARY.md` when it exists, and the decisions in `decisions/` for the area you are touching.
2. Determine whether existing patterns can satisfy the requirement without changing system boundaries. Prefer that when reasonable. The vocabulary for that judgement (module, interface, depth, seam, adapter, leverage, locality) is the `codebase-design` skill. Use it as a reference. Do not start a design session for a routine L1 change.
3. If L3 approval is needed, produce a **short decision note** (not a comprehensive RFC unless requested), using `templates/decision.md` when a durable record is justified. Otherwise report the decision inline. The note covers:
   - Decision and why it is needed.
   - Recommended design and one credible alternative.
   - Key tradeoffs: complexity, compatibility, operational burden, security, migration/rollback, reversibility.
   - Explicit approval question; exactly what work is blocked.
4. For a previously approved design, verify the implementation remains within the approved boundaries; do not ask for approval again.
5. Do not implement the unapproved boundary change. Unrelated, already-authorized work may continue.
6. The approval question uses the `human-in-the-loop` skill. A live human is asked in the session. A headless session writes `questions/<slug>.md`, mirrors it when a PR or issue already exists, and stops that part of the task.

## Deepening scan

When the user asks to scan the codebase, find architectural friction, or improve its structure, follow [improve.md](improve.md). That pass proposes candidates. It does not implement an unapproved boundary change. The HTML report is written under `architecture-reviews/` so another session can open it.

## Attribution

The decision steps are this foundation's. The deepening scan and the deep-module vocabulary are adapted from Matt Pocock's `improve-codebase-architecture` and `codebase-design` (MIT), commit `49dd158d1076134a641b33efb035946536778336`. See `licenses/NOTICE.md`.
