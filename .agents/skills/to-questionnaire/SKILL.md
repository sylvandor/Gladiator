---
name: to-questionnaire
description: Turn a decision you can't fully answer into a questionnaire for someone else to fill in. You invoke this; the agent does not run it on its own.
disable-model-invocation: true
---

Turn something the user can't answer alone into a **questionnaire**: a Markdown document they hand to one person to fill in async, or fill out together over a meeting. The recipient holds knowledge the user lacks. The questionnaire pulls it out of them.

**Grill the send, not the subject.** Interview the user only about the send, which they can answer: who it goes to, and what they need back. The questions in the document then target the **gap** between what the recipient knows and what the user needs.

If the conversation already settles who and what, state that and write the document. Do not interview again. If either is missing, those two questions use the `human-in-the-loop` skill. A headless session writes them and stops before drafting the questionnaire.

1. **Who is it going to?** One exchange: the recipient's role, expertise, and relationship to the user. This fixes the tone and how much context the document must carry. Done when you know who the recipient is and what they know that the user doesn't.

2. **What do you need back?** One exchange: the specific decisions or facts the user can't resolve alone. Done when you have a concrete list of what the user must walk away able to do or decide.

3. **Write the questionnaire.** Draft questions aimed at the gap, following the structure below. Write `questionnaires/<slug>.md` (slug from the topic) and report the path. Done when the file exists and every item named in step 2 is covered by a question.

## Document structure

Frame the document as a **discovery questionnaire**. Order questions most-important-first. Group them under `##` headings by theme once there are more than a handful.

```markdown
# <Questionnaire title>

**Purpose:** why this questionnaire exists and the decision riding on it.

**From:** <the user>, **To:** <the recipient>, **How your answers will be used:** <where they go>

## Context

One paragraph orienting a recipient who wasn't in the user's head. Enough to answer well, not a page.

## How to answer

Deadline and rough effort. Partial answers and "I don't know" are useful: flag anything you're unsure of rather than skipping it.

## <Theme heading>

### What load is the system expected to handle at launch?

_Why this matters: it decides whether we provision for burst traffic now or defer it._

>
```

One `##` section per theme. Every question is one idea, never compound, with an answer stub directly beneath, and a one-line _why this matters_ only where the question could be misread.

## Anything else?

A closing catch-all: anything we didn't ask that we should know?

## Attribution

Adapted from Matt Pocock's `to-questionnaire` (MIT), commit `49dd158d1076134a641b33efb035946536778336`. See `licenses/NOTICE.md`. The file lives at `questionnaires/<slug>.md`.
