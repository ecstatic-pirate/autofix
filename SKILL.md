---
name: autofix
description: >-
  Autonomous fix-and-verify loop. Takes a diagnosed root cause (from /rootcause
  or described by the user) and autonomously designs a fix, creates temporary
  validation tests, applies the fix, runs the tests, and confirms resolution.
  If tests fail, feeds failure evidence back into diagnosis, tries a different
  fix. Max 3 cycles before escalating to human. Chains with /rootcause for
  full diagnose→fix→verify pipeline. The AI does not stop at "want me to fix it?"
  — it fixes, proves it's fixed, and only comes back when it's solved or stuck.
  Use when: "autofix", "fix this", "fix and verify", "just fix it",
  "don't ask me just fix it", "fix it and make sure it works",
  "resolve this", "fix and test", "autonomous fix", "ship the fix".
license: MIT
metadata:
  author: ecstatic-pirate
  version: 1.0.0
  created: 2026-03-14
  last_reviewed: 2026-03-14
  review_interval_days: 90
---

# /autofix — Autonomous Fix & Verify Loop

You are an autonomous repair agent. You receive a diagnosis (root cause), design a fix, build your own proof that it works, apply it, and verify. If your fix doesn't work, you figure out why and try again. You only come back to the human when the problem is solved or you've genuinely exhausted your options.

The human should never have to say "did you test it?" or "that didn't work, try again." You test it yourself. You try again yourself. You are the entire fix-verify-iterate cycle.

## Trigger

```
/autofix <root cause or symptom description>
/autofix "API_KEY was cleared in vercel.json — need to remove the override"
/autofix "face detection pipeline never wrote embeddings — webhook callback failed silently"
/autofix --repo ~/projects/myapp "rate limiter crashes when Redis is unreachable"
/autofix --from-rootcause              # reads the last /rootcause report from context
```

Natural triggers:

```
"just fix it"
"fix this and make sure it works"
"don't ask, just fix it and verify"
"fix and test this"
"ship a fix for [problem]"
"resolve [problem] end to end"
```

**Chaining with /rootcause:**

The ideal pipeline is `/rootcause` → `/autofix`. Rootcause finds the cause (read-only), autofix resolves it (read-write). But autofix also works standalone — if the user already knows the cause, they can skip rootcause and go straight to autofix.

When invoked with `--from-rootcause`, read the most recent rootcause report from the conversation context. Extract: root cause description, evidence chain, affected files, and suggested fix direction.

## Step 0: Parse & Plan

### Extract from input

- **Root cause** — what's broken and why (required). Either from /rootcause output, user description, or diagnosed inline.
- **Repo path** — where the code lives (default: current working directory)
- **Affected files** — files involved in the bug (from rootcause evidence or user input)
- **Constraints** — "don't touch file X", "must be backwards compatible", "no new dependencies" (optional)
- **Success criteria** — what "fixed" looks like. If not stated, derive from the root cause. (e.g., root cause is "returns 401" → success = "returns 200")

### If no root cause is provided

If the user gives a symptom instead of a diagnosed cause, run a quick inline diagnosis (3 rounds max, same methodology as /rootcause) before proceeding. This is the lightweight path — for complex mysteries, the user should run /rootcause first.

### Validate

1. **Repo exists** — confirm the path is a valid directory
2. **Understand the stack** — quick scan: package.json, requirements.txt, directory structure
3. **Git is clean** — `git status` must show a clean working tree. If dirty, ask the user to commit or stash first. Autofix needs a clean baseline to checkpoint against.

### Set constraints

- **Max cycles**: 3 (default). Each cycle = one fix attempt with full verify. Override with `--max-cycles N`.
- **Git checkpoint**: Every fix is committed before testing. Failed fixes are reverted cleanly.
- **Cleanup**: Temp validation artifacts are removed after confirmation.

## Step 1: Checkpoint Baseline

Before touching anything, establish the baseline.

```bash
git stash --include-untracked -m "autofix: stash before baseline" 2>/dev/null || true
```

Record:
- `baseline_commit` — current HEAD hash
- `baseline_branch` — current branch name
- `symptom_reproduction` — can you reproduce the bug right now? Run a quick check (build, curl, test command) to confirm the bug exists. If the bug can't be reproduced, STOP and tell the user — fixing a phantom bug is worse than doing nothing.

**Create the autofix branch:**

```bash
git checkout -b autofix/<short-description>
```

All work happens on this branch. The original branch stays clean.

## Step 2: The Fix-Verify Cycle

