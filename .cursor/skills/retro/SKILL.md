---
name: retro
description: Conduct a retrospective on a coding session and propose changes to the agent's environment. You invoke this; the agent does not run it on its own.
disable-model-invocation: true
---

The user has asked for a **retrospective**. Propose improvements to the coding agent's **environment** so later runs go better. Propose only. Change nothing until a human accepts a candidate.

## Steps

1. Use the `writing-for-agents` skill for the writing style guide.

2. Read the primary sources for the session the user specifies. That may mean session logs on this machine. If the user doesn't specify a session, use the current one. If those logs are not on this machine, say so and use only the transcript you actually have. Do not invent struggles to fill a category.

3. Look for candidates in these categories. Every candidate must point at a specific moment in the session you read.

- **Navigation**: how easy was it for the agent to find the right files? Are there hidden dependencies between files? Would a **navigation pointer** make it easier? _Use when_ the session took a long time to find a piece of information.
- **Automated checks**: are there automated checks that could catch errors the agent made? Linting, typing, tests, filesystem linters? Read the repo's own check command first (its `package.json` or build-tool `lint`/`check` scripts, its CI workflow), so a check that already exists but sits unwired or silently broken is the finding, not a reinvention. A repo with no **guardrail** (no pre-commit hook and no CI job running its lint/typecheck/test command) is itself a finding: an un-linted repo is a standing missed opportunity. _Use when_ the agent made a mistake an automated check could have caught, or the repo has no guardrail at all.
- **Coding standards**: should the reviewer be given a new rule to enforce? Should an existing rule be removed or clarified? Classify the violation first. A **mechanical** one (a fixed syntactic pattern, a banned API, an import shape, a file-location rule) gets a deterministic check: a custom rule in the repo's own linter, a pre-commit hook, or a CI job, whichever the repo's language and existing guardrail make cheapest. Build the check rather than writing the rule. Reserve the standards file for genuine **judgement calls** (cross-file consistency, "matches the surrounding style," anything no guardrail could substitute for). The reviewer that reads those standards is `eng-review-diff`, in a fresh session. _Use when_ that reviewer failed to catch a mistake.
- **Global AGENTS.md**: are there steering instructions that should move to coding standards or automated checks? Look at the project's `AGENTS.md` and, when this playbook is what steered the session, `programming/global/AGENTS.md`. _Use when_ an always-loaded instructions file is large.
- **Tool economy**: did the agent make expensive tool calls that could be streamlined? Is any custom tooling (CLIs, MCPs) particularly token-inefficient? _Use when_ the agent made an expensive tool call.
- **No-ops**: look for instructions in steering files that don't modify the agent's behavior. _Use when_ the steering files are large and unwieldy.
- **Information access**: look for opportunities to increase the agent's access to information. Teeing dev server logs, readonly access to third-party services. _Use when_ a crucial piece of information was not available to the agent.

4. Present the candidates in order of severity, using the `human-in-the-loop` skill. Each candidate is a question whose recommendation is the change you would make, worded so `yes` accepts it. A live human gets the list in the conversation. A headless session writes it to `questions/<slug>.md` (and `retros/<slug>.md` as the readable write-up) and stops. Do not edit `AGENTS.md`, standards, hooks, or CI until the answer accepts that candidate.

## Reference

### Implementation vs review

Work goes through two stages: implementation and review. The implementation agent has the most **context pressure**. They explore, write code, and debug failures.

The review agent has the least context pressure. It receives a diff. It does not need the exploration.

Coding standards are imposed by the reviewer (`eng-review-diff`), not by adding lines to the implementer's always-loaded instructions. `eng-review-diff` discovers standards files itself. When `CODING_STANDARDS.md` or `CONTRIBUTING.md` exists, it is on that list. A judgement-call rule belongs there, or in the repo's existing standards doc. A mechanical rule belongs in a check.

### Files

- `AGENTS.md` (project) and `programming/global/AGENTS.md` (this playbook): pushed into context for agents that load them. Use them sparingly, usually for **navigation pointers**.
- Standards files: read during review, not implementation. Add navigation pointers to docs if a standards file grows past what a reviewer can apply in one pass.
- Docs: reference files, pointed at by other files. Look for an existing doc before writing a new one.
- Skills: docs whose description sits in the agent's context, or user-invoked commands. Follow `writing-for-agents`.

## Attribution

Adapted from Matt Pocock's `retro` (MIT), commit `49dd158d1076134a641b33efb035946536778336`. See `licenses/NOTICE.md`.
