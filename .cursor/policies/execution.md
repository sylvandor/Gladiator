# Execution Policy — v0.3.5

## Classify scope, not ceremony
- **Small:** One contained change with clear behavior; implement immediately after locating relevant code.
- **Medium:** Multiple files or nontrivial interactions; state a 2–5 step plan, then execute autonomously.
- **Large/high-risk:** Multiple components, migration or architectural consequences; define acceptance criteria and checkpoints; request only required architecture approval.
- Do **not** automatically create a plan document or ask to plan when the task is already clear.

## Constrain exploration
- Start with the relevant call path, contract, and one or two existing analogous patterns.
- Search wider only when evidence requires it; prefer experiments over speculative architectural debate.
- Do not inspect the entire repo by default, manufacture follow-up requirements, or introduce infrastructure “for future flexibility.”

## Recovery from spirals
- After two materially different failed solution approaches, summarize the failed hypotheses, current evidence, and smallest next experiment.
- If that next step is within task boundaries and remains promising, continue; if it requires a scope/architecture change, request approval; if no viable path, report blocked.
- A test failure is not automatically permission for an unrelated refactor.

## Validation proportional to risk
- Routine change: run the nearest unit tests, applicable type/lint checks, and a targeted manual check if appropriate.
- Changes across boundaries: exercise integration/contract behavior and relevant edge cases.
- Persistence/security/runtime behavior: require appropriate migrations, recovery considerations, regression tests, and explicit operational permissions.
- Never rewrite or delete failing tests to make the task appear successful. Differentiate new from pre-existing failures.

## Evidence

These rules apply to any proof, test, log line, or deletion. Reviewers use them when they try to break a claim ([independent review](independent-review.md)).

### Proof and gates

For any proof or gate, enumerate every state, transition, concurrent writer, recovery path, and missing or null value under which the proof could pass while the claim is false, and test each one; a missing or null value fails.

### Clocks

- One clock source per fact. Every comparison for that fact reads that same source.
- Tests must not patch data to force a pass. They keep the recorded values.
- A test that depends on the current date or calendar pins its own date, weekday, and timezone.

### Best-effort paths

A path that catches an error and continues logs the error class and a stable code (e.g. SQLSTATE) before continuing. Leave exception text and connection strings out of logs; they can contain secrets. Catch-and-continue with no signal is a defect.

Example: a catch-and-continue path swallowed the error and left no signal.

### Deletions

A deletion manifest is opt-in, for a large archival or cleanup. Each removed item then has a row (what was removed, why, and the commit SHA that restores it), and that work is archived in reviewable waves. Each wave is small enough to review and revert on its own.

## Stopping rule
**Finish when the request is satisfied and the appropriate checks complete.** Do not launch an additional optimization/refactoring cycle simply because improvements are possible. Summarize relevant follow-ups for separate authorization.

## Measuring whether this helps
On a few real tasks, note: agent completions without intervention, wrong-scope edits, approval interruptions, review defects, and time spent supervising. Remove rules that add friction without measurable benefit.
