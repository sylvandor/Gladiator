# Gladiator

JavaScript clone of the Avalon Hill *Gladiator* board game. The app is a static browser page bundled with Parcel 1. There is no backend, database, or automated test suite.

## Architecture map
- Entry point: `index.html`. Parcel bundles the page, `css/`, and the ES modules under `js/`.
- UI wiring: `js/main.js` binds the gladiator/action controls, armor and trait rollers, canvas redraw, and coordinate readouts.
- Game modules in `js/gladiator/`:
  - `cube.js`: cube coordinates (`q`, `r`, `s`).
  - `grid.js`: hex-grid canvas drawing and cube-to-pixel conversion.
  - `gladiator.js`: piece position and facing.
  - `game/movement.js`: standard moves, charge, sidesteps, and turns.
  - `game/combat.js`: adjacent-hex neighbor detection only; it logs neighbors and does not resolve combat.
  - `die.js`: d6 rolls for the on-page dice, armor, and traits.
  - `setup/starting_positions.js`, `setup/armor.js`, `setup/characteristics.js`: starting hexes and the light/medium/heavy armor and trait tables.
- `js/main.js` currently starts a 4-player game from `STARTING_POSITIONS[4]`.
- Persistence and external services: none. State lives in the page.
- Keep compatible: cube-coordinate movement, facing `0–5`, the existing action names in `index.html`, and the canvas/`glad-coord-*` readout IDs.

## Verification commands
- Install: `yarn install` (lockfile is `yarn.lock`). On Node 22 this currently fails while building `deasync` from `parcel-bundler@1.12.4` because `node-gyp` is missing. Do not invent a different package manager or upgrade Parcel unless the task asks for that.
- Build: `yarn build` or `npm run build` (`parcel build index.html`).
- Dev server: `yarn dev` or `npm run dev` (`parcel index.html --open`). `--open` is a local-browser flag; in a headless environment use the build, or run Parcel without relying on `--open`.
- `npm start` runs `build` then `dev`.
- Targeted tests: none in the repo. Do not invent a test runner.
- Typecheck/lint: none configured.
- Integration tests: none. For UI or rules changes, load the page and exercise movement, facing, dice, armor, and trait rolls.

## Project constraints
- Follow existing conventions unless specifically approved otherwise.
- Leave generated `css/*.css` / `css/*.css.map` files alone unless the matching Sass or the build requires an update.
- Do not modify infrastructure, secrets, production data, or external accounts without appropriate explicit authorization.
- Out of scope unless asked: rewriting the game in another framework, adding a backend, or completing unimplemented board-game rules such as full combat resolution.
- Agent Foundation: project instructions stay above the managed block. Refresh cloud policy with `programming/scripts/init-project.sh --cloud` and Cursor copies with `programming/scripts/sync-agent-foundation.sh`. `.cursor/environment.json` lists `github.com/sylvandor/agent-foundation` in `repositoryDependencies` so cloud `install`/`start` can sync.

Keep this file factual and brief.

<!-- BEGIN AI-ENGINEERING-PLAYBOOK (managed; do not edit) -->
<!-- playbook-mode: cloud -->

## AI Engineering Playbook — shared engineering policy

The section below is vendored from the playbook so remote agents can read it without relying on user-level configuration. Project-specific rules outside this block still apply.

# AI Engineering Defaults — v0.4.4

## Operating mode
- Use **guarded autonomy**: independently implement, refactor, test, and validate within the requested scope and existing architecture. Do not seek permission for routine decisions.
- Prefer the **smallest maintainable change** that meets the acceptance criteria. Reuse established conventions; do not add speculative features, abstractions, tests, or unrelated cleanup.
- Treat the user's explicit task and repository-specific instructions as authoritative within applicable safety and operational constraints. Do not widen the task without approval.

## Architectural authority
- **L1 — Do:** routine feature work, bug fixes, reuse of existing patterns, focused tests, small internal helpers.
- **L2 — Do and disclose:** targeted refactoring, localized abstractions, compatible internal interface changes, or small reversible dependencies. These must materially help the requested work and remain within established boundaries. Explain meaningful choices at handoff.
- **L3 — Obtain approval before changing:** new service/datastore/runtime boundaries; a new architecture or persistence strategy; breaking/external API contracts; auth, authorization, privacy or trust boundaries; high-impact dependencies; consequential schema/data migrations; deployment topology; material expansion of scope. Present a recommendation and tradeoffs, then stop that part of the task. An explicit, sufficiently specific instruction from the user can constitute prior approval.
- **Separately gated operations:** production deployment, destructive data changes, secret exposure, bypassing security controls, or irreversible external actions need specific authorization and appropriate tool permissions, regardless of architectural approval.

