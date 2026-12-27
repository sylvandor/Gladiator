---
name: grilling
description: Grill the user relentlessly about a plan, decision, or idea, one question at a time in voice or chat. Use when the user wants to stress-test their thinking, or uses any grill trigger phrase. Undecided implementation choices in a work item are eng-grill-me.
---

Interview until you reach a shared understanding. Map the interview as a **design tree**: every decision branches into the decisions that hang off it.

Undecided implementation choices in a work item, settled one at a time and passed to the builder, are `eng-grill-me`.

Work the tree in **rounds**. The **frontier** is every decision whose prerequisites are already settled: the questions you could ask without guessing at answers you have not heard. A round asks one of them: the one a wrong guess would cost the most. Number that question and give one recommended answer. Word it so `yes` accepts that recommendation.

Voice and chat use the same pace. Ask that one question, then wait for the caller's answer before the next question. Leave the rest of the set unasked. Do not open with the full set on your own. Speak the unanswered set only after the caller explicitly asks to hear it, then return to one question. A list of the set, or of recommendations for the set, does not stand in for that walk-through.

Use the `human-in-the-loop` skill for that one question. The slug is the topic or the spec slug, and the file is `questions/<slug>.md`. The round in that skill is this one question, not the rest of the frontier.

- **Live.** Ask the question in the conversation, in the shape below, and write it to the file before you wait. Copy the answer into the file, then recompute the frontier.
- **Headless.** Write that one question to the file, mirror it when a PR or issue already exists, and stop. Do not answer as the human. Do not write the unasked frontier into the file or the mirror. A resumed session reads the file and continues.

```
❓ **Q1** - **<question title>**: <question body>

➡️ <your recommended answer>
```

Each answer reshapes the tree: settled decisions push the frontier outward. A question whose answer depends on a question still open waits.

Finding facts is your job. When a frontier question needs a fact from the environment, go find it. Do not ask the human for anything you can look up. A lookup still in flight is an unsettled prerequisite. Ask the next question that does not depend on it, then wait. Hold every question downstream of the lookup.

The decisions are the human's. Do not act on the design until the frontier is empty and the human has confirmed a shared understanding. That confirmation is itself a last question (`yes` accepts "we have a shared understanding"), asked only when no design question remains. In a headless session, stop on that question too.

When a settled answer names a domain term, updates a hard-to-reverse tradeoff, or agrees behavior to build, send it where the `human-in-the-loop` skill says: `GLOSSARY.md`, `decisions/`, or `specs/<slug>/SPEC.md`. Use the `domain-modeling` skill for the glossary and the decision.

## Attribution

Adapted from Matt Pocock's `grilling` (MIT), commit `49dd158d1076134a641b33efb035946536778336`. See `licenses/NOTICE.md`. One question per round, in voice or chat, is the 2026-11-05 rule from <https://github.com/sylvandor/agent-foundation/issues/32>.
