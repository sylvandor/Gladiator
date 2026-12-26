#!/usr/bin/env bash
# Human-in-the-loop reproduction loop.
# Adapted from Matt Pocock's diagnosing-bugs (MIT), commit 49dd158d1076134a641b33efb035946536778336.
# The agent does not execute this file. A headless session never runs this read loop.
# It writes the steps into questions/<slug>.md and stops.
# The human copies this file, edits the steps below, runs it, and pastes the
# `--- Captured ---` block back.
#
# Usage (human, in a terminal):
#   bash hitl-loop.template.sh
#
# Two helpers:
#   step "<instruction>"          → show instruction, wait for Enter
#   capture VAR "<question>"      → show question, read response into VAR
#
# At the end, captured values are printed between `--- Captured ---` markers.
# The human pastes that block back. The agent does not run `read`.
#
# `capture` prints its value in that block. Capture observations.
# Leave signing in to the human as a `step`.

set -euo pipefail

step() {
  printf '\n>>> %s\n' "$1"
  read -r -p "    [Enter when done] " _
}

capture() {
  local var="$1" question="$2" answer
  printf '\n>>> %s\n' "$question"
  read -r -p "    > " answer
  printf -v "$var" '%s' "$answer"
}

# --- edit below ---------------------------------------------------------

step "Open the app at http://localhost:3000 and sign in."

capture ERRORED "Click the 'Export' button. Did it throw an error? (y/n)"

capture ERROR_MSG "Paste the error message (or 'none'):"

# --- edit above ---------------------------------------------------------

printf '\n--- Captured ---\n'
printf 'ERRORED=%s\n' "$ERRORED"
printf 'ERROR_MSG=%s\n' "$ERROR_MSG"
