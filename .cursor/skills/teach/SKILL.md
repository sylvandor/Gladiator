---
name: teach
description: Teach the user a new skill or concept, inside a teach/<slug>/ workspace in the current repo. You invoke this; the agent does not run it on its own.
disable-model-invocation: true
---

The user has asked you to teach them something. This is a stateful request. They intend to learn the topic over multiple sessions.

## Teaching workspace

Write under `teach/<slug>/` in the repository the user is working in. `<slug>` is the topic. Paths below are relative to that directory. Do not write the product `GLOSSARY.md` or product `decisions/` from this workspace. Do not write into this skill's own folder. The mission interview still writes repo-root `questions/<slug>.md` through the `human-in-the-loop` skill. That path is the resume record. Do not forbid it, and do not put an unanswered interview into `MISSION.md`.

- `MISSION.md`: why the user is learning this. [MISSION-FORMAT.md](MISSION-FORMAT.md).
- `reference/*.html`: cheat sheets, reference algorithms, syntax, glossaries of the topic. Compressed learnings. They should print well.
- `RESOURCES.md`: sources to ground the teaching. [RESOURCES-FORMAT.md](RESOURCES-FORMAT.md).
- `learning-records/*.md`: non-obvious lessons and prior knowledge. `0001-<dash-case-name>.md`, the number incrementing. [LEARNING-RECORD-FORMAT.md](LEARNING-RECORD-FORMAT.md).
- `lessons/*.html`: one tightly scoped lesson each. `0001-<dash-case-name>.html`.
- `assets/*`: components shared across lessons.
- `NOTES.md`: preferences and working notes.
- `GLOSSARY.md`: the topic's language, once the user can use a term. [GLOSSARY-FORMAT.md](GLOSSARY-FORMAT.md). This is not the product glossary.

If `MISSION.md` is missing or empty, the first job is the mission. That interview uses the `human-in-the-loop` skill and records the round in repo-root `questions/<slug>.md`. A headless session writes those mission questions and stops before a lesson. Do not write `MISSION.md` until the human has answered. Confirm with the user before changing a mission that already exists.

## Philosophy

To learn at a deep level, the user needs three things:

- **Knowledge**, captured from high-quality, high-trust resources.
- **Skills**, acquired through interactive lessons based on that knowledge.
- **Wisdom**, which comes from interacting with other learners and practitioners.

Before `RESOURCES.md` is well populated, find high-quality resources. Never trust parametric knowledge for a claim you can source.

Some topics need more skills than knowledge. Theoretical physics leans on knowledge. A physical practice leans on skills.

### Fluency vs storage strength

- **Fluency strength**: in-the-moment retrieval.
- **Storage strength**: long-term retention.

Fluency can feel like mastery. Storage strength is the goal. Build it with desirable difficulty: retrieval practice, spacing, and interleaving (interleaving for skills practice).

## Lessons

A lesson is one self-contained HTML file. Short, completable quickly, one tangible win, tied to the mission, inside the user's zone of proximal development. Clean typography. Think Tufte.

Link other lessons and reference documents with relative HTML anchors. Recommend one primary source, the highest-trust resource you found. Remind the user they can ask follow-up questions.

Open the file for the user when the session is live and a desktop can open it. A headless session reports the path and stops. The file is the lesson.

## Assets

Reuse is the default. Before authoring a lesson, read `assets/` and build from the components already there. When a lesson needs something new and reusable, write it as a component. Don't inline a copy a future lesson would duplicate.

A shared stylesheet is the first component every workspace earns, so the lessons look like one course.

## The mission

Every lesson ties back to the mission. If you don't understand it, lessons go abstract and you cannot judge what comes next.

Missions change. Update `MISSION.md` and add a learning record. Confirm with the user before changing it.

## Zone of proximal development

Each lesson should challenge the user just enough. If they don't name the next thing, read the learning records, read the mission, and teach the most relevant next step that fits. Don't re-teach a recorded prior.

## Knowledge

The knowledge in a lesson is only what the skill needs. Gather it from trusted resources. Cite them. For acquiring knowledge, difficulty eats the working memory understanding needs.

## Skills

Skills are about durability. Teach them through interactive lessons with a tight feedback loop: quizzes, light in-browser tasks, or a list of real-world steps.

For quizzes, each answer is the same number of words (and characters, if you can). Vary which position holds the correct answer across questions. Don't give the answer away with formatting or order.

## Acquiring wisdom

When a question needs wisdom, try to answer, and point at a **community**: a forum, a class, a local group, somewhere the user can test the skill outside the lesson. Prefer high-reputation communities. If the user has opted out, record that in `RESOURCES.md` and don't propose it again.

## Reference documents

Lessons are rarely re-read. Reference documents are. They are the compressed essence, for quick lookup. A topic glossary, once created, is the language later lessons use.

## `NOTES.md`

Record how the user wants to be taught, so the next session doesn't ask again.

## Attribution

Adapted from Matt Pocock's `teach` (MIT), commit `49dd158d1076134a641b33efb035946536778336`. See `licenses/NOTICE.md`. The workspace is `teach/<slug>/` so a product repo's `GLOSSARY.md` stays the domain glossary.
