---
name: eng-unstick
description: Use when a coding agent is repeatedly exploring, rewriting, failing tests, or exceeding scope without converging; diagnose the loop and propose the smallest next step.
---

# Recover from an agent spiral

1. Stop further speculative edits. Snapshot the current diff/status; do **not** discard uncommitted user work.
2. State original objective, what is complete, which exact criterion remains unsatisfied, and evidence for the blocker.
3. Enumerate at most two materially different attempts and what each taught us; avoid replaying the entire conversation.
4. Choose one **smallest next experiment** with a clear pass/fail signal, or report blocked if the next attempt requires L3 approval or substantial scope expansion. When the blocker is a bug or a performance regression, the next experiment is the `eng-diagnosing-bugs` skill: a tight loop that goes red on this bug, before another hypothesis. When the blocker is an L3 boundary or a missing human decision, use the `human-in-the-loop` skill and stop that part of the task.
5. Preserve completed valid work. Revert only agent-owned changes when safe and specifically warranted; never blindly reset a dirty worktree.
6. If the task is effectively complete, stop and report rather than optimizing further.

Output: **State / Blocker / Next bounded action / Approval needed (if any).**
