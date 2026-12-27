# Launch an isolated AI code review

**Trigger:** A human or project workflow decides an AI code review is warranted. This document specifies *how* to perform it, not that every task must be reviewed.

1. **Finish the implementation first.** Identify the base revision and the full diff to review. Include uncommitted/untracked changes if they are part of the proposed implementation; otherwise commit them to an isolated review branch.
2. **Launch a brand-new agent conversation/process.** Do not continue the implementation session, resume an earlier review, or use a subagent that inherits chat context. Where feasible, use a read-only checkout or tools.
3. **Give the reviewer only:** (a) the original task/approved specification, (b) acceptance criteria, (c) the precise base and target changes, and (d) applicable repository instructions. Let the reviewer independently inspect other code as necessary. **Do not copy implementer summaries, rationales, plans, scratchpads, or earlier reviewer output into the prompt.**
4. **Review using `eng-review-diff`** and request only evidence-backed, actionable findings with severity and file/line locations. The reviewer does not edit files.
5. **Hand findings to an implementer**, which may use its implementation context to fix them. For AI re-review after every fix or branch update, return to step 2 with a brand-new reviewer session and the complete updated diff, **not** the previous review discussion.

## Minimal fresh-session prompt

> Use `eng-review-diff`. This is a **new, independent, read-only review session**. Review changes against BASE_REF in this repository, including the complete proposed diff, using ORIGINAL_TASK_OR_APPROVED_SPEC and its acceptance criteria. Follow project policies. Inspect relevant code independently. Try to break the claim using `policies/execution.md`. For any proof or gate, enumerate every state, transition, concurrent writer, recovery path, and missing or null value under which the proof could pass while the claim is false, and test each one; a missing or null value fails. Also check clocks and best-effort paths (`policies/execution.md`). Report only actionable defects with severity, file:line, impact, and evidence, plus relevant test gaps. Do not edit code. If this session inherited implementation or earlier review conversation, disclose that isolation is not satisfied.

Replace `BASE_REF` with a real revision, and `ORIGINAL_TASK_OR_APPROVED_SPEC` with the actual task text or a stable path/URL. **Never insert an implementer-produced summary into either field.**

## Isolation versus independent implementation

- A separate Git worktree prevents file collisions; it does **not** erase conversational history.
- Using a different LLM or provider is optional; fresh context is mandatory.
- Having the original implementation agent critique its own output may be useful, but it is **self-review** and does not satisfy this requirement.

## Superseding note — implementation PRs (v0.2.4)

The trigger above still describes how to run a review that a human requests. It is amended for implementation PRs. An **implementation PR** is any PR changing code, config, or docs that agents follow. Every implementation PR gets this fresh-session review. The reviewer posts findings on the PR rather than only handing them over in chat. Step 5's chat handoff remains for a review that is not of an implementation PR. Where this note and the older "not every task must be reviewed" wording differ, this note wins for implementation PRs.

On an implementation PR:

- Inline comments carry the `eng-review-diff` evidence fields (severity, file and line, expected vs actual behavior, evidence or reproduction path, and the smallest reasonable correction). Any open Blocker, High, or Medium finding means `CHANGES REQUESTED`. `APPROVE` is allowed only when none remain.
- The review ends with one top-level comment, either `Review complete: APPROVE` or `Review complete: CHANGES REQUESTED`, including the `Reviewed head:` label and the full head SHA, as in [independent review](../policies/independent-review.md).
- Posting that review is allowed. The reviewer still does not edit files or push commits. Read-only checkout remains the rule for the code.
- The next fresh reviewer reads the prior PR review threads and still does not receive the implementer's chat, plans, or summaries. Do not continue the previous review session. Step 5's "not the previous review discussion" still forbids copying that discussion into the prompt in place of the original task. On an implementation PR the threads stay on the PR, and the next reviewer reads them there.
- The **coordinator** (the merge actor, not the implementer or reviewer session) follows the [merge gate](../policies/independent-review.md#merge-gate).

[Issue-driven handoff](issue-driven-handoff.md) applies when the task came from a GitHub issue or a project board item. Ignore it otherwise. Ignoring it does not skip this implementation-PR review.

## Superseding note — v0.2.5

On an implementation PR, a fix or a branch update (including merging the base in) starts a new fresh-session review. The reviewer tries to break the claim using [execution](../policies/execution.md) and [eng-review-diff](../skills/eng-review-diff/SKILL.md). For any proof or gate, enumerate every state, transition, concurrent writer, recovery path, and missing or null value under which the proof could pass while the claim is false, and test each one; a missing or null value fails. Also check [clocks](../policies/execution.md#clocks) and [best-effort paths](../policies/execution.md#best-effort-paths). Merge under the [merge gate](../policies/independent-review.md#merge-gate).

## Implementation PR prompt

> Use `eng-review-diff`. This is a **new, independent review session** of an implementation PR. Review the diff against BASE_REF using ORIGINAL_TASK_OR_APPROVED_SPEC. Try to break the claim using `policies/execution.md`. For any proof or gate, enumerate every state, transition, concurrent writer, recovery path, and missing or null value under which the proof could pass while the claim is false, and test each one; a missing or null value fails. Also check clocks and best-effort paths (`policies/execution.md`). Post each finding as an inline PR comment with severity (`Blocker`, `High`, or `Medium`), file and line, expected vs actual behavior, evidence, and the smallest correction. Any open Blocker, High, or Medium finding means the verdict is CHANGES REQUESTED. End with one top-level comment in this shape: a first line `Review complete: APPROVE` or `Review complete: CHANGES REQUESTED`, a `Reviewed head:` line with the full head SHA, and a `Summary:` line. When hosted CI is unavailable, add the `CI:` lines from the merge gate in `policies/independent-review.md`. Read prior PR review threads. Do not edit code or push commits. Do not use the implementer's chat, plan, or summary. If this session is not fresh, label it self-review.

Replace `BASE_REF` and `ORIGINAL_TASK_OR_APPROVED_SPEC` as in the prompt above. **Never insert an implementer-produced summary into either field.**