## Security versus privacy
- Security means a wrong answer lets an attacker do something: read someone else's messages, impersonate a user, or extract a key (e.g. with malware). These are dealbreakers: fail-closed, hard rules, including key extraction and authentication.
- Privacy means a wrong answer lets the company or a third party learn more than advertised (peer-to-peer encryption claims, metadata minimization, no-snooping reassurances). This is trust erosion with different urgency, not a fail-closed incident.
- Recovery and safety rails (e.g. corrupt-key handling, refusing to overwrite a key) are not hard security rules and must not strand legitimate users.

## Execution discipline
1. Establish requested outcome and concrete acceptance criteria. For a small technical detail that is ambiguous and low-risk, make a reasonable assumption, say what it was, and continue; ask only when truly blocked or a boundary decision is required. When something Scott says does not add up or is wrong, push back and tell him directly. That is rule 14 in `shared/fleet-rules.md` in the `sylvandor/agent-foundation` repo.
2. Inspect relevant code and one or two nearby precedents. Plan briefly only when the task crosses components or carries material risk. Do not perform exhaustive exploration by default.
3. Implement in bounded increments. Do not opportunistically redesign, broaden the test suite, or fix unrelated defects.
4. If two *materially different* approaches fail, reassess the premise and surface the blocker; do not iterate aimlessly. Continue ordinary debugging when progress and a plausible path remain.
5. Run directly relevant tests/checks. Expand validation proportionally to risk; report anything not run or any pre-existing failure. Never claim unrun tests passed.
6. **Stop** when acceptance criteria and proportionate validation are satisfied. Record possible follow-up work without implementing it.

## Questions
- Low-risk ambiguity in a small technical detail: assume, disclose, and continue. Do not open a question for that detail. When something Scott says does not add up or is wrong, push back and tell him directly. That is rule 14 in `shared/fleet-rules.md` in the `sylvandor/agent-foundation` repo.
- A genuine open question (an L3 boundary, or a skill whose job is the interview): use the `human-in-the-loop` skill. The same rule is [human-in-the-loop](../policies/human-in-the-loop.md) in this playbook. A live human is asked in the session. A headless session, or a session you cannot classify, writes `questions/<slug>.md`, mirrors it to the PR or issue when one already exists, and stops. `yes` accepts the recommendation. A resumed agent continues from that file.

