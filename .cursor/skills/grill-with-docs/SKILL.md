---
name: grill-with-docs
description: A relentless interview to sharpen a plan or design, one question at a time in voice or chat, writing the glossary and decisions as you go. You invoke this; the agent does not run it on its own. Undecided implementation choices in a work item are eng-grill-me.
disable-model-invocation: true
---

Use the `grilling` skill and the `domain-modeling` skill. Grilling runs the interview one question at a time in voice or chat, and waits for the caller's answer before the next question. Leave the rest of the set unasked. Domain modeling writes `GLOSSARY.md` and, when a decision earns it, a file in `decisions/`. Do not wait until the end of the interview to record a term that just got settled. Undecided implementation choices in a work item are `eng-grill-me`.

## Attribution

Adapted from Matt Pocock's `grill-with-docs` (MIT), commit `49dd158d1076134a641b33efb035946536778336`. See `licenses/NOTICE.md`.
