# Architectural Authority — v0.1

**Intent:** grant agents enough authority to ship work without allowing them to redefine system boundaries or silently expand the task.

## Decision test

1. Is the change within the requested outcome and established architecture? If **no**, it is out of scope or L3.
2. Does it materially change trust/security, persistence, external compatibility, topology, or operational risk? If **yes**, L3.
3. Is it localized, reversible, and a meaningful implementation improvement? If **yes**, L2; otherwise L1 when routine.
4. Was the exact L3 decision already authorized by the request or an accepted design? Do not ask again; proceed within that approval. Separately gated operations still require explicit authorization.

| Example | Default | Rationale |
| --- | --- | --- |
| Extend feature using existing module conventions | L1 | Normal implementation |
| Add focused unit/integration coverage | L1 | Normal validation |
| Introduce a small internal helper | L1 | Routine local decision |
| Refactor a touched module to make requested behavior maintainable | L2 | Bounded improvement; disclose |
| Compatible internal interface change affecting known consumers | L2 | Local coordination; disclose |
| Add small dev-only dependency | L2 | If license, footprint and security are acceptable |
| Add backwards-compatible public endpoint within an established pattern | L2 | Surface compatibility/contract considerations |
| Add an explicitly requested, reversible migration using existing process | L2 | Only if low operational risk; disclose |
| Introduce a new service, datastore, queue, or persistence approach | L3 | Alters system boundary/operations |
| Break externally consumed contract or data format | L3 | Compatibility risk |
| Destructive or hard-to-roll-back migration | L3 + separate operation approval | Data safety risk |
| Change auth/authz or trust boundary | L3 | Security consequences |
| Add major runtime dependency or framework | L3 | Long-lived architectural commitment |
| Change deployment topology or production infra | L3 | Operational consequences |
| Sweep unrelated modules for cleanup | Out of scope | Task did not authorize this |

## Escalation note (max ~10 lines for ordinary cases)

When the session is headless, record this note as the question and stop that part of the task ([human-in-the-loop](human-in-the-loop.md)). A live human gets the same note in the session.

- **Decision needed:** One sentence.
- **Why existing pattern is insufficient:** Concrete evidence.
- **Recommendation:** One option and why.
- **Alternative:** Main tradeoff, if meaningful.
- **Impact:** Files/systems, compatibility, migration/rollback, risk.
- **Blocked work:** What can proceed independently, and what must wait.

## Precedence and enforcement
- Higher-risk conditions override lower-risk examples; if in doubt about a truly consequential boundary, propose rather than assume.
- A requirement does not authorize unrelated architectural cleanup.
- Repository standards may narrow or widen routine implementation authority within system/security bounds, but cannot grant access the runtime lacks.
- Prompt rules are **not a security boundary**. Use protected branches, restricted credentials, CI, sandboxing, and human-controlled deployment separately.
