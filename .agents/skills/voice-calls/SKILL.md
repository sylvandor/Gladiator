---
name: voice-calls
description: On a voice call, ask one question, read the answer back in the human's words, and only then ask the next. You invoke this; the agent does not run it on its own. A bare agreement is not a decision.
disable-model-invocation: true
---

# Voice calls

A voice call is a live session. Use this procedure whenever a call is settling a decision, including when `eng-grill-me` is grilling a ticket. The engineering grill lives in `eng-grill-me`. This skill is the voice procedure only.

1. Ask one question.
2. Wait.
3. Read the answer back in the human's words.
4. Only then ask the next question.

A bare "yeah", silence, or an unclear sound is not a decision.

Attribute a count, quote, or decision to the human only when they said it. Say when a count or a quote is the agent's own inference.

Read a decision back before posting it to a pull request or an issue.

## Attribution

The voice procedure Scott approved on 2026-11-02, from <https://github.com/sylvandor/agent-foundation/issues/23>. It was the Voice calls section of `eng-grill-me` until the split in <https://github.com/sylvandor/agent-foundation/issues/29>.