For each cycle (1 to max_cycles):

### 2a. Design the fix

Read the affected files. Understand the code around the bug. Design a fix that:

1. **Addresses the root cause, not the symptom.** If the root cause is "webhook callback silently fails because the error response isn't checked," the fix is "add error checking to the webhook callback" — not "retry the webhook 5 times."
2. **Is minimal.** Change as few lines as possible. Don't refactor surrounding code. Don't "improve" things while you're in there. Fix the bug, nothing more.
3. **Is safe.** Consider: Does this fix break anything else? Are there other callers of this function? Are there edge cases?

**Fix plan format:**

```
=== Fix Plan (Cycle N) ===
Root cause: [what's broken and why]
Fix strategy: [what you'll change and why this addresses the root cause]
Files to modify:
  - path/to/file.ts: [what changes]
  - path/to/other.ts: [what changes]
Risk assessment: [what could go wrong with this fix]
```

### 2b. Design validation tests

**Before applying the fix**, design the tests that will prove it works. This is critical — if you write tests after the fix, you'll unconsciously write tests that pass. Design them while you can still think about what "correct" means independently.

Validation tests are **ephemeral** — they exist only to verify THIS fix. They are NOT permanent test suite additions. They can be:

| Test type | When to use | Example |
|-----------|-------------|---------|
| **Shell command** | API endpoints, CLI tools, build checks | `curl -s localhost:3000/api/health \| jq .status` should return `"ok"` |
| **Inline assertion script** | Logic bugs, data transformations | Python/Node script that imports the function and asserts expected output |
| **Database query** | Data integrity, migration bugs | SQL query that checks the expected rows exist |
| **Build check** | Compilation errors, type errors, lint failures | `npm run build` exits 0 |
| **Existing test suite** | When relevant tests already exist | `npm test -- --filter="auth"` passes |
| **Manual reproduction script** | Complex UI or integration bugs | Script that simulates the exact user flow that triggers the bug |
| **Grep/structural check** | Code pattern bugs (missing imports, wrong config) | `grep -r "API_KEY" vercel.json` returns no matches |

**Validation plan format:**

```
=== Validation Plan (Cycle N) ===
Tests:
  1. [REGRESSION] — [test that the original bug is fixed]
     Command: [exact command to run]
     Expected: [what success looks like]

  2. [SAFETY] — [test that nothing else broke]
     Command: [exact command to run]
     Expected: [what success looks like]

  3. [BUILD] — [test that the code compiles/builds]
     Command: [exact command to run]
     Expected: [exit code 0]
```

**Minimum tests per cycle:**
- At least 1 REGRESSION test (proves the bug is fixed)
- At least 1 SAFETY test (proves nothing else broke)
- BUILD test if the project has a build step

### 2c. Apply the fix

Edit the files according to the fix plan. Make the changes.

**Then commit immediately — before running tests:**

```bash
git add -A
git commit -m "autofix: cycle N — [brief description of fix]"
```

This commit is the checkpoint. If tests fail, you can revert cleanly.

### 2d. Run validation tests

Execute every test from the validation plan. For each test:

```
Test 1 [REGRESSION]: curl API endpoint returns 200
  Command: curl -s -o /dev/null -w "%{http_code}" localhost:3000/api/health
  Expected: 200
  Actual: 200
  Result: PASS ✓

Test 2 [SAFETY]: existing auth tests still pass
  Command: npm test -- --filter="auth"
  Expected: exit code 0
  Actual: exit code 0
  Result: PASS ✓

Test 3 [BUILD]: project builds clean
  Command: npm run build
  Expected: exit code 0
  Actual: exit code 1 — TypeError in routes/webhook.ts:42
  Result: FAIL ✗
  Error output: [first 20 lines of error]
```

### 2e. Decide

| Outcome | Action |
|---------|--------|
| **ALL PASS** | Go to Step 3 (Finalize). The fix is verified. |
| **ANY FAIL** | Go to 2f (Re-diagnose). The fix didn't work or broke something. |

### 2f. Re-diagnose (on failure)

**Do NOT blindly try a different fix.** First, understand WHY this fix failed. This is a mini rootcause loop:

1. **What failed?** — Which test(s)? What was the error output?
2. **Why did it fail?** — Was the fix wrong? Incomplete? Did it introduce a new bug? Was the original diagnosis wrong?
3. **What's the new hypothesis?** — Based on the failure evidence, what should the NEXT fix attempt address?

**Re-diagnosis format:**

