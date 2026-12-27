# Agent Foundation board

The owner tracks work for `sylvandor/agent-foundation` on the **Agent Foundation** board:

https://github.com/users/sylvandor/projects/5/views/1

That URL is user project #5 on the `sylvandor` account. Filing an issue is a request for work to start.

## Status

In order:

| Status | Meaning |
| --- | --- |
| Ready | Default. New issues land here. |
| In Progress | An implementer is working, including a fix round. |
| Human Task | The owner needs to do something. |
| In Review | A fresh reviewer is running on the current head. See [Watcher](#watcher). |
| Done | The pull request has merged or the issue has closed. See [Watcher](#watcher). |

Triage suggests a state and never moves a card.

## Watcher

The watcher polls every 30 minutes. It tracks each item's implementer and reviewer agents, not only cards in **Ready**. The watcher moves cards and starts those agents. The implementer opens a draft pull request and does not merge.

A posted verdict is bound to the current head only when the full SHA on its `Reviewed head:` line equals the current head SHA. A missing `Reviewed head:` line is unbound. The SHA a reviewer was launched on does not bind the verdict. That launch SHA only stops a second launch while that reviewer has not posted. Order `Review complete:` comments by their GitHub comment timestamp. Launch time is not that clock.

1. On a **Ready** item, the watcher starts an implementer and moves the card to **In Progress**.
2. When the pull request opens, the watcher moves the card to **In Review** and launches a fresh independent reviewer on that head (`policies/independent-review.md`).
3. A `Review complete: CHANGES REQUESTED` verdict from a fresh-session reviewer who is not the implementer goes back to the same implementer, and the card returns to **In Progress**, only when the full SHA on its `Reviewed head:` line equals the current head SHA and that verdict is the most recent fresh-session verdict on that head from a reviewer who is not the implementer. Each of those returns counts as one round, up to 3. The same verdict increments the count once. A missing `Reviewed head:` line is unbound, so it does not return the card and does not increment the count. A verdict whose `Reviewed head:` line names an older SHA does not return the card and does not increment the count. The implementer's own self-review does not return the card and does not increment the count, including when the full SHA on its `Reviewed head:` line equals the current head SHA. Step 4's fresh review of the new head decides.
4. On each poll, if the current head has no posted fresh-session verdict with a full SHA on its `Reviewed head:` line equal to that SHA, and no reviewer launched on that SHA is still waiting to post, the watcher moves the card to **In Review** and launches one fresh independent reviewer on that SHA (`policies/independent-review.md`). A posted verdict with a missing `Reviewed head:` line, or with a different full SHA on that line, does not count as a posted verdict bound to the current head. This covers every new head, including a push before the first review, a finished fix round, and a merge from the base. Launching that reviewer does not reset the round count in step 3.
5. A question for the owner, or work still stuck after 3 rounds, moves the card to **Human Task**.
6. The watcher marks the pull request ready for review and tells the owner only when the branch is 0 commits behind its base, the most recent fresh-session verdict from a reviewer who is not the implementer and with a full SHA on its `Reviewed head:` line equal to the current head SHA is `Review complete: APPROVE`, and either hosted checks are green on that head or the repository has no hosted CI and the reviewer's `CI:` line on that head reports a pass (policy case b). The implementer's own self-review `Review complete: APPROVE` does not count, including when the full SHA on its `Reviewed head:` line equals the current head SHA. A later push invalidates the approval, because the new head SHA no longer equals the full SHA on that verdict's `Reviewed head:` line. A later `Review complete: CHANGES REQUESTED` from a fresh-session reviewer who is not the implementer invalidates the approval only when the full SHA on its `Reviewed head:` line equals the current head SHA and that verdict is the most recent fresh-session verdict on that head from a reviewer who is not the implementer. A changes-requested verdict whose `Reviewed head:` line is missing, or names an older SHA, does not invalidate the approval and does not start a fix. In that case, the watcher still tells the owner when the current head's bound approval meets the 0-behind clause and the check clause. The implementer's own self-review `Review complete: CHANGES REQUESTED` does not invalidate the approval and does not start a fix, including when the full SHA on its `Reviewed head:` line equals the current head SHA. If the branch is behind, merge the base in and do not tell the owner. If the repository has no checks configured, the reviewer's own run of the test suite on that head passing counts as green, and the watcher tells the owner that this is the no-checks case. The owner merges. Follow the [merge gate](../policies/independent-review.md#merge-gate).
7. The watcher moves the card to **Done** when the pull request merges or the issue closes. The board's built-in workflows also move the card to **Done** in those cases.

## How to file work

Bots file only well-scoped issues with a clear brief.

1. **Open an issue** on `sylvandor/agent-foundation` with a clear brief: what is needed, where to look, and what done looks like. That issue is a request for work to start. Leave labels and Status unchanged.
2. **Triage suggests a state.** It never moves the card. When a human asks for triage and `programming/skills/triage/` is in the checkout, use that skill. It writes `triage/<id>.md` (`issue-<n>` or `pr-<n>`), suggests one category and one state, and lists the label strings for a human to apply. It does not create, apply, or change labels, and it does not close the item. [Pull request #4](https://github.com/sylvandor/agent-foundation/pull/4) adds this skill. Use the skill only when that directory is present. The pull request may still be open.
3. **Follow the [watcher](#watcher).** That section is how the watcher moves cards and starts reviewers. The implementer opens a draft pull request and does not merge.

## Auto-add

The auto-add workflow for `sylvandor/agent-foundation` uses the filter `is:issue is:open`. New issues land in **Ready**. The [watcher](#watcher) picks them up.
