---
name: eng-review-diff
description: Independently review a code diff in a brand-new isolated agent session against the original task, on separate Standards and Spec axes; find actionable defects without inheriting implementer context or editing code.
---
# Independent code review — fresh session mandatory

**Precondition: this skill MUST be invoked in a new agent session with a clean context.** Do not run it in the implementation conversation, a resumed thread, or a subagent that inherits the implementer's context. Opening a new prompt inside the existing session is **not** sufficient. If you cannot confirm a fresh session, label the result **self-review (not independent)** and do not present it as independent approval.

## Allowed review inputs

- Original user request or versioned, user-approved task specification and acceptance criteria (not the implementer's restatement).
- Relevant repository instructions, approved architecture decisions, and existing tests.
- Repository code and the exact diff being reviewed, with its base and head/working-tree state specified. Inspect additional code only as needed to understand behavior.
- Tests and tool output gathered **independently by the reviewer**.

**Do not provide or consult:** implementation chat history, agent plans or scratchpads, intermediate reasoning, implementation summaries, the implementing agent's claim of correctness, or previous reviewer conversations. Do not substitute a filtered summary of that context. Approved design documents committed to the repository are allowed as normal project requirements.

**Superseding note (v0.2.4):** on an implementation PR, the next fresh reviewer reads the prior PR review threads (findings, fixing commit SHAs, and decline reasons). Those threads are not a substitute for the original task, and they are not the implementer's chat.

## Review procedure

1. Confirm that this is a **new, independent session**. Establish the original task, criteria, and change range; disclose if any are unavailable.
2. Read the change and enough surrounding code to understand the behavioral impact. Review it on two axes, separately, and do not let one axis delete or rerank the other. Try to break the claim using the evidence checks below and [execution](../../policies/execution.md).
3. Report **only actionable findings**, most severe first, each with severity, file/line, expected vs actual behavior, evidence or reproduction path, and the smallest reasonable correction. On an implementation PR (any PR changing code, config, or docs that agents follow), post each finding as an inline GitHub review comment with those evidence fields. Chat output alone does not count. Any open Blocker, High, or Medium finding means the verdict is `CHANGES REQUESTED`. End with one top-level comment that starts `Review complete: APPROVE` or `Review complete: CHANGES REQUESTED` and includes the `Reviewed head:` label and the full head SHA, as in [independent review](../../policies/independent-review.md). When hosted CI is unavailable, add the `CI:` lines the [merge gate](../../policies/independent-review.md#merge-gate) describes. Before that verdict, include the two axis reports from the next section. A judgement-call smell does not, by itself, make the verdict `CHANGES REQUESTED`.
4. Avoid aesthetic rewrites, speculative design advice, new feature requests, and duplicating routine linter output. State relevant test gaps and the limitations of your review.
5. **Review only; do not modify code** unless the user separately authorizes a fixing task (which must be executed outside the independent review session).
6. If fixes are made, or the branch is updated (including a merge from the base), **re-review in yet another fresh session** using the original requirements and the updated complete diff. Never continue this review conversation as the independent follow-up. On an implementation PR, that new session reads the prior PR review threads. An approval of an older head does not carry forward.

## Two axes

A change can pass one axis and fail the other. Code that follows every standard but implements the wrong thing fails **Spec**. Code that does what was asked but breaks a documented convention fails **Standards**. Report them under separate headings. Do not merge them into one ranked list, and do not pick a winner across axes.

The fixed point is the base revision this session was given. Confirm it resolves and the diff is non-empty before reviewing. If the base is missing, say so and review the diff you were given. Do not stop the review to ask for a spec.

Finish the Standards report before you start the Spec report, so one axis cannot talk the other out of a finding. Run the two axes as parallel subagents only when each subagent is a fresh context that receives only its pasted brief (the diff, and either the standards list or the spec). If you cannot verify that, keep both axes in this fresh session. Never start them from the implementer's session.

### Standards

Search the repo for every file that documents how code should be written. When `CODING_STANDARDS.md` or `CONTRIBUTING.md` exists, it is on the list. Also include an existing project standards doc the repo already treats as binding.

On top of those files, apply the smell baseline in [standards.md](standards.md). Two rules bind it:

- **The repo overrides.** A documented repo standard wins. Where it endorses something the baseline would flag, suppress the smell.
- **Always a judgement call.** Each smell is a labelled heuristic, never a hard violation on its own. Skip anything tooling already enforces.

A documented-standard breach that changes correctness, safety, or the evidence rules in [execution](../../policies/execution.md) is an actionable finding with severity. A baseline smell that is only aesthetic stays in the Standards report and stays out of the verdict. Do not request a speculative redesign.

### Spec

The spec, in this order:

1. The original user request or the approved acceptance criteria this session was given. This is the spec when nothing else exists.
2. An issue referenced from the commits (`#123`, `Closes #45`), read from the tracker.
3. A path the user passed in.
4. A spec under `specs/`, `docs/`, or `.scratch/` that matches the branch or the feature.

Report: requirements the spec asked for that are missing or partial; behavior in the diff that was not asked for; requirements that look implemented but look wrong. Quote the spec line. A missing requirement or a wrong behavior is an actionable finding with severity. Scope that the task did not authorize is a finding. If no spec material was provided at all, write `no spec available` under Spec and continue with Standards.

## Break the claim

Attempt to falsify the change. Apply [execution](../../policies/execution.md):

1. **Proof and gates.** For any proof or gate, enumerate every state, transition, concurrent writer, recovery path, and missing or null value under which the proof could pass while the claim is false, and test each one; a missing or null value fails.
2. **Clocks.** Each fact uses one clock source. A test that patches timestamps or other data to force a pass is a finding. A date-dependent test that does not pin its own date, weekday, and timezone is a finding.
3. **Best-effort paths.** A catch-and-continue path with no signal is a finding. Logs that include exception text or connection strings are a finding. The allowed signal is the error class and a stable code (e.g. SQLSTATE).
4. **Freshness.** This session reviews the current head only. A fix or a branch update needs a new independent session.

Severity guide: **Blocker** (data loss, security, broken core requirement), **High** (credible regression), **Medium** (material localized defect). If there are no findings, explicitly say so; don't equate no findings with proven correctness.

See [independent review](../../policies/independent-review.md) and [execution](../../policies/execution.md). [Global defaults](../../global/AGENTS.md) repeat the fresh-session rule and mirror the [merge gate](../../policies/independent-review.md#merge-gate).

## Attribution

The two-axis split and the standards-file discovery are adapted from Matt Pocock's `code-review` (MIT), commit `49dd158d1076134a641b33efb035946536778336`. See `licenses/NOTICE.md`. The fresh-session rule, the evidence fields, and the `Review complete:` verdict are this foundation's and win where the source differs. The source's 400-word cap and its default of same-session subagents are not used.
