# Parallel development without collision

Start with **two independent implementers and one reviewer**, not a multi-agent management framework.

## Appropriate for parallel work
- Independent tasks with separate output areas and clearly testable contracts.
- Bugs isolated from feature implementation.
- Independent review of a completed diff.

## Avoid concurrent work on
- The same files or closely coupled interfaces, simultaneous schema migrations, shared dev databases, production resources, or a dependency graph that has not yet stabilized.

## Plan shared files before launch

Before opening parallel branches, choose the merge order and pre-assign migration numbers and any other shared files (schema migrations, lockfiles, generated indexes). Unassigned migration numbers and shared files stay on the avoid list above.

Update a branch by merging the base branch into it. Do not rebase that branch and do not force-push. Resolve conflicts in that merge before the fresh review. A merge from the base is a branch update: the previous approval does not carry forward, and a new independent reviewer reviews the new head (`policies/independent-review.md`).

## Example — separate worktrees

From a clean Git repository (replace paths and branch names):

```bash
cd ~/code/hermes
git status --short    # inspect current work before creating branches
git worktree add -b agent/feature-a ../hermes-feature-a HEAD
git worktree add -b agent/bug-b ../hermes-bug-b HEAD
git worktree list
```

Open a separate Codex/Pi/Cursor agent session in each worktree; give each a distinct task contract. **Do not let multiple agents edit the same working tree.**

After each finishes:
1. **Start a brand-new, read-only reviewer session** (not the implementer thread or a context-inheriting subagent). Give it the original task/acceptance criteria, the base-to-head diff, and repository policies only. Run `eng-review-diff` there; never hand over implementation chat, plans, or summaries. After any fix or branch update, re-review in another new session. When the diff is an implementation PR, that reviewer posts findings on the PR and the next reviewer reads those threads (`policies/independent-review.md`). Posting the review does not authorize edits or commits.
2. Merge the base into the branch (no rebase, no force-push) and resolve conflicts before the fresh review. Get a new independent review of that head. Integrate that head only when the new review's verdict is `Review complete: APPROVE` on that head. Any later conflict resolution is a new head and needs another review before integration.
3. Remove a worktree only after its branch is safely merged or preserved. Never force-remove uncommitted work automatically.

```bash
git worktree remove ../hermes-feature-a
```

Parallelism is useful only when the work is separable; review quality and integration risk matter more than agent count.

## Implementing a spec as a task graph

**Applies when** a spec and its tickets already exist (`workflows/issue-driven-handoff.md`, parts 2 and 3) and the user asked to implement them. **Ignore this section otherwise.** One ticket with a clear contract is `eng-implement`, in one worktree. This section is for a graph of tickets.

The tickets are a **task graph**, not a list of steps. The **frontier** is the tickets whose blockers are all done. There is always a frontier until the graph is finished.

The collision rules, the no-rebase rule, the fresh-session rule, and the coordinator rule above apply to every branch in this graph. The fresh-session review and the [merge gate](../policies/independent-review.md#merge-gate) apply when a branch merges to the default branch. Assembling a ticket branch into the integration branch is not that merge. In particular:

- Do not put two agents in the same working tree.
- Do not run concurrent work on the same files, coupled interfaces, or unassigned migrations. Pre-assign migration numbers and shared files, and choose the merge order, before launch.
- Update a branch by merging the integration branch into it. Do not rebase. Do not force-push. Do not reset a ticket branch onto the integration branch.
- The implementer does not review or approve the result. `eng-review-diff` runs in a fresh session. A branch update, including a merge from the integration branch or the default branch, needs a new review before that head merges to the default branch.
- The coordinator merges to the default branch under the [merge gate](../policies/independent-review.md#merge-gate). An implementer session is not the coordinator.

### Steps

1. Read the spec and the tickets. Communicate with pointers to those files, the decisions, and the commits. Do not paste them into every prompt.

2. Exploration notes, if a ticket needs them, go in `specs/<slug>/notes/` so the next session can read them. Do not put the only copy outside the repo.

3. Create the integration branch from the default branch. Each ticket gets its own worktree and its own branch, cut from the integration branch. Confirm the worktree is based on the integration branch before editing.

4. Each implementer uses `eng-tdd` for behavior changes and `eng-implement` for the shape of the task. Before reporting done, merge the integration branch into the ticket branch and resolve conflicts there.

5. Merging a finished ticket branch into the integration branch is assembly, not the merge to the default branch. Do it only for a ticket whose files were pre-assigned and whose tests for that slice pass. A conflict means the split was wrong: stop that pair and rescope, do not keep both editors.

6. When the frontier moves, start the newly unblocked tickets. Cap concurrency at what the file split actually allows. Two implementers is the default. Add a third only when the files are genuinely separate.

7. When a draft PR is how this repo reviews the integration branch, open it as a draft after the first commit ahead of the default branch, using `eng-pr`. Include `Closes #N` when part 1 of the handoff workflow applies. Do not mark the draft ready, and do not merge it.

8. When every ticket is on the integration branch, stop. A fresh session reviews that head with `eng-review-diff`. Fixes happen in an implementer session, on the same branch. Each fix or branch update gets another fresh review. The coordinator merges only when the [merge gate](../policies/independent-review.md#merge-gate) passes.

9. Remove a worktree only after its branch is merged or deliberately preserved. Never force-remove uncommitted work.

Opening the PR, marking it ready, and merging are three different acts. This section allows the first, as a draft. The second and third belong to the coordinator.

## Attribution

The task-graph, frontier, and per-ticket worktree are adapted from Matt Pocock's `implement-spec` (MIT), commit `49dd158d1076134a641b33efb035946536778336`. See `licenses/NOTICE.md`. The no-rebase rule, the fresh-session review, and the coordinator merge are this foundation's and replace that skill's in-session review and its "mark the PR ready" step.
