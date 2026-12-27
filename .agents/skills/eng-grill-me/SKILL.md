---
name: eng-grill-me
description: Settle undecided implementation choices in a work item, one question at a time in voice or chat, with the context that question needs, and pass each answer to the builder. You invoke this; the agent does not run it on its own.
disable-model-invocation: true
---

# Grill the work item

Before or while someone implements a piece of work, make sure nothing gets decided by guessing. Find every open or ambiguous decision, settle each one with the human, and send each answer to whoever is building it.

The questions file is `questions/<slug>.md`. Tag each choice this grill writes with **Source:** `eng-grill-me` so it can share that file with `grilling`. Live: ask directly. Headless: write the file, mirror the one question on an existing pull request or issue, and stop. `yes` accepts the recommendation.

Grill every new ticket before any build starts, including one that starts mid-call. The standing rule is `shared/fleet-rules.md`. On a voice call, follow `voice-calls`. That skill is the voice procedure. This skill does not repeat it.

## 1. Gather the source text

Read the work item in full (issue, plan or spec, linked decisions, authoritative docs, and which one wins on conflict). Check whether anyone is already implementing it (agent, pull request, or branch) and record who.

## 2. Find the undecided items

Data formats, encodings, wire and storage shapes, versioning; algorithm, library, version-pinning and size choices; limits, validation and reject-versus-tolerate rules; error behavior; operational meaning of loaded words ("fail closed", "secure", "fast"); judgment calls such as how to classify a risk (for example security versus privacy), what deserves fail-closed handling, and how urgent a failure class is; interface boundaries and method shapes; scope here versus later; test strategy, runtimes and coverage bars; anything TBD, "or similar", "e.g." or loose. Skip what the text settles and list those as checked. Rank by the cost of a wrong guess, with hard-to-change items first. Keep that inventory to yourself. The caller hears one question at a time.

## 3. Grill one question at a time

Voice and chat use the same pace. In one turn, give the details and context that question needs before you ask it, including what the source says now (or "silent"). Context comes first. A question without that context is not asked. Then ask that question and give one recommendation with a one-line reason (prefer conservative, reversible, simple). The file and the mirror use the same order as the spoken turn: context (what the source says now, or "silent", plus the details needed to answer), then that one question, then one recommendation. Wait for the caller's answer before the next question. The caller answers, accepts, or skips. A skip is not a decision. Leave the rest of the set unasked. Do not open with the full set on your own. Speak the unanswered set only after the caller explicitly asks to hear it, then return to one question. A list of the set, or of recommendations for the set, does not stand in for that walk-through. "Use your defaults for the rest" applies the recommendations to every remaining item and lists them.

## 4. Pass each answer on right away

Post the rule as a comment on the implementer's pull request or issue. Otherwise record it for the launch prompt. Keep a running decision log and offer to commit it through the project's normal process.

## 5. Widen the grill (optional)

Offer the next item, milestone, or dependent work as one question, then wait. Carry earlier answers forward.

## Rules

Don't implement while grilling. Never present a guess as decided. An answer covers only what was said. Finish with a summary of every decision, who received it, and what's still open.

## Attribution

Scott Johnson's grill-me procedure, from <https://github.com/sylvandor/agent-foundation/issues/10>. Adapted to the questions file, the `eng-` prefix, and decision 0003. One question at a time in voice and chat, with the context that question needs stated first, is the 2026-11-05 rule from <https://github.com/sylvandor/agent-foundation/issues/32>. The voice procedure is `voice-calls`, from the 2026-11-02 fleet rule in <https://github.com/sylvandor/agent-foundation/issues/23>. Pocock's `grill-me` is unchanged.
