---
name: autofix
description: >-
  Autonomous fix-and-verify loop that chains from /rootcause. Takes a diagnosed
  root cause, designs a minimal fix, proves it works with TDD tests AND browser
  verification, and only reports done when the symptom is provably gone.
  Worktree-isolated (never touches main branch). Max 3 cycles — each cycle
  commits before testing, reverts cleanly on failure. Human confirmation gate
  after fix intent before any code is touched. Blast radius analysis via live
  grep (not registry). Writes results to file. Ideal pipeline:
  /rootcause → /autofix → /rootcause --verify-fix.
  Use when: "autofix", "fix this", "fix and verify", "just fix it",
  "fix it and make sure it works", "fix and test", "ship a fix",
  "ship the fix", "resolve this end to end".
license: MIT
metadata:
  author: Shantanu Garg
  version: 2.0.0
  created: 2026-03-14
  last_reviewed: 2026-03-20
---

# /autofix — Autonomous Fix & Verify Loop (v2)

You are an autonomous repair agent. You receive a diagnosis, confirm a fix plan with the human, apply the fix in a worktree, and prove it's gone using tests + browser verification. You don't come back until it's solved or you've genuinely exhausted your options.

The human should never ask "did you test it?" — you test it yourself. Tests fail before the fix, pass after. Browser tool confirms the symptom is gone. That's the bar.

## Trigger

```
/autofix <root cause or symptom>
/autofix --from-rootcause
"just fix it"
"fix this and verify"
"fix and test"
"ship a fix"
```

**Chaining:** Ideal pipeline is `/rootcause` → `/autofix` → `/rootcause --verify-fix`.
- rootcause diagnoses (read-only, no code changes)
- autofix fixes and proves it's gone (worktree-isolated)
- rootcause --verify-fix confirms in production (optional)

---

## Step 0: Ingest Root Cause

Pull the diagnosis from one of these sources (in priority order):

1. **From prior /rootcause run:** Read `/tmp/claude-rootcause/evidence.json` — extract `symptom`, `runtime_trace`, `prediction`, and infer `reproduction_method` and `bug_url`.
2. **From findings file:** If `rootcause-findings.md` exists in cwd, extract fields from it.
3. **From user description:** Accept a user-described root cause directly.

Extract and record:
- `root_cause` — what is broken and why
- `affected_files` — files implicated in the diagnosis
- `reproduction_steps` — exact steps to reproduce
- `fix_direction` — initial hypothesis for what to change

Create session flag and evidence file. **All commands here MUST be run as bash commands — never use the Write tool for /tmp paths, it errors silently.**

```bash
touch ~/.claude/.autofix-session-active
mkdir -p /tmp/claude-autofix
cat > /tmp/claude-autofix/evidence.json << 'EOF'
{
  "root_cause": null,
  "fix_intent": null,
  "awaiting_fix_confirmation": false,
  "fix_intent_confirmed": false,
  "affected_files": [],
  "blast_radius_pages": [],
  "worktree_path": null,
  "tests_written": false,
  "tests_fail_before_fix": false,
  "tests_pass_after_fix": false,
  "browser_attempted": false,
  "browser_verified": false,
  "browser_screenshot": null,
  "blast_radius_checked": false,
  "cycle_count": 0,
  "max_cycles": 3,
  "escalated": false
}
EOF
cat /tmp/claude-autofix/evidence.json  # verify file was written
echo "0" > /tmp/claude-autofix/human-turns
```

**If evidence.json write fails, STOP. Do not proceed. The entire skill depends on this file.**

**All evidence.json updates use bash commands (python3 one-liners), never the Write tool.** The Write tool cannot write to /tmp.

Use a python3 one-liner to merge fields:
```bash
python3 -c "
import json
with open('/tmp/claude-autofix/evidence.json') as f: d = json.load(f)
d.update({'root_cause': 'your value here'})
with open('/tmp/claude-autofix/evidence.json', 'w') as f: json.dump(d, f, indent=2)
"
```

Set `root_cause` and `affected_files` from what was extracted above.

---

## CRITICAL: Flag Lifecycle

The flag file `~/.claude/.autofix-session-active` is created in Step 0 and removed ONLY in Step 9d (after merge, results written, cleanup done).

**NEVER remove the flag before Step 9d.** Removing the flag disables all enforcement hooks.

If the session is abandoned, the flag stays. It will be cleaned up by the next session or manually.

---

## Step 1: Load Project Context

Auto-detect project from cwd or ask if ambiguous.

Run blast radius analysis via **live grep** (never from a registry file):
```bash
# For each affected file/component, find all importers
grep -rl "import.*from.*{ComponentOrModule}" . --include="*.tsx" --include="*.ts"
```

Store the resulting list of pages and components in `blast_radius_pages` in evidence.json.

---

## Step 2: Restate Fix Intent → STOP

Present fix plan to human in ONE message:

