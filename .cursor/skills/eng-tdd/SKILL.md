---
name: eng-tdd
description: Test-driven development. Use when implementing a behavior change, when the user wants a feature or fix test-first, mentions red-green-refactor, or wants integration tests. eng-implement routes behavior changes here.
---

# Test-Driven Development

TDD is the red → green loop. This skill is the reference that makes that loop produce tests worth keeping: what a good test is, where tests go, the anti-patterns, and the rules of the loop. Every section applies on every cycle: consult them before and during the loop, not after.

When exploring the codebase, read `GLOSSARY.md` (if it exists) so test names and interface vocabulary match the project's domain language, and respect decisions in `decisions/` (or the repo's ADR directory) in the area you're touching.

## What a good test is

Tests verify behavior through public interfaces, not implementation details. Code can change entirely; tests shouldn't. A good test reads like a specification: "user can checkout with a valid cart" tells you what capability exists, and it survives refactors because it doesn't care about internal structure.

See [tests.md](tests.md) for examples and [mocking.md](mocking.md) for mocking guidelines.

A test that patches data to force a pass, or a date-dependent test that does not pin its own date, weekday, and timezone, is not a test this loop keeps. Follow `policies/execution.md`.

## Seams: where tests go

A **seam** is the public boundary you test at: the interface where you observe behavior without reaching inside. Tests live at seams, never against internals. The vocabulary (module, interface, depth, seam, adapter, leverage, locality) lives in the `codebase-design` skill. Consult it when the shape of the interface is the question. It is a reference, not a session to run.

**Test at the highest existing seam that can see the behavior.** Prefer a seam the repo already uses over a new one. Before writing a test, write down the seams and one line each on what it catches and what it misses.

Confirm the seams with the human only when two credible seams would lock different behavior, or when a new seam would be an L3 boundary. Otherwise choose the highest existing seam, state the assumption, and start the loop. A confirmation is the `human-in-the-loop` skill: live, ask; headless, write `questions/<slug>.md` and stop before any test. Do not block a well-scoped task on a seam the request already implies.

No test is written at a seam that was rejected.

## Anti-patterns

- **Implementation-coupled**: mocks internal collaborators, tests private methods, or verifies through a side channel (querying the database instead of using the interface). The tell: the test breaks when you refactor but behavior hasn't changed.
- **Tautological**: the assertion recomputes the expected value the way the code does (`expect(add(a, b)).toBe(a + b)`, a snapshot derived by hand the same way, a constant asserted equal to itself), so it passes by construction and can never disagree with the code. Expected values must come from an independent source of truth: a known-good literal, a worked example, the spec.
- **Horizontal slicing**: writing all tests first, then all implementation. Bulk tests verify imagined behavior. Work in **vertical slices** instead: one test → one implementation → repeat, each test a **tracer bullet** that responds to what the last cycle taught you.

## Rules of the loop

- **Red before green.** Write the failing test first, then only enough code to pass it. Don't anticipate future tests or add speculative features.
- **One slice at a time.** One seam, one test, one minimal implementation per cycle.
- **Refactoring is not part of the loop.** It is a later implementer pass (`eng-implement`), not this red-green cycle and not `eng-review-diff`. The review session stays read-only. Do not review your own change in this session.

## Attribution

Adapted from Matt Pocock's `tdd` (MIT), commit `49dd158d1076134a641b33efb035946536778336`. See `licenses/NOTICE.md`.
