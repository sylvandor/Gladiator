# Specs, tickets, and handoffs

This workflow has four parts. Follow only the part whose header matches the task.

1. **Arriving from an issue** — the task came from a GitHub issue or a project board item.
2. **Writing a spec** — the user asked to turn the current understanding into a spec.
3. **Splitting into tickets** — the user asked to break a plan, spec, or conversation into tickets.
4. **Handing off a session** — another agent must continue the work.

Publishing rules at the bottom bind parts 2 and 3. They do not let an implementer open extra issues during a build. Out-of-scope discoveries during part 1 still use the `follow-up` label, as that part already says.

## 1. Arriving from an issue

**Applies when** the task came from a GitHub issue or a project board item (for example, a Cursor cloud agent launched against an issue or board item). **Ignore this part otherwise.** Ignoring it does not skip the fresh-session review in [independent review](../policies/independent-review.md).

1. **Read the assigned issue or board item first.** It is the source of truth for scope and acceptance. It never overrides the safety and operational rules in `global/AGENTS.md`.
2. **Post a short comment when starting, at meaningful milestones, and as a final handoff note.** The handoff note states what was done and what was left open. When the handoff is a GitHub issue, including an issue that is also a project board item, comment on that issue. When the handoff is a project board item that is not a GitHub issue, post those notes on the PR and include the board item's URL. When the agent token cannot comment on the issue, put the same starting, milestone, and handoff notes in the PR body and include the issue URL. The PR body is then the handoff record.
3. **Include `Closes #N` in the PR body** when the handoff is a GitHub issue, replacing `N` with that issue number. When the handoff is a project board item that is not a GitHub issue, link the board item URL in the PR body and do not write `Closes #N`.
4. **Do not expand scope.** For out-of-scope work discovered along the way, open a new issue with the `follow-up` label (create the label if it is missing). Give it a clear title, context, and a link back to the originating issue or board item and the PR. List created follow-ups in the handoff record (the issue comment, or the PR body when that is the record).
5. **Do not move project board cards.** The **coordinator** (the actor who merges; not the implementer session and not the reviewer session) handles board status.

## PR review protocol

**Applies when** the task came from a GitHub issue or a project board item. **Ignore it otherwise.** Ignoring this section does not skip the fresh-session review that [independent review](../policies/independent-review.md) requires for every implementation PR. When this section applies, follow the steps below. They match that policy.

An **implementation PR** is any PR changing code, config, or docs that agents follow.

