---
name: triage
description: Suggest a triage category and state for an incoming issue or external PR, and write an agent-ready brief. You invoke this; the agent does not run it on its own. It does not create, apply, or change labels.
disable-model-invocation: true
---

# Triage

Suggest how an incoming issue should move through a small state machine of triage roles, and write the brief a later agent would work from.

This skill does not create, apply, or change labels. It does not close issues, edit labels, or create label objects. The only label this playbook lets an agent create is `follow-up`, and only inside part 1 of `workflows/issue-driven-handoff.md`. Triage does not use that exception. Suggested labels are written in the brief and, when a human must choose, in `questions/<slug>.md`. A human applies them.

Triage is for work that arrived from outside. Tickets this playbook already wrote under `specs/<slug>/tickets/` are already agent-ready. Do not triage those.

External pull requests are in scope only when the user says this repo treats external PRs as a request surface. Then a PR is an issue with attached code, and the same roles apply. Discovery lists only external PRs. An explicitly named PR is in scope whoever opened it. Reading a diff is allowed. Approving, merging, pushing, and changing PR labels are not.

## Reference docs

- [AGENT-BRIEF.md](AGENT-BRIEF.md): how to write the brief.
- [OUT-OF-SCOPE.md](OUT-OF-SCOPE.md): the `.out-of-scope/` knowledge base. Write a file there only after the human accepts a rejection.

## Roles

Two **category** roles: `bug` (something is broken), `enhancement` (new feature or improvement).

Five **state** roles:

- `needs-triage`: maintainer needs to evaluate.
- `needs-info`: waiting on the reporter.
- `ready-for-agent`: specified, brief written, an agent can take it.
- `ready-for-human`: the same brief, plus why it cannot be delegated.
- `wontfix`: will not be actioned.

For a PR, `ready-for-agent` means the brief says what is left on the diff. `ready-for-human` means a person can merge it. This skill still does not merge.

Every triaged item should end with exactly one suggested category and one suggested state. These canonical names are the suggested label strings. If `gh label list` shows the repo uses different strings, suggest those existing strings and record the canonical role beside them. If the string is not on the tracker, say so. Do not create it.

If state roles already on the item conflict, stop. That conflict is a blocking question for the `human-in-the-loop` skill. Do nothing else until it is answered.

State transitions to suggest: an unlabeled item normally goes to `needs-triage` first; from there to `needs-info`, `ready-for-agent`, `ready-for-human`, or `wontfix`. `needs-info` returns to `needs-triage` once the reporter replies. Flag a transition that looks unusual and ask before treating it as the recommendation.

## Invocation

The maintainer invokes `triage` and describes what they want. Examples: "Show me anything that needs my attention", "Let's look at #42", "Move #42 to ready-for-agent", "What's ready for agents to pick up?"

"Move" means "record that suggestion". It does not mean edit the tracker.

## Show what needs attention

Query the tracker read-only. Present three buckets, oldest first:

1. **Unlabeled**: never triaged.
2. **`needs-triage`**: evaluation in progress. Match the repo's existing label string when it differs.
3. **`needs-info` with reporter activity since the last triage notes**: needs re-evaluation.

When external PRs are in scope, tag each line `[PR]` or `[issue]`. Show counts and a one-line summary. Let the maintainer pick. That pick is the `human-in-the-loop` skill. A headless session writes `questions/triage.md` and stops.

## Triage one issue or PR

1. **Gather context.** Read the body, comments, labels, author, and dates. For a PR, read the diff. Parse prior triage notes and do not re-ask resolved questions. Use `GLOSSARY.md` and the decisions in the area. Run two checks: (a) **redundancy** — search for an existing implementation by domain concept, not just the request's wording, and report where you looked. If found, the suggestion is `wontfix` because it is already implemented. (b) **prior rejection** — read `.out-of-scope/*.md` and surface any file that resembles this request.

2. **Recommend.** State the category, the state, whether each suggested label already exists, and a short codebase summary. That recommendation is a blocking question for the `human-in-the-loop` skill, worded so `yes` accepts it. A headless session writes the question and stops before the brief.

3. **Verify the claim** before grilling, once the recommendation is to go deeper than `needs-info`. For a bug, try the reporter's steps. For a PR, read the diff and run the relevant tests when a checkout is already available. Do not switch the maintainer's branch and do not push. Report confirmed (with the code path), failed, or insufficient detail. Insufficient detail is a strong `needs-info` signal.

4. **Grill** when the request still needs shaping. Use the `grilling` skill and the `domain-modeling` skill. Do not answer as the human.

5. **Write the outcome** to `triage/<id>.md`. `<id>` is `issue-<n>` or `pr-<n>`. Start the file with:

   ```markdown
   > *This was generated by AI during triage.*
   ```

   Then the suggested category, the suggested state, the label strings for a human to apply, and whether each label exists. Then the body for that state:

   - `ready-for-agent`: the agent brief from [AGENT-BRIEF.md](AGENT-BRIEF.md).
   - `ready-for-human`: the same brief, plus why it cannot be delegated.
   - `needs-info`: the notes template below.
   - `wontfix` / already implemented: where it already lives. Do not write `.out-of-scope/`.
   - `wontfix` / rejected bug: a short explanation. Do not write `.out-of-scope/`.
   - `wontfix` / rejected enhancement: draft the `.out-of-scope/` page in the brief. Write the file only after the human accepts the rejection. See [OUT-OF-SCOPE.md](OUT-OF-SCOPE.md).
   - `needs-triage`: the suggestion and any partial notes.

   The file tells the human what to apply. It does not apply it. Do not post the brief to the tracker unless the human's answer says to post that comment. A posted comment still must not change labels, and it starts with the disclaimer above.

## Quick state override

If the maintainer names the state ("move #42 to ready-for-agent"), use that state. Skip grilling. Ask, through the `human-in-the-loop` skill, whether they want an agent brief when the state is `ready-for-agent` and there is not one yet. Still do not apply the label. Write `triage/<id>.md` with the suggestion.

## Needs-info template

```markdown
## Triage Notes

**What we've established so far:**

- point 1

**What we still need from you (@reporter):**

- question 1
```

Questions are specific. "Please provide more info" is not a question.

## Resuming

If `triage/<id>.md` or prior notes exist, read them, see whether the reporter answered, and present the updated picture. Do not re-ask a settled question.

## Attribution

Adapted from Matt Pocock's `triage` (MIT), commit `49dd158d1076134a641b33efb035946536778336`. See `licenses/NOTICE.md`. Label changes are suggestions for a human. This skill does not create, apply, or change labels.
