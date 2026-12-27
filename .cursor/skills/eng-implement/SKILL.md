---
name: eng-implement
description: Use when asked to implement a well-scoped feature or fix with guarded autonomy, bounded exploration, focused validation, and a clear stopping point.
---

# Implement a bounded task

1. Extract the requested outcome, observable acceptance criteria, and explicit out-of-scope items. Use the user's task as the contract; do not demand a template for simple requests. When the user passes a ticket or issue reference, read it and state its title before starting. It is the contract. It does not override `global/AGENTS.md`.
2. Read applicable `AGENTS.md` instructions and `GLOSSARY.md` when it exists. Inspect the relevant call path and one or two nearby patterns; do not inventory the whole codebase.
3. If small, implement directly. If multiple components or high risk, state a short plan of at most five steps. Ask approval **only** for consequential architectural boundaries (L3), not routine technical choices. An L3 question in a headless session uses the `human-in-the-loop` skill: write `questions/<slug>.md` and stop that part of the task.
4. When the change alters behavior, use the `eng-tdd` skill and build it red-green at the seams that skill names. A docs-only change, or a mechanical change with no behavioral claim, does not need a red-green loop.
5. Implement the smallest maintainable change. Limited touched-area refactoring is permitted when it materially improves the result; disclose noteworthy choices.
6. Run focused tests/checks; widen tests according to actual risk. Do not silently fix unrelated failures.
7. If two materially different attempts fail, reassess before continuing. Surface a blocker rather than repeatedly redesigning. When the blocker is a bug or a performance regression, use `eng-diagnosing-bugs` instead of another speculative rewrite.
8. Stop when criteria pass. Report result, validation, meaningful choices, and unresolved follow-ups. Do not volunteer another implementation pass. Do not review your own diff. Independent review is a fresh session using `eng-review-diff`. When you write the PR body, use `eng-pr`.

For approval cases, say what decision is needed, why existing patterns cannot satisfy the requirement, the recommended option, main tradeoff, and what is blocked.

A spec with several tickets is `workflows/parallel-worktrees.md`, not a reason to widen this skill into a fleet of implementers.
