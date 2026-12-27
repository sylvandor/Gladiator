---
name: fleet-review
description: Weekly read-only review of the fleet against the fleet rules. You invoke this; the agent does not run it on its own.
disable-model-invocation: true
---

# Fleet review — v1.9

Review the fleet once a week. Read only. Change no file, message no bot, and do not edit the memory vault. Propose. A human applies a proposal.

The canonical rules are `shared/fleet-rules.md` in this repo. The agent-memory vault mirrors that file and is not a second source of truth.

## 1. Gather

The window is everything since the previous review. When there is no previous review, use the last seven days.

Read these sources:

- Voice-call transcripts for every in-scope bot, including a quiet week. The per-bot voice-calls folder in the vault is the usual place. A week with no calls still says that.
- `shared/fleet-rules.md` here, the vault mirror of that file, and shared memory in the vault. Flag a rule that is in one of those and missing from another.
- GitHub activity for the repositories those bots touched in the window.

In scope: Commander, Overpour, Trader, Intersect, agent-foundation, Spam-Call Scrubber, and Craftability. Tessarius is another org and is out of scope.

Done when the window is named and every source is marked read or unread. An unread source is a gap. It is not a pass.

## 2. Check the rules

Apply every rule in `shared/fleet-rules.md`, including rules 8–14. For `trader-v3`, `overpour-ios`, and `craftability`, the Codex rule means: note the time from the pushed commit to the Codex review, how many re-requests it took, and any stall longer than an hour. For a repository that still uses an independent reviewer, rule 2's two-minute wait still applies.

Done when each rule has a result, and each failed rule names the smallest fix that would have caught it.

## 3. Report

Write the report in this order:

1. Summary. When a finding is back for a third cycle, lead with that finding. It is the one decision the owner needs to make.
2. Process findings. Do not write a per-bot findings section. Do not write a ledger-status section.
3. Rule table. One row per rule: the result, and the fix it points to.
4. Decisions waiting on the owner. Columns: decision, date first asked, status. Carry each open row forward. A resolved row appears once, then drops on the next cycle.
5. Recommendations, ranked, each with impact and effort.
6. Proposed edits to this skill or to `shared/fleet-rules.md`. Proposals only.
7. Coverage and limits: what was read, and what was not.

The owner in this fleet is Scott.

Done when all seven parts are present and every unread source from step 1 is repeated under coverage.

## Attribution

Fleet review v1.9, adopted from the 2026-11-02 fleet process Scott approved in <https://github.com/sylvandor/agent-foundation/issues/23>. The vault's earlier skill text was not readable from the session that wrote this copy. This file is the canonical procedure from that approval: a weekly voice-call read, the running decisions list, and a check of the fleet rules.
