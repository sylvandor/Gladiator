---
name: wizard
description: Generate an interactive bash wizard that walks a human through steps only they can perform. Use when provisioning infrastructure, setting up credentials or CI secrets, walking an unfamiliar third-party dashboard, or running a one-off migration or cutover. Don't invoke this for steps the agent can perform itself.
---

# Wizard

A **wizard** is a bash script that walks a human, step by step, through a manual procedure that's tedious to do by hand and tedious to re-explain every time. It opens each URL, says exactly what to click and copy, captures the values, writes them where they belong (`.env`, GitHub secrets), confirms at every stage, and shows how many stages are left.

The UX is [template.sh](template.sh): stage-by-stage progress, confirmation gates, cross-platform URL opening (including WSL), hidden secret entry, idempotent `.env` upserts, `gh secret` / `gh variable` writes, and a closing summary. **Your job is only to scope the procedure and author its stages.** The library above the `STAGES` marker is identical in every wizard. Never hand-edit it.

A wizard is ephemeral by default: built for one run, saved under `scripts/` or a scratch path, deleted when the job is done. Commit it only when the user wants a repeatable setup path. Do not commit captured secrets. `.env` stays out of git.

Do not run the wizard. It opens browsers and blocks on human input. Do not invent secret values, and do not call `gh secret set` yourself while authoring.

## Process

### 1. Scope the procedure

Work out every manual step the human must take and every value that gets captured. Read the repo first, don't ask cold:

- For setup: `.env`, `.env.example`, `.env.*`, `README`, `docker-compose*`, framework config, and `.github/workflows/*` (every `secrets.*` / `vars.*` reference is a value the wizard must produce).
- For a migration or transition: the current state, the target state, and the irreversible actions between them.

Then confirm the ordered list of stages and the values each produces. They may add, drop, or reorder. That confirmation is the `human-in-the-loop` skill, worded so `yes` accepts the list. A headless session writes it and stops before authoring. **Done when** every stage is named in order, and for each captured value you know (a) where the human gets it, (b) where it's written (`.env`, a GitHub secret, both, or nowhere), and (c) whether it's secret.

### 2. Map each stage's journey

For each stage, write the precise path a human follows: which URL to open, what to do there, where a value is shown, which variable it fills. Where you don't know the current UI or the exact command, say so and check the docs or ask. Never invent steps that may not exist. A gap you cannot close from the docs is a blocking question.

**Done when** every stage traces to concrete instructions a stranger could follow.

### 3. Author the wizard

Copy `template.sh` to the target path. Replace the example stage with one `stage` per step, in dependency order. Use the library helpers: `stage`, `say` / `step`, `open_url`, `ask` / `ask_secret`, `write_env`, `set_secret` / `set_var`, `pause` / `confirm`. Set `TOTAL_STAGES` to the number of stages you wrote.

Hold the bar the template sets: open the URL before asking for its value, use `ask_secret` for anything secret, `write_env` every persisted value, `set_secret` only the values CI actually needs, and `confirm` before any irreversible action. Each `stage` clears the screen, so keep a stage to one focused task. Don't touch the library above the marker.

### 4. Verify and hand off

- `bash -n <script>`; run `shellcheck` if available.
- `chmod +x <script>`.
- Trace it statically: every value from step 1 is captured and lands where step 1 said, and every `set_secret` name matches a `secrets.*` reference in CI.
- Tell the user how to run it. If it's a repeatable setup path, commit it and link it from the README so the next person runs the script.

## Attribution

Adapted from Matt Pocock's `wizard` (MIT), commit `49dd158d1076134a641b33efb035946536778336`. See `licenses/NOTICE.md`. `template.sh` is the library, copied with the skill.
