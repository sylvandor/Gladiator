# Improve codebase architecture

Surface architectural friction and propose **deepening opportunities**: refactors that turn shallow modules into deep ones. The aim is testability and AI-navigability.

Use the `codebase-design` skill for the vocabulary (**module**, **interface**, **depth**, **seam**, **adapter**, **leverage**, **locality**) and its principles (the deletion test, "the interface is the test surface", "one adapter = hypothetical seam, two = real"). Use those terms exactly. Don't drift into "component," "service," "API," or "boundary."

The domain language in `GLOSSARY.md` gives names to good seams. Decisions in `decisions/` (or the repo's existing ADR directory) are decisions this pass should not re-litigate.

## 1. Explore

**Scope before you scan.** Deepening a module pays off by making future changes to it easier, so put extra weight on the parts of the codebase that have recently changed. Decide where to look before you look:

- If the user named a direction (a module, a subsystem, a pain point), take it, and skip the inference below.
- Otherwise, walk back a stretch of `git log --oneline` to find the hot spots, the files that keep coming up, and let those paths pull your attention first. If the changes are scattered with no clear hot spot, widen the net.

Read `GLOSSARY.md` and the decisions in the area you're touching first.

Then walk the codebase. Don't follow rigid heuristics. Note where you experience friction:

- Where does understanding one concept require bouncing between many small modules?
- Where are modules **shallow**, with an interface nearly as complex as the implementation?
- Where have pure functions been extracted just for testability, but the real bugs hide in how they're called (no **locality**)?
- Where do tightly-coupled modules leak across their seams?
- Which parts of the codebase are untested, or hard to test through their current interface?

Apply the **deletion test** to anything you suspect is shallow: would deleting it concentrate complexity, or just move it? A "yes, concentrates" is the signal you want.

## 2. Present candidates

Write a self-contained HTML file to `architecture-reviews/<YYYYMMDD>-<slug>.html` in the repo, so the report survives a handoff to another machine. Do not put the only copy in the OS temp directory. Tell the reader the absolute path. Open it with `xdg-open`, `open`, or `start` only when the session is live and a desktop is actually there.

The report uses Tailwind and Mermaid from CDNs, so opening the file needs network to render. See [HTML-REPORT.md](HTML-REPORT.md) for the scaffold, diagram patterns, and styling.

For each candidate, render a card with:

- **Files**: which files or modules are involved
- **Problem**: why the current architecture is causing friction
- **Solution**: plain English description of what would change
- **Benefits**: locality, leverage, and how tests would improve
- **Before / After diagram**: side-by-side
- **Recommendation strength**: `Strong`, `Worth exploring`, or `Speculative`

End with a **Top recommendation**: which candidate you'd tackle first and why.

**Use `GLOSSARY.md` for the domain, and the `codebase-design` vocabulary for the architecture.** If the glossary defines "Order," talk about "the Order intake module," not "the FooBarHandler," and not "the Order service."

**Decision conflicts**: if a candidate contradicts an existing decision, surface it only when the friction is real enough to warrant revisiting that decision. Mark the card: "contradicts decisions/0007, but worth reopening because…". Don't list every theoretical refactor a decision forbids. Reopening a decision is L3. Propose it. Do not implement it in this pass.

Do not propose interfaces yet. After the file is written, ask which candidate to explore. That question uses the `human-in-the-loop` skill. A headless session writes it and stops.

## 3. Grilling loop

Once a human picks a candidate, use the `grilling` skill to walk the decision tree one question at a time: constraints, dependencies, the shape of the deepened module, what sits behind the seam, what tests survive. Wait for the caller's answer before the next question.

Use the `domain-modeling` skill as decisions crystallise:

- **Naming a deepened module after a concept not in `GLOSSARY.md`?** Add the term. Create the file lazily.
- **Sharpening a fuzzy term?** Update `GLOSSARY.md` there.
- **The human rejects the candidate with a load-bearing reason?** Offer a decision record when a future pass would otherwise re-suggest it. Skip ephemeral reasons ("not worth it right now") and self-evident ones.
- **Explore alternative interfaces?** Use the design-it-twice pattern in the `codebase-design` skill.

Implementing the deepening is a separate task. If it changes a system boundary, it waits for L3 approval. It does not ride along inside this review.

## Attribution

Adapted from Matt Pocock's `improve-codebase-architecture` (MIT), commit `49dd158d1076134a641b33efb035946536778336`. See `licenses/NOTICE.md`. The report path is in-repo so a headless handoff can open it. The HTML scaffold is [HTML-REPORT.md](HTML-REPORT.md).