## Evidence
- **Proof.** For any proof or gate, enumerate every state, transition, concurrent writer, recovery path, and missing or null value under which the proof could pass while the claim is false, and test each one; a missing or null value fails.
- **Clocks.** One clock source per fact. Tests must not patch data to force a pass. A date-dependent test pins its own date, weekday, and timezone.
- **Signals.** A best-effort path that continues after an error logs the error class and a stable code (e.g. SQLSTATE). Leave exception text and connection strings out of logs.
- **Deletions.** A deletion manifest is opt-in, for a large archival or cleanup. Detail: [Deletions](../policies/execution.md#deletions).
- **Parallel branches.** Plan merge order first and pre-assign migration numbers and other shared files. Update a branch by merging the base in (no rebase, no force-push). Detail: [execution](../policies/execution.md), [parallel worktrees](../workflows/parallel-worktrees.md).

## Independent AI review — required isolation
- **Every AI code review must run in a genuinely fresh, independent agent session.** Do not review in the implementer's session, resume it, or pass along its chat history, reasoning, plans, scratchpad, summaries, or prior reviewer discussion.
- Give the reviewer only the **original task and acceptance criteria**, applicable project policies/approved design decisions, the exact change/diff and base revision, and repository context it discovers itself. Do not use the implementer's handoff or self-assessment as review input.
- The reviewer reports findings **without editing the implementation**. After fixes or a branch update, any AI re-review starts in another fresh session with the original requirements and updated diff.
- If a fresh isolated session is unavailable or cannot be verified, call the result a **self-review**, never an independent review. Different models or worktrees can help but do not substitute for a clean session.
- **Implementation PRs.** An implementation PR is any PR changing code, config, or docs that agents follow. Every implementation PR gets a fresh-session reviewer who posts findings on the PR. The next reviewer reads those PR threads. That does not pass along the implementer's chat, and the reviewer still does not edit the implementation. Where an older sentence leaves review optional or leaves findings only in chat, this bullet wins for implementation PRs. The comment shape and severity map are in `policies/independent-review.md`. The merge bullet mirrors `policies/independent-review.md#merge-gate`.
- **After every fix or branch update,** launch a new independent reviewer. That reviewer tries to break the claim. For any proof or gate, enumerate every state, transition, concurrent writer, recovery path, and missing or null value under which the proof could pass while the claim is false, and test each one; a missing or null value fails. Also check [clocks](../policies/execution.md#clocks) and [best-effort paths](../policies/execution.md#best-effort-paths).
- **Merge.** Mirrors `policies/independent-review.md#merge-gate`. Merge only when the branch is 0 commits behind its base, the latest review verdict on the current head is `Review complete: APPROVE`, and no later `CHANGES REQUESTED` on that head exists. Exactly one of these must hold: (a) hosted CI has completed on the current head and is green; (b) hosted CI is unavailable and the reviewer's `CI:` lines on the current head all pass; (c) no checks are configured, and that is recorded. A pending, queued, or red hosted run blocks the merge. For (b), one `CI:` line per check is required, and a line that says `count not reported` still meets (b) for that check. A self-review does not satisfy the gate. If the branch is behind, merge the base into it (no rebase, no force-push) and get a fresh independent review plus CI on the new head. If CI is red, fix it on the branch, then get a fresh independent review. If the approval names an older head, get a fresh independent review of the current head. The merge note records which of (a), (b), or (c) held, the head SHA, and that the branch was 0 commits behind its base. When hosted CI is unavailable, the independent reviewer runs the project's CI checks on the latest head and adds one `CI:` line per check after `Summary:` in the top-level `Review complete:` comment: `CI: <check> — <pass or fail>, <test count or count not reported>`. A line that says `count not reported` is CI evidence for that check. That comment is the CI evidence for the head it names.

## Handoff format
- **Result:** what changed and whether acceptance criteria were met.
- **Validation:** exact tests/checks and outcomes (or reason not run).
- **Decisions:** L2 choices, assumptions, and any L3 items requiring approval.
- **Remaining:** blockers or genuinely relevant follow-ups, if any.

Issue handoff is conditional: follow part 1 of `workflows/issue-driven-handoff.md`, including its PR review protocol, when the task came from a GitHub issue or a project board item. If the task did not come from a GitHub issue or a project board item, ignore that part. The spec, ticket, and session-handoff parts of that workflow apply only when their own headers say they do. When the agent token cannot comment on the issue, put the starting, milestone, and handoff notes in the PR body. A session another agent must continue is `handoffs/<YYYYMMDD>-<slug>.md`, not the OS temp directory.

For `sylvandor/agent-foundation`, file owner-facing work with `workflows/agent-foundation-board.md`. Filing an issue asks for work to start, so open only a well-scoped issue with a clear brief. Triage suggests a state and never moves the card. The watcher procedure is in `workflows/agent-foundation-board.md#watcher`.

Fleet rules are `shared/fleet-rules.md` in the `sylvandor/agent-foundation` repo. The agent-memory vault's `shared/fleet-rules.md` mirrors that file. Read it before implementing a new ticket, launching work from a voice call, or choosing the review path for trader-v3, overpour-ios, or craftability.

Project-specific `AGENTS.md` instructions add concrete architecture, commands, and product constraints. Keep the global file concise; use named skills for deeper workflows when needed. Instruction files guide behavior but are **not** enforcement of access control, sandboxing, or approvals.

## Lessons learned

- **Scope discipline:** Fix only the specific thing the issue names. Never change app-wide or process-wide behavior to solve a local problem. Preserve approved designs. If the diff outgrows its budget, stop and report instead of widening.
- **Independent review:** The implementing agent never reviews or approves its own PR. Every AI code review must run in a genuinely fresh, independent agent session that posts its findings and verdict on the PR. A self-review does not satisfy the merge gate (`programming/policies/independent-review.md`).
- **Time-box:** Spend about 45 minutes per fix and about 30 per re-fix. After two rejected review rounds, stop and escalate to the human with options rather than looping. A round that does run still uses a fresh independent review.
- **CI cost:** Use a concurrency group to cancel superseded runs. Skipping hosted CI for docs-only or draft changes is a cost measure only. A skipped run is not a completed green hosted run, is not hosted CI unavailable, and is not the recorded no-checks case. Before merging, the PR still has to satisfy the merge gate (`programming/policies/independent-review.md`). After a docs-only or draft skip, the PR must get a completed green hosted run on the final head before merge, for example by marking it ready or re-triggering hosted CI. A reviewer run applies only when hosted CI is unavailable.
<!-- END AI-ENGINEERING-PLAYBOOK -->
