---
name: wayfinder
description: Plan a chunk of work that will not fit in one session, as a map of decision tickets, and resolve them one at a time until the way to the destination is clear. You invoke this; the agent does not run it on its own.
disable-model-invocation: true
---

A loose idea has arrived, too big for one agent session, and wrapped in fog: the way from here to the **destination** isn't visible yet. Wayfinding charts that way as a **shared map**, then works its **decision tickets** (questions whose resolution is a decision, not slices of a build) one at a time until the route is clear.

The destination varies. Naming it is the first act of charting. It might be a spec to hand off, a decision to lock before planning starts, or a change made in place. The map is domain-agnostic.

## Plan, don't do

Wayfinder is **planning** by default. Each ticket resolves a decision. The map is done when the way is clear, with nothing left to decide before someone goes and does the thing. The pull to just do the work is the signal you've reached the edge of the map and it's time to hand off. An effort can override this in its **Notes**. Absent that, produce decisions, not deliverables.

## Where the map lives

The default tracker is files in the repo, so the map does not depend on labels or a particular host:

```text
wayfinder/<slug>/MAP.md
wayfinder/<slug>/tickets/01-<name>.md
```

Publish to GitHub issues only when the user explicitly asks to publish there. Then:

- Do not create labels. Write `Type: wayfinder:map` or `Type: wayfinder:<ticket type>` in the body.
- Do not apply `ready-for-agent` or any triage label. These are decisions, not implementation work.
- A child ticket uses `gh issue create --parent` when that flag works. Otherwise put `Part of #<map>` at the top of the child body and a task list on the map.
- Blocking uses GitHub's native issue dependencies when the API accepts them. Otherwise a `Blocked by: #<n>` line. Write cross-references only after the issues exist, with real ids. A placeholder number will link the wrong issue.
- The in-repo files stay, with the issue URL on each, so a session that cannot read the tracker still has the map.

The `follow-up` label from `workflows/issue-driven-handoff.md` is not this map's label. Do not create it here.

## Refer by name

Every map and ticket has a **name**: its title. In everything the human reads, refer to it by that name. The id and URL ride inside the name, as a link. A wall of bare numbers is illegible.

## The map body

The map is an **index**, not a store. A decision lives in exactly one place, its ticket. The map gists it and links it. Open tickets are not listed in the body. They are the ticket files, or the open child issues.

```markdown
## Destination

<what reaching the end of this map looks like. One or two lines.>

## Notes

<domain; skills every session should consult; standing preferences>

## Decisions so far

- [<closed ticket title>](link): <one-line gist of the answer>

## Not yet specified

<!-- in-scope fog you can't ticket yet -->

## Out of scope

<!-- work ruled beyond the destination; never graduates -->
```

### Tickets

Each ticket's body is the question, sized to one session:

```markdown
# <title>

**Type:** research | prototype | grilling | task
**Blocked by:** <numbers or titles, or None>
**Claimed by:** <empty until a session claims it>
**Status:** open

## Question

<the decision or investigation this ticket resolves>
```

A session **claims** a ticket by writing **Claimed by:** before any other work, so a concurrent session skips it. On GitHub, claiming is `gh issue edit <n> --add-assignee` when the token can, and the same line in the file either way.

A ticket is **unblocked** when every ticket blocking it is closed. The **frontier** is the open, unblocked, unclaimed tickets.

The answer is a resolution note on the ticket, not a rewrite of the question. Then set **Status:** closed, and append one gist line to Decisions so far. Assets are linked, not pasted.

## Ticket types

Every ticket is either **HITL** (a human speaks for themselves) or **AFK** (the agent can finish it). The agent never stands in for the human's side of a HITL ticket.

- **Research** (AFK): reading documentation, a third-party API, or a local source to surface a fact a decision waits on. Use the `research` skill. Push no PR. Do not merge the research branch.
- **Prototype** (HITL): a cheap artifact to react to. Use the `prototype` skill. Link the prototype. Use when "how should it look" or "how should it behave" is the question.
- **Grilling** (HITL): conversation. Use the `grilling` skill and the `domain-modeling` skill. The questions file is the human's side of the exchange.
- **Task** (HITL or AFK): manual work that must happen before a decision can be made. Signing up for a service, provisioning access, moving data so its shape can be seen. It earns its place by unblocking a decision, not by delivering the destination. The agent drives it where it can. Otherwise it hands the human a precise checklist through the `human-in-the-loop` skill. The answer records what was done and the facts later tickets need. Do not put secrets in the ticket. Point at where they live.

## Fog of war

The map is deliberately incomplete. Beyond the live tickets is the **fog of war**: decisions you can tell are coming but cannot pin down yet. Resolving a ticket clears the fog ahead of it. Graduate whatever is now specifiable into fresh tickets, one patch at a time, and remove that patch from **Not yet specified**.

**Fog or ticket?** The test is whether you can state the question precisely now, not whether you can answer it.

- **Ticket** when the question is already sharp, even if it is blocked.
- **Not yet specified** when you cannot phrase it that sharply. Don't pre-slice the fog into ticket-sized pieces.

**Not yet specified** excludes what's already decided, what's already a live ticket, and what's out of scope.

## Out of scope

Work beyond the destination is **out of scope**. It is not fog. It gets a line in **Out of scope**: the gist, why it's out, and a link if a ticket was closed to put it there. It stays out of Decisions so far. It returns only if the destination is redrawn, as a fresh effort.

## Invocation

Two modes. Either way, **never resolve more than one ticket per session**, except research tickets, which may run in parallel.

### Chart the map

The user invokes with a loose idea.

1. **Name the destination.** Use `grilling` and `domain-modeling` to pin what this map is finding its way to. The destination fixes the scope, so it is settled first. A headless session stops on that question before creating tickets.
2. **Map the frontier.** Grill again, one question at a time, and wait for each answer. Take the frontier breadth-first: the next open decision or first step that can be taken now. If this surfaces no fog (the way is already clear, and the journey fits one session), do not create a map. Ask, through the `human-in-the-loop` skill, how the user wants to proceed.
3. **Create the map.** Destination and Notes filled in, Decisions so far empty, the fog sketched into Not yet specified.
4. **Create the tickets you can specify now**, then wire blocking edges in a second pass, once each ticket has an id. Everything you cannot yet specify stays in the fog.
5. **Start the research tickets.** For each research ticket, use the `research` skill. Capture findings on a throwaway `research/<name>` branch with a pointer from the ticket. Open no PR.
6. Stop. Charting resolves nothing by hand.

### Work through the map

The user invokes with a map (path or URL). A ticket is optional. Without one, you pick the next frontier ticket.

1. Load the map, not every ticket body.
2. Choose the ticket. If the user named one, use it. Otherwise take the first frontier ticket. **Claim it** before any work.
3. Resolve it as its **Type** says. Read the type, not just the body. Fetch a related ticket's body only when you need it. Use the skills the Notes block names. If in doubt, use `grilling` and `domain-modeling`.
4. Record the resolution, close the ticket, and append a context pointer to Decisions so far.
5. Add newly surfaced tickets (create, then wire). Graduate fog the answer made specifiable. If a ticket sits beyond the destination, rule it out of scope instead of resolving it. If the decision invalidates other tickets, update or close them.

Expect other sessions to edit the map concurrently. Re-read a file before you write it.

## Attribution

Adapted from Matt Pocock's `wayfinder` (MIT), commit `49dd158d1076134a641b33efb035946536778336`. See `licenses/NOTICE.md`. The default tracker is in-repo files, and this skill does not create labels.
