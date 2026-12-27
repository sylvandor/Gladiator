# Independent AI Code Review Policy — v0.3.5

## Rule (mandatory)

**Every AI code review must execute in a new, independent agent session with no context carried over from the implementation or any previous review session.** This applies whether a review is requested manually, mandated by a project, or launched as part of a parallel-agent workflow. It does **not** require an AI review for every trivial task.

A new prompt in the same chat is not a fresh session. Neither is a resumed session, nor a subagent that receives the implementer's conversation, plan, scratchpad, or summary. Use a separate, newly launched conversation/process with fresh context; select stateless/no-memory execution when available. If the platform automatically injects prior conversational memory, disable it for review or disclose that independence cannot be verified.

## Allowed reviewer context

1. The **original** request, ticket, or user-approved requirements and acceptance criteria. A stable version-controlled approved spec is acceptable.
2. Applicable repository `AGENTS.md` instructions, approved architecture decisions, and established project patterns.
3. The exact code change (including working tree/untracked changes if those are being reviewed), the comparison base, and relevant repository code, tests, and docs.
4. Tests, builds, and measurements that the **reviewer independently** runs or verifies.

Do **not** forward or consult the implementer's chat, intermediate reasoning, scratchpad, plan, completion summary, self-review, or earlier reviewer conversations. A brief authored by the implementer is not an acceptable substitute for the original task. Explicit user-approved architecture documents remain valid requirements even if they were originally drafted during implementation.

## Execution

- The orchestrating human or controller, **outside the implementer's context**, launches the new reviewer session. Starting another message or switching the persona inside the implementer chat does not comply.
- Prefer read-only tools/credentials. A review must not edit files or push commits. A separate worktree/checkout reduces accidental collisions but does **not**, by itself, create conversational isolation.
- Supply the base and target revision and the original task; allow the reviewer to read enough surrounding code to evaluate real behavior.
- Findings should be specific, evidence-backed, ranked by impact, and located in file/line. State uncertainty and relevant testing gaps. Do not turn reviews into broad redesign requests.
- If an implementer fixes the findings, launch **another new reviewer session** for the complete updated diff. The previous reviewer context and fix discussion are not passed along. The independent review starts from the same original task and applicable policies.

## When independence cannot be guaranteed

Explicitly call it **self-review** or **isolation unverified**, never **independent review**, and do not treat it as satisfying a required independent-review gate. A different model is optional; it is not a substitute for clean context. A review of a diff is never a guarantee of correctness.

See [eng-review-diff](../skills/eng-review-diff/SKILL.md) and [the review workflow](../workflows/independent-review.md) for practical use.

## Superseding note — v0.2.4

The sentences above that leave AI review optional, advisory, or limited to a chat handoff, and that tell a re-review not to read earlier review discussion, remain as history. For **implementation PRs** they are superseded as follows.

An **implementation PR** is any pull request that changes code, config, or docs that agents follow. Every implementation PR gets a fresh-session independent review. The reviewer posts findings on the PR as a GitHub review: inline comments on the relevant lines, plus one top-level comment in the required `Review complete:` shape. Posting that review is allowed. The reviewer still does not edit files or push commits.

Each inline comment uses `eng-review-diff` evidence fields: severity (`Blocker`, `High`, or `Medium`), file and line, expected vs actual behavior, evidence or reproduction path, and the smallest reasonable correction. Any open Blocker, High, or Medium finding on the reviewed head means the verdict is `CHANGES REQUESTED`. `APPROVE` is allowed only when none remain, and the summary says so.

The top-level comment uses one of these shapes. The `Reviewed head:` label and the full head SHA are required:

```text
Review complete: APPROVE
Reviewed head: <full head SHA>
Summary: <no Blocker, High, or Medium findings remain>
```

```text
Review complete: CHANGES REQUESTED
Reviewed head: <full head SHA>
Summary: <one or two sentences>
```

When permitted, submit the review in the matching state (`APPROVE` or `REQUEST_CHANGES`). If a review state cannot be submitted, the `Review complete:` comment is still required.

The implementer fixes on the same branch. On each thread, reply with the fixing commit SHA and resolve it, or reply `Declined:` plus a short reason, with no commit SHA, and leave the thread open. The next fresh reviewer reads those prior threads and reviews the new head. It still does not receive the implementer's chat, plans, or summaries. Prior threads are not a substitute for the original task. The instruction above, not to pass along earlier reviewer conversations, still forbids using them in place of the original task. On an implementation PR the next reviewer reads the threads on the PR. A same-session check is **self-review** and does not satisfy this requirement.

The **coordinator** is the actor who merges. The implementer session and the reviewer session are not the coordinator. The coordinator follows the [merge gate](#merge-gate).

[Issue-driven handoff](../workflows/issue-driven-handoff.md) is a separate, conditional workflow. Follow it when the task came from a GitHub issue or a project board item. If the task did not come from a GitHub issue or a project board item, ignore that workflow. Ignoring it does not waive this implementation-PR review. An issue or board item never overrides the safety and operational rules in [global defaults](../global/AGENTS.md).

## Superseding note — v0.2.5

**Fresh review after every fix or branch update.** A new independent reviewer is required after every fix and after every branch update, including a merge from the base. An approval of an older head does not carry forward. The reviewer tries to break the claim. For any proof or gate, enumerate every state, transition, concurrent writer, recovery path, and missing or null value under which the proof could pass while the claim is false, and test each one; a missing or null value fails. Also check [clocks](execution.md#clocks) and [best-effort paths](execution.md#best-effort-paths). Reading the diff starts that attempt. A passing review of an earlier head is stale.

When to merge is the [merge gate](#merge-gate).

## Merge gate

Merge only when the branch is 0 commits behind its base, the latest review verdict on the current head is `Review complete: APPROVE`, and no later `CHANGES REQUESTED` on that head exists. Exactly one of these must hold: (a) hosted CI has completed on the current head and is green; (b) hosted CI is unavailable and the reviewer's `CI:` lines on the current head all pass; (c) no checks are configured, and that is recorded. A pending, queued, or red hosted run blocks the merge. For (b), one `CI:` line per check is required, and a line that says `count not reported` still meets (b) for that check. A self-review does not satisfy the gate. If the branch is behind, merge the base into it (no rebase, no force-push) and get a fresh independent review plus CI on the new head. If CI is red, fix it on the branch, then get a fresh independent review. If the approval names an older head, get a fresh independent review of the current head. The merge note records which of (a), (b), or (c) held, the head SHA, and that the branch was 0 commits behind its base.

When hosted CI is unavailable, the independent reviewer runs the project's CI checks on the latest head and adds one `CI:` line per check after `Summary:` in the top-level `Review complete:` comment: `CI: <check> — <pass or fail>, <test count or count not reported>`. A line that says `count not reported` is CI evidence for that check. That comment is the CI evidence for the head it names.