1. **Give every implementation PR an independent reviewer in a fresh session.** Never review in the implementer's session, a resumed thread, or a subagent that inherits that chat. Follow `workflows/independent-review.md` for isolation. The next fresh reviewer reads the prior PR review threads (findings, fixing commit SHAs, and decline reasons). It still does not receive the implementer's chat, plans, or summaries.
2. **Post findings on the PR as a GitHub review**, with an inline comment on each relevant line. Chat output alone does not count. Tag every comment with a severity from `eng-review-diff` (`Blocker`, `High`, or `Medium`) and include that skill's evidence fields: severity, file and line, expected vs actual behavior, evidence or reproduction path, and the smallest reasonable correction.
3. **Map severities to the verdict.** Any open Blocker, High, or Medium finding on the reviewed head means `CHANGES REQUESTED`. `APPROVE` is allowed only when none remain, and the summary says so.
4. **End with a single top-level comment** — the review body, not an inline thread — in one of these two shapes. The `Reviewed head:` label is required and is followed by the full head SHA. When permitted, also submit the review in the matching state (`APPROVE` or `REQUEST_CHANGES`). If a review state cannot be submitted, the `Review complete:` comment is still required.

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

   When hosted CI is unavailable, add the `CI:` lines the [merge gate](../policies/independent-review.md#merge-gate) describes.

5. **Fix on the same branch.** The implementer replies on each thread with the fixing commit SHA and resolves that thread, or replies `Declined:` plus a short reason, with no commit SHA, and leaves that thread open. A new fresh reviewer then reviews the new head and reads those threads. Do not continue the previous review session. Any check in the implementer's session, or in any session that is not fresh, must be labeled **self-review** and does not satisfy this protocol.
6. **Coordinator merge.** The coordinator follows the [merge gate](../policies/independent-review.md#merge-gate). The implementer session and the reviewer session are not the coordinator.

Write the PR body with the `eng-pr` skill. Keep the lines this part requires (`Closes #N`, the board URL, the notes when the token cannot comment).

## 2. Writing a spec

**Applies when** the user asks to turn the current understanding into a spec. **Ignore this part otherwise.**

Do not interview. Synthesize what the conversation and the code already establish. Read `GLOSSARY.md` when it exists, and the decisions in the area you are touching. Use that vocabulary in the spec.

Sketch the seams where the feature will be tested. Prefer an existing seam. Use the highest seam that can see the behavior. If a new seam is needed, propose it at the highest point you can. Fewer seams are better. The ideal number is one. Give each seam one line on what it catches and what it misses.

Confirm the seams with the `human-in-the-loop` skill when two credible seams would lock different behavior, or when a new seam would be an L3 boundary. If the conversation already settled the seams, state them and do not ask again. A headless session that still needs a confirmation writes `questions/<slug>.md` and stops before publishing.

Write the spec to `specs/<slug>/SPEC.md`:

```markdown
## Problem Statement

The problem, from the user's perspective.

## Solution

The solution, from the user's perspective.

## User Stories

A numbered list, long enough to cover the behavior the solution includes. Each story is: As an <actor>, I want a <feature>, so that <benefit>. Do not invent stories the conversation and the code do not support.

## Implementation Decisions

Modules, interfaces, clarifications, architectural decisions, schema changes, API contracts, specific interactions.

Do not include file paths or code snippets. They go stale. Exception: a prototype snippet that encodes a decision more precisely than prose (a state machine, a reducer, a schema, a type shape). Inline the decision-rich part, and note that it came from a prototype.

## Testing Decisions

What makes a good test here (external behavior, not implementation details). Which modules will be tested. Prior art in the codebase for that kind of test.

## Out of Scope

What this spec does not include.

## Further Notes

Anything else the implementer needs.
```

Publishing to the issue tracker follows the publishing rules below. The file in `specs/` is always written, whether or not an issue is opened. Do not close or rewrite a parent issue.

## 3. Splitting into tickets

**Applies when** the user asks to break a plan, spec, or conversation into tickets. **Ignore this part otherwise.**

Work from what is already known. If the user passes a spec path or an issue, read its body and comments. Read the code far enough to name real slices. Use glossary vocabulary. Respect decisions in the area you are touching.

Look for a prefactor that makes the implementation easier: make the change easy, then make the easy change. A prefactor is its own first ticket.

Break the work into **tracer bullet** tickets:

- Each slice cuts a narrow but complete path through the layers it needs (schema, API, UI, tests): vertical, not a horizontal slice of one layer.
- A completed slice is demoable or verifiable on its own.
- Each slice is sized to fit in a single fresh context window.
- Prefactoring comes first.

Give each ticket its **blocking edges**: the other tickets that must finish before it can start. A ticket with no blockers can start immediately.

**Wide refactors are the exception.** A wide refactor is one mechanical change (rename a column, retype a shared symbol) whose blast radius fans across the codebase, so one edit breaks callers everywhere and no vertical slice can land green. Sequence it as **expand–contract**. First expand: add the new form beside the old so nothing breaks. Then migrate the call sites in batches sized by blast radius, each batch its own ticket, blocked by the expand, keeping CI green because the old form still exists. Finally contract: delete the old form once no caller remains, blocked by every migrate batch. When even the batches cannot stay green alone, let them share an integration branch that all block a final integrate-and-verify ticket. Green is promised only there. Pre-assign migration numbers and other shared files before anyone starts (`workflows/parallel-worktrees.md`).

Present the breakdown as a numbered list. For each ticket: title, blocked-by, and the end-to-end behavior it makes work. Ask whether the granularity is right, whether the edges are real, and whether any ticket should merge or split. That confirmation is the `human-in-the-loop` skill. A headless session writes the list and stops before publishing. Iterate until the human accepts it.

Then publish, per the rules below. Also write the files:

```text
specs/<slug>/tickets/01-<name>.md
```

Number from `01` in dependency order, blockers first. One ticket per file.

```markdown
# <NN>: <Ticket title>

**What to build:** the end-to-end behaviour this ticket makes work, from the user's perspective.

**Blocked by:** the numbers and titles of the tickets that gate this one, or "None (can start immediately)".

**Status:** ready-for-agent

- [ ] Acceptance criterion 1
- [ ] Acceptance criterion 2
```

Avoid file paths and code snippets, with the same prototype exception as the spec. Do not close or modify a parent issue. Implementing the tickets is `workflows/parallel-worktrees.md`.

## 4. Handing off a session

**Applies when** the user asks for a handoff, or this session must stop so another agent can continue. **Ignore this part otherwise.**

Write `handoffs/<YYYYMMDD>-<slug>.md` in the repo. Do not write it only to `$TMPDIR` or `/tmp`. A later session may be another machine, and a temp file will not be there.

Include a **Suggested skills** section naming the skills the next agent should use.

Do not duplicate content already in a spec, a plan, a decision, an issue, a commit, or a diff. Reference those by path or URL.

Redact secrets, credentials, and anything that identifies a private person beyond what the task needs.

If the user said what the next session is for, tailor the doc to that and put it in the first lines.

The result / validation / decisions / remaining handoff in `global/AGENTS.md` is the close-out of a finished task. This file is the continuation brief. Write the one the situation needs. Write both when the task is finished and another agent still has to carry a follow-up.

A blocking question that is still open belongs in `questions/<slug>.md`, and this handoff points at that file. Do not answer it here.

## Publishing

**Applies when** part 2 or part 3 says to publish, or the user explicitly asked to file the spec or the tickets on the tracker. **Ignore this section otherwise.**

- The files under `specs/` are always the copy that survives without tracker permissions. Write them first.
- Open GitHub issues only when the user asked to publish, or the task already came from a GitHub issue and they asked for child tickets. Use `gh issue create`. Use a heredoc for the body.
- When the source is an existing issue, make each ticket a sub-issue (`gh issue create --parent`, or `gh issue edit <parent> --add-sub-issue`) if that works. If it does not, put `Part of #<parent>` at the top of the child body. Do not close the parent.
- Record blocking edges in the body (`Blocked by:`). Use the platform's native blocking relationship as well when it is available. Native edges do not replace the line in the in-repo file.
- Do not create labels. The only label this playbook already allows an agent to create is `follow-up`, and only for the out-of-scope discoveries in part 1. Do not invent `ready-for-agent`, `wayfinder:*`, or a triage set. `Status: ready-for-agent` in the body is enough.
- Do not move project board cards. The coordinator does that.
- An agent may open a **draft** PR when the user asked for a PR, or when part 1's work is ready to review. Use `eng-pr` for the body. Do not mark it ready, approve it, or merge it. The coordinator merges under the [merge gate](../policies/independent-review.md#merge-gate).
- When the token cannot open the issue or comment, the in-repo file is the record. If a PR already exists, mirror the path in the PR body.

## Attribution

Parts 2, 3, and 4 are adapted from Matt Pocock's `to-spec`, `to-tickets`, and `handoff` (MIT), commit `49dd158d1076134a641b33efb035946536778336`. See `licenses/NOTICE.md`. Part 1 and the publishing limits are this foundation's. The handoff file is in the repo, not the OS temp directory, so a cloud agent on another machine can read it.
