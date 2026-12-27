---
name: human-in-the-loop
description: Transport-agnostic human answers. Use when a skill tells you to, or when a task is blocked on a human decision (an L3 boundary, an interview, a confirmation) and you must either ask a live human or write questions/<slug>.md and stop.
---

# Human-in-the-loop questions — v0.3.1

**Intent:** A skill that needs a human answer works the same way with a human in the session, a headless cloud agent, or any other orchestrator. The transport is not part of the skill. Whoever is relaying (a person in Cursor, a chat assistant, a later tool) reads and writes the same file.

## When this applies

Use this procedure when:

- The skill's job is to interview or confirm. That includes grilling, grill-me, grill-with-docs, eng-grill-me, wizard, to-questionnaire, teach's mission, wayfinder tickets that need a human, retro's candidate list, spec seam confirmation, ticket-breakdown confirmation, and architecture-candidate selection.
- The run is blocked on a genuine open question: an L3 boundary ([architectural authority](../../../programming/policies/architecture-authority.md)), or an ambiguity where two answers would produce different outcomes and a reasonable assumption is not safe.
- The next step needs a fact only the human has (a credential, a dashboard click, a product call).

Do not use it for low-risk ambiguity. Assume, say what you assumed, and continue ([global defaults](../../../programming/global/AGENTS.md)). Finding a fact in the repo, the tracker, or the docs is your job. Do not ask the human for it.

## Live or headless

- **Live.** The user of this session is a human who will read the next message and can answer before you take an action that depends on it.
- **Headless.** You are a cloud agent, a background agent, a delegated run, or any session whose next reader is not that human.
- **Unsure.** Treat the session as headless. A live human can still answer the file. A headless run that waits on chat never returns.

## The artifact

Path: `questions/<slug>.md` in the repository you are changing.

`<slug>` is the task's stable name: the spec slug, `issue-<number>`, or a short kebab-case topic. One file per task. Update it in place across rounds. Do not open a second file for the same task.

Create the directory only when there is a question to write. Use this shape:

```markdown
# Questions: <slug>

**Status:** open
**Task:** <path, issue URL, or branch>
**Updated:** YYYY-MM-DD

## How to answer

Write each answer on its **Answer:** line. `yes` accepts the recommendation (also `Yes` or `y`). Any other non-empty text is the answer itself. Leave **Answer:** empty to keep the question open.

## Open

### Q1. <title>
- **Priority:** 1
- **Blocks:** <what cannot proceed>
- **Question:** <phrased so that "yes" accepts the recommendation>
- **Recommendation:** <the answer "yes" accepts>
- **Why:** <one or two sentences>
- **Answer:**

## Settled
```

Priority 1 is the highest. A round contains only questions you can ask without guessing at an answer you do not have yet. A question that depends on another question still open waits for a later round. For `eng-grill-me`, `grilling`, `grill-me`, and `grill-with-docs`, the round is one question, asked in voice or in chat. Wait for the caller's answer before the next question. Leave the rest unasked. Do not open with the full set on your own. Speak the unanswered set only after the caller explicitly asks to hear it, then return to one question. A list of the set, or of recommendations for the set, does not stand in for that walk-through. For every other caller, the round is the whole frontier.

Number questions across the life of the file. Do not reuse a number.

## Live

Ask `grilling`, `grill-me`, `grill-with-docs`, and every non-grill round in the conversation in the same shape: the question, then the recommendation, worded so `yes` accepts it. For an `eng-grill-me` round only, the file and the mirror use the same order as the spoken turn: context (what the source says now, or "silent", plus the details needed to answer), then that one question, then one recommendation. A grill round stops after its one question: in voice or in chat, wait for the caller's answer before the next question, and leave the rest unasked. Write that round into the artifact before you wait, so a dropped session can resume. When the human answers, copy each answer onto **Answer:**, move the question under Settled, set **Flows to:** if it landed somewhere, and continue.

## Headless

Write the round into the artifact, highest priority first. A grill round is the one question defined above. For an `eng-grill-me` round only, the file and the mirror use the same order as the spoken turn: context (what the source says now, or "silent", plus the details needed to answer), then that one question, then one recommendation. `grilling`, `grill-me`, and `grill-with-docs` stay the question, then the recommendation. Do not write the unasked frontier into a grill round. If a pull request or an issue for this task already exists, mirror that round there:

- On a pull request, add or replace the block delimited by `<!-- questions:<slug>:start -->` and `<!-- questions:<slug>:end -->` in the PR body. Inside it, a `## Open questions` list and the path `questions/<slug>.md`. Leave the rest of the body alone.
- On an issue, post one comment with that round and the path, when the token can comment. When it cannot, the PR body is the mirror if a PR exists. Otherwise the file is the only record.

Do not open a pull request or an issue just to hold the questions. Do not invent answers. Do not continue past a blocking question. Stop, and hand back the path.

A non-blocking checkpoint (a ranking the skill says not to wait on) is written into the file with **Blocks:** `nothing — proceeding with the recommendation` and does not stop the run.

## Resume

Read `questions/<slug>.md` before asking anything new. A question is settled when **Answer:** is non-empty. `yes` means the recommendation. Recompute the frontier from the settled answers. If new blocking questions appear and the session is headless, append the next round and stop again. If the frontier is empty, continue the task.

## Where settled answers go

- A domain term goes to `GLOSSARY.md` (the `domain-modeling` skill). Do not put implementation detail there.
- A hard-to-reverse tradeoff becomes a Proposed decision in `decisions/`, using `templates/decision.md`. Leave **Decision:** blank until the human's answer accepts it. Do not mark it Approved yourself.
- Behavior the human agreed to build goes into the spec at `specs/<slug>/SPEC.md`.
- Record **Flows to:** on the settled question with that path, or `none`.

An L3 change stays blocked until the artifact, or the live answer, records approval. Do not implement the unapproved boundary. Other authorized work may continue.

## What this does not change

[Independent review](../../../programming/policies/independent-review.md), the [merge gate](../../../programming/policies/independent-review.md#merge-gate), and guarded autonomy stay as written. This procedure does not authorize new issues, labels, or pull requests. Publishing those is [issue-driven handoff](../../../programming/workflows/issue-driven-handoff.md), and only when that workflow says to publish.

## Attribution

The transport rule is this foundation's. The interview habits it carries (a recommended answer that `yes` accepts, one frontier round at a time) are adapted from Matt Pocock's skills (MIT), commit `49dd158d1076134a641b33efb035946536778336`. See `licenses/NOTICE.md`.
