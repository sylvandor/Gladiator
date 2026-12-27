# Out-of-scope knowledge base

`.out-of-scope/` stores why an enhancement was rejected, so the next similar request can find the decision.

One file per **concept**, not per issue.

```text
.out-of-scope/
├── dark-mode.md
└── plugin-system.md
```

## File shape

```markdown
# Dark Mode

This project does not support dark mode or user-facing theming.

## Why this is out of scope

<the durable reason: scope, a technical constraint, or a strategic choice. Not "we are busy right now".>

## Prior requests

- #42: "Add dark mode support"
```

Name the file in kebab-case for the concept: `dark-mode.md`.

## When to check

During triage, read `.out-of-scope/*.md`. Match by concept, not keyword: "night theme" matches `dark-mode.md`. Surface a match and ask, through the `human-in-the-loop` skill, whether the maintainer still rejects it.

- **Confirm:** the human accepts the rejection. Append the new item under Prior requests. The brief's suggested state is `wontfix`. Do not close the issue. Do not apply a label.
- **Reconsider:** leave the old file unless the human's answer says to delete or rewrite it. Triage the new item normally.
- **Disagree:** the items are related but distinct. Triage normally.

## When to write

Only after the human accepts a rejected **enhancement** (issue or PR). Do not write this directory for a rejected bug, or for a `wontfix` that is already implemented. An already-implemented item points at the code from `triage/<id>.md` and does not get a file here.

Draft the page in the brief first. Write or update the file only once that acceptance is settled in `questions/<slug>.md` or in the live session. Then stop. The human closes the item and applies `wontfix` if that label already exists.

## Changing your mind

If the human reopens a concept, delete or rewrite the `.out-of-scope/` file only when their answer says so. Do not reopen old issues.

## Attribution

Adapted from Matt Pocock's `triage` (MIT), commit `49dd158d1076134a641b33efb035946536778336`. See `licenses/NOTICE.md`.
