---
name: research
description: Investigate a question against high-trust primary sources and write the findings into the repo. Use when the user wants a topic researched, docs or API facts gathered, or reading legwork delegated.
---

Investigate the question against **primary sources** (official docs, source code, specs, first-party APIs), not a secondary write-up of them. Follow every claim back to the source that owns it.

Write the findings to a single Markdown file, citing each claim's source.

- If the caller names a path or a branch, use it.
- Otherwise write `research/<slug>.md` on the current branch.
- When a wayfinder ticket asked for a throwaway branch, commit on `research/<slug>` and do not merge it.

Do not open a pull request for the notes. If you cannot push the branch, record the local branch name and SHA in the ticket or the spec and stop. The file in the repo is the record.

A background agent may do the reading when this session can spawn one that writes into the same repo. If it cannot, do the reading here. Either way the file is the handoff, not the chat.

Redact secrets. Quote the source, not a paraphrase that you cannot trace.

## Attribution

Adapted from Matt Pocock's `research` (MIT), commit `49dd158d1076134a641b33efb035946536778336`. See `licenses/NOTICE.md`.