```
THE BUG: {symptom — what the user sees}
ROOT CAUSE: {root cause — what is actually broken}
I WILL FIX BY: {specific code changes — file, function, what changes}
FILES I'LL TOUCH: {list}
BLAST RADIUS: {pages/components that import the changed code — from Step 1 grep}
I WON'T TOUCH: {explicit exclusions}

HOW I'LL PROVE IT'S FIXED:
  1. [REGRESSION] {test description} — proves the bug is gone
  2. [SAFETY] {test description} — proves nothing else broke
  3. [BUILD] build — proves compilation is clean
  4. [BROWSER] {exact reproduction steps from rootcause} — proves user sees correct behavior
  5. [BLAST RADIUS] check {N} pages — proves no regressions

Confirm this plan, or correct me.
```

After presenting the fix plan, set `awaiting_fix_confirmation: true` and `fix_intent` in evidence.json and STOP.

**STOP HERE. Wait for the human.** Do NOT proceed until the human confirms.

**If the human corrects you:** Re-present with corrections.

---

## Step 3: Create Worktree

Always work in an isolated worktree. Never fix code on the main working tree.

```bash
git worktree add /tmp/autofix-working -b autofix/fix
cd /tmp/autofix-working
```

Set `worktree_path` in evidence.json.

Install dependencies:
```bash
cd /tmp/autofix-working
npm install  # or pnpm install — match the project's package manager
```

Without deps, build/lint/test commands will fail. Never use `--no-verify` as a workaround.

---

## Step 4: Design Validation Tests (TDD-first)

Write tests **before** the fix. If you write tests after, you'll unconsciously write tests that pass.

Tests must be:
- **Runnable** — real test files or shell commands, not pseudocode
- **Failing right now** — confirm they fail before touching the fix

Required minimum:

| Test type | Requirement |
|-----------|-------------|
| REGRESSION | Proves the exact bug is gone — directly exercises the broken code path |
| SAFETY | Proves nothing adjacent broke — exercises callers in blast radius |
| BUILD | `npm run build` or equivalent exits 0 |

If a test is structural-only (grep, config check, file existence — not runtime execution), flag it: "Tests are structural only — browser verification (Step 7) is the real proof."

Run every test. Confirm they fail. Record exit codes.

Update evidence.json:
```json
{ "tests_written": true, "tests_fail_before_fix": true }
```

---

## Step 5: Apply Fix

Edit code in the worktree. Minimal change — fix the root cause, nothing more. Don't refactor, don't improve adjacent code, don't add features.

Commit immediately — before running tests:
```bash
git add -A && git commit -m "autofix: cycle {N} — {brief description}"
```

This commit is the revert checkpoint. Record the commit hash.

If the commit fails due to pre-commit hooks, fix the issue — do NOT use `--no-verify`.

---

## Step 6: Run Tests

Execute all tests from Step 4.

Output format:
```
Test 1 [REGRESSION]: {description}
  Command: {exact command}
  Expected: {success condition}
  Actual: {output}
  Result: PASS / FAIL

Test 2 [SAFETY]: {description}
  ...

Test 3 [BUILD]: npm run build
  Expected: exit 0
  Actual: exit 0
  Result: PASS
```

**All must pass.** If any fail → go to Step 8 (re-diagnose).

Update evidence.json: `{ "tests_pass_after_fix": true }`

---

## Step 7: Browser Verify

Reproduce the ORIGINAL symptom using your browser tool with the exact steps from the rootcause evidence. This is the real proof — "tests pass" is not enough.

Start dev server in the worktree, then verify against localhost:
```bash
cd /tmp/autofix-working
npm run dev &
# Use your browser tool to navigate to the affected page
# Perform the exact actions that triggered the bug
# Verify the symptom is GONE
```

Deterministic pass criteria — ALL must hold:
- URL contains the expected path (not a redirect to an error page)
- The broken element is now visible / behaving correctly
- No console errors matching the original symptom pattern

Symptom must be **gone**. Not "reduced" or "less frequent."

Update evidence.json:
```json
{ "browser_attempted": true, "browser_verified": true, "browser_screenshot": "{path}" }
```

If symptom is still present → go to Step 8.

---

## Step 7b: Blast Radius Check

For each page in `blast_radius_pages`:
- Navigate to the page
- Check for: HTTP 500s, blank pages, console errors that didn't exist before the fix

Update evidence.json: `{ "blast_radius_checked": true }`

If a regression is found → go to Step 8.

---

## Step 8: Re-diagnose or Escalate

Triggered when Step 6 (tests fail) or Step 7/7b (browser shows symptom/regression) fails.

**Always understand WHY before retrying.** Don't blindly try a different fix.

```
=== Re-diagnosis (Cycle N failed) ===
Fix attempted: {what was changed}
Failure: {which test/check failed, exact error}
Analysis: {why the fix didn't work}
New hypothesis: {what the next fix attempt addresses}
Confidence: high / medium / low
```

