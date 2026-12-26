---
name: eng-pr
description: Use when writing a pull request body. Formats the summary, the evidence, and the merge danger. Does not approve or merge.
---

Use this template for the PR body. Skip preambles. Use the project's domain language from `GLOSSARY.md` when that file exists.

This skill writes the body. It does not approve the PR, request changes, or merge it. Open a PR only when the user asked you to open one, or when `workflows/issue-driven-handoff.md` says the work publishes a PR. Open it as a draft. The coordinator merges after the [merge gate](../../policies/independent-review.md#merge-gate).

When that handoff workflow applies, keep its required lines in the body: `Closes #N` for a GitHub issue, the board URL when the item is not a GitHub issue, and the starting / milestone / handoff notes when the token cannot comment on the issue. Put them after this template. Do not drop them to make the body shorter.

When `questions/<slug>.md` has open questions, keep the delimited `## Open questions` block (`policies/human-in-the-loop.md`). Do not remove it while rewriting the body.

```markdown
## Summary

<diagram, diff-sketch, or tree>

## Evidence

- **Before:** <screenshot/output/failing test run>
  **After:** <screenshot/output/passing test run>

## Merge Danger

**Door:** <one-way or two-way>

<optional: description>

**Blast Radius:** <one-word description>

<optional: potential ramifications of merge>
```

## Sections

### Summary

Pick the smallest view that makes the key point clear.

- Show logic or an algorithm as pseudocode:

```text
on(save)
  if content is unchanged
    return cached result
  write new content
  return fresh result
```

- Show runtime control flow as a call tree:

```text
submitForm
  createSession
    persistPrompt
    launchAgent
  navigateToSession
```

- Show UI structure as a component tree, including state and module boundaries that matter:

```text
<SessionPage> (apps/example/src/routes/session.tsx)
  useSessionEvents()
  <SessionToolbar>
    <RunSkillButton> (packages/ui)
```

- Show file responsibility or a broad refactor as a shallow file tree:

```text
src/
├── commands/       # parses user actions
├── sessions/       # owns session state
└── transport/      # sends API requests
```

- Show component interaction, control flow, or data flow with Mermaid:

```mermaid
sequenceDiagram
    participant User
    participant UI
    participant Daemon
    User->>UI: choose command
    UI->>Daemon: send expanded prompt
    Daemon-->>UI: stream result
```

- Use `diff` when the point is what changes and the surrounding shape already exists. Match the diff shape to the topic.

For a component change:

```diff
 <SessionPage>
   useSessionEvents()
   <SessionToolbar>
+    <RunSkillButton />
   <SessionTimeline>
+    <SkillResultCard />
```

For a file-layout change:

```diff
 src/
 ├── commands/
+│   └── show-me.ts       # expands the slash command
 ├── sessions/
-└── transport.ts
+└── transport/
+    ├── client.ts
+    └── stream.ts
```

For a call-tree or call-stack change:

```diff
 submitForm
   createSession
     persistPrompt
+    expandSkillMention
     launchAgent
-  navigateToSession
+  navigateToSession
+    subscribeToEvents
```

For a state or control-flow change:

```diff
 on(save)
-  write content
+  if content is unchanged
+    return cached result
+  write new content
+  invalidate cache
```

- Show the whole block when most of it is new, when omitted context would hide ownership or order, or when the user needs a copyable target shape:

```ts
function expandSkill(command: string): string {
  const skillName = command.slice(1);
  return `use the ${skillName} skill`;
}
```

#### Guidance

Place each visual next to the short text it supports. Keep only the calls, files, props, states, and boundaries needed to answer the current question.

You may use one of these, you may use several, it is unlikely you will use all of them. Use your judgement and don't overwhelm the reader.

### Evidence

Concrete evidence that the change works. Show a before and an after.

Screenshots are the strongest evidence when the change is visual and the environment can capture one.

Execution evidence is next: the exact test or command that failed before and passes after. Paste the invocation and the outcome. Never claim a test passed that you did not run. If a check was not run, say so.

### Merge Danger

**Door.** A two-way door can be walked back. A one-way door cannot: destructive data changes, hard-to-reverse migrations, a new trust boundary, a production deploy. A one-way door is an L3 or separately gated operation. Name it. Do not perform it from this skill.

**Blast radius.** The scope of what this merge can break. One word, then the ramifications: layout shift, consumers of a contract, a migration number another branch also claims.

## Attribution

The section structure and the Summary visuals are adapted from Matt Pocock's `pr` skill (MIT), commit `49dd158d1076134a641b33efb035946536778336`, which copies Dex Horthy's `show-me` skill. See [CREDITS.md](CREDITS.md) and `licenses/NOTICE.md`. The draft-only rule and the handoff lines are this foundation's.