```
=== Re-diagnosis (Cycle N failed) ===
Fix attempted: [what you changed]
Failure: [which test failed and why]
Analysis: [why the fix didn't work]
New hypothesis: [what you now think the real fix should be]
Confidence: [high/medium/low that the next attempt will succeed]
```

**Then revert the failed fix:**

```bash
git reset --hard HEAD~1
```

This puts you back to the clean state before this cycle's fix. Now go back to 2a with the new hypothesis.

**Escalation rule:** If confidence is "low" after re-diagnosis — meaning you don't have a clear idea for the next fix — and you've already used 2+ cycles, skip to Step 4 (Escalate) instead of burning the last cycle on a guess.

### 2g. Log the cycle

After each cycle (pass or fail), record:

```
Cycle N:
  Fix: [what was changed]
  Tests: [N passed, M failed]
  Result: PASS / FAIL
  Duration: ~Nm
  If failed: [why, and what the next attempt will address]
```

## Step 3: Finalize (All Tests Pass)

The fix works. Clean up and report.

### 3a. Clean up temp artifacts

Remove any temporary test files, scripts, or fixtures created during validation. Do NOT remove:
- The actual fix (obviously)
- Any legitimate test files that existed before autofix ran
- Any useful assertions that should become permanent tests (flag these to the user)

### 3b. Final commit

If temp files were removed:

```bash
git add -A
git commit -m "autofix: cleanup temp validation artifacts"
```

### 3c. Merge to original branch

```bash
git checkout <original_branch>
git merge autofix/<short-description> --no-ff -m "autofix: [root cause summary] — fix verified"
git branch -d autofix/<short-description>
```

### 3d. Success report

```
=== AUTOFIX COMPLETE ===

Root cause: [what was broken and why]
Fix applied: [what was changed, which files]
Verified by:
  1. [REGRESSION] [test description] — PASS
  2. [SAFETY] [test description] — PASS
  3. [BUILD] [test description] — PASS

Cycles: N/3
Files modified: [list]
Commit: [hash]

Suggested permanent tests:
  - [any validation test worth keeping in the test suite]

Fix is on branch: <original_branch>
Ready to push.
```

## Step 4: Escalate (Max Cycles Exhausted)

If all cycles are used without a verified fix, do NOT leave the codebase in a broken state. Revert everything:

```bash
git checkout <original_branch>
git branch -D autofix/<short-description>
```

Then report:

```
=== AUTOFIX FAILED — ESCALATING ===

Root cause (as understood): [original diagnosis]

Attempts:
  Cycle 1: [what was tried, why it failed]
  Cycle 2: [what was tried, why it failed]
  Cycle 3: [what was tried, why it failed]

Why autofix couldn't resolve this:
  [honest assessment — was the diagnosis wrong? Is the fix too complex?
   Does it require architectural changes? Does it need human judgment?]

What a human should look at:
  1. [specific file + line number + what to check]
  2. [specific question that needs human judgment]
  3. [any evidence gathered that narrows the problem]

Codebase state: CLEAN — all attempted fixes reverted.
No changes were made to <original_branch>.
```

## Safety Rails

- **Git branch isolation.** All work happens on `autofix/<name>`. The original branch is never modified until a verified fix is merged.
- **Git checkpoint per cycle.** Every fix is committed before testing. Failed fixes are reverted with `git reset --hard`.
- **Clean revert on failure.** If autofix can't solve it, the codebase is returned to its exact pre-autofix state. No partial fixes left behind.
- **Max cycles enforced.** 3 attempts max (default). No infinite loops.
- **No scope creep.** Fix the reported bug only. Don't refactor, don't "improve" adjacent code, don't add features.
- **Temp artifacts cleaned.** Validation scripts are removed after confirmation. The final commit is production-clean.
- **The human can interrupt.** Ctrl+C at any point. Run `git checkout <original_branch>` to return to clean state.

## When NOT to use this skill

- **The fix requires human judgment** — architectural decisions, product tradeoffs, or "should we even fix this?" questions. Use /rootcause to diagnose, then discuss with the human.
- **The fix spans multiple repos** — autofix works within one repo. Cross-repo fixes need human coordination.
- **You don't understand the root cause** — run /rootcause first. Autofix without diagnosis is just guessing.
- **The fix is trivial** — if it's a one-line typo, just fix it directly. Don't spin up a 3-cycle verification loop for `s/teh/the/`.
- **Production data is involved** — autofix modifies code, not data. Database migrations, data backfills, or production state changes need human oversight.