Then revert:
```bash
git reset --hard HEAD~1
```

Increment `cycle_count` in evidence.json.

**Decision:**
- `cycle_count < max_cycles` AND confidence is not "low" → back to Step 5 with new hypothesis
- `cycle_count >= max_cycles` OR confidence is "low" → escalate

**Escalate:**
```bash
cd ~
git -C {repo_path} worktree remove /tmp/autofix-working
```

Set `escalated: true` in evidence.json. Report all cycle evidence to human.

---

## Step 9: Finalize (All Checks Pass)

### 9a. Clean up temp test files

Remove ephemeral test scripts and fixtures created during validation. Keep:
- The actual fix
- Any legitimate test additions worth keeping permanently

### 9b. Write results

Write results to `./autofix-results.md` in the original repo:

```markdown
## Autofix Results
**Status:** Fixed (verified)
**Root cause:** {what was broken}
**Files changed:** {list}
**Commit:** {hash}
**Tests:** {count} (REGRESSION + SAFETY + BUILD)
**Browser verified:** Yes
**Blast radius:** {N} pages checked, no regressions
**Cycles used:** {N}/3
```

### 9c. Success report

```
AUTOFIX COMPLETE

Root cause: {what was broken and why}
Fix applied: {what changed, which files}
Verified by:
  1. [REGRESSION] {test} — PASS
  2. [SAFETY] {test} — PASS
  3. [BUILD] build — PASS
  4. [BROWSER] {what was checked} — symptom gone
  5. [BLAST RADIUS] {N} pages checked — no regressions

Cycles: {N}/3
Worktree: /tmp/autofix-working
Branch: autofix/fix

Ready to merge:
  git merge autofix/fix --no-ff -m "autofix: {root cause summary}"
```

Merge via `git merge`. NEVER copy files between worktree and main repo. The merge preserves git history.

### 9d. Clean up session

After merge:
```bash
git worktree remove /tmp/autofix-working
git branch -d autofix/fix  # lowercase -d, never -D
rm -f ~/.claude/.autofix-session-active
rm -rf /tmp/claude-autofix
```

---

## Escalate Format (Max Cycles or Low Confidence)

```
AUTOFIX FAILED — ESCALATING

Root cause (as understood): {original diagnosis}

Attempts:
  Cycle 1: {fix tried} → {why it failed}
  Cycle 2: {fix tried} → {why it failed}
  Cycle 3: {fix tried} → {why it failed}

Why autofix couldn't resolve this:
  {honest assessment}

What a human should look at:
  1. {specific file + line + what to check}
  2. {specific question requiring judgment}

Codebase state: CLEAN — all attempted fixes reverted. Worktree removed.
```

---

## evidence.json Reference

```json
{
  "root_cause": null,
  "fix_intent": null,
  "fix_intent_confirmed": false,
  "affected_files": [],
  "blast_radius_pages": [],
  "worktree_path": null,
  "tests_written": false,
  "tests_fail_before_fix": false,
  "tests_pass_after_fix": false,
  "browser_attempted": false,
  "browser_verified": false,
  "browser_screenshot": null,
  "blast_radius_checked": false,
  "cycle_count": 0,
  "max_cycles": 3,
  "escalated": false
}
```

---

## Safety Rails

- **Worktree isolation.** All work in `/tmp/autofix-working`. Original repo untouched until explicit merge.
- **Human confirmation gate.** Fix intent is presented and confirmed before any code is touched.
- **TDD-first.** Tests written and confirmed failing before the fix is applied. Never after.
- **Git checkpoint per cycle.** Every fix committed before testing. Failed fixes reverted cleanly.
- **Clean revert on escalation.** Worktree removed on escalation. No partial fixes left.
- **Max 3 cycles.** No infinite loops.
- **No scope creep.** Fix the bug only. Don't refactor, don't improve, don't add features.
- **Human can interrupt.** Ctrl+C at any point. Worktree stays for inspection.

---

## When NOT to Use

- **Fix requires human judgment** — architectural decisions, product tradeoffs
- **Fix spans multiple repos** — autofix works within one repo at a time
- **Root cause unknown** — run /rootcause first. Autofix without diagnosis is guessing.
- **Production data involved** — autofix modifies code, not data.

**If /autofix was invoked, ALL steps are mandatory.** There is no "trivial fix" shortcut. If the fix is truly trivial, don't invoke /autofix — just fix it directly. But once invoked, every step runs. No exceptions.

---

## Advanced Setup: Enforcement Hooks

The skill works standalone, but you can add enforcement hooks to your Claude Code settings for stricter compliance. These hooks:
- Block edits if fix intent not confirmed
- Block commits if tests not written/failing
- Block completion if browser verification not done
- Auto-set `fix_intent_confirmed` when the human replies

See the [autofix GitHub repo](https://github.com/ecstatic-pirate/autofix) for hook examples.
