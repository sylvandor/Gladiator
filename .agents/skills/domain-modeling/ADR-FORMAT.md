# Decision format

New decisions live in `decisions/` and use sequential numbering: `0001-slug.md`, `0002-slug.md`. Scan `decisions/` for the highest existing number and increment by one. If the repo already keeps decisions in another directory, use that directory and its numbering instead of starting a second one.

Create the directory lazily, only when the first decision is needed.

## Template

Use `templates/decision.md` from this playbook when it is available. The headings are:

```md
# Architecture decision: <short title>

**Status:** Proposed

**Context:** What request or constraint forces this decision?

**Current pattern:** Why it does or does not suffice.

**Recommendation:** The smallest approach that satisfies the requirement.

**Alternative:** Credible option and main tradeoff.

**Consequences:** Compatibility, data migration/rollback, security, runtime operations, reversibility.

**Approval boundary:** Exactly what may proceed once approved.

**Decision:** <filled only from the human's answer, with the date>
```

Write one to three sentences under each heading. Status words are Proposed, Approved, and Rejected, the same list as `templates/decision.md`. Leave **Decision:** blank while the status is Proposed. Do not mark a decision Approved until the human's answer says so. If there was no credible alternative, say `None` under **Alternative** rather than inventing one. Do not add sections the template does not have.

An existing decision that uses an older shape (this playbook's 0001 and 0002, for example) stays as it was. Amend it with a dated note, or supersede it with the next number. Do not rewrite history to match the template.

## When to offer a decision

All three must be true:

1. **Hard to reverse**: the cost of changing your mind later is meaningful.
2. **Surprising without context**: a future reader will look at the code and wonder why it was done this way.
3. **The result of a real trade-off**: there were genuine alternatives and one was picked for specific reasons.

If a decision is easy to reverse, skip it. If it's not surprising, nobody will wonder why. If there was no real alternative, there is nothing to record beyond the obvious.

### What qualifies

- **Architectural shape.** "We're using a monorepo." "The write model is event-sourced, the read model is projected into Postgres."
- **Integration patterns between contexts.** "Ordering and Billing communicate via domain events, not synchronous HTTP."
- **Technology choices that carry lock-in.** Database, message bus, auth provider, deployment target. Not every library: the ones that would take a quarter to swap out.
- **Boundary and scope decisions.** "Customer data is owned by the Customer context; other contexts reference it by ID only."
- **Deliberate deviations from the obvious path.** "We're using manual SQL instead of an ORM because X."
- **Constraints not visible in the code.** "We can't use this vendor because of compliance requirements."
- **Rejected alternatives when the rejection is non-obvious.** If GraphQL was considered and REST was picked for a subtle reason, record it.

These are usually L3. Proposing one stops that part of the work until the human accepts it (`policies/architecture-authority.md`, `policies/human-in-the-loop.md`).

## Attribution

The three tests and the "what qualifies" list are adapted from Matt Pocock's `domain-modeling` ADR format (MIT), commit `49dd158d1076134a641b33efb035946536778336`. The headings are this foundation's `templates/decision.md`. See `licenses/NOTICE.md`.
