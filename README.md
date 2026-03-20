# /autofix

autonomous fix-and-verify loop for claude code.

give it a root cause. it designs a fix, writes validation tests *before* writing the fix, applies the fix in a worktree, runs the tests, verifies in a browser. if tests fail — it re-diagnoses and tries a different approach. max 3 cycles. chains with [/rootcause](https://github.com/ecstatic-pirate/rootcause) for a full diagnose → fix → verify pipeline.

## install

```
npx autofix-skill
```

that's it. the skill is now at `~/.claude/skills/autofix/SKILL.md`.

then use it:

```
/autofix "rate limiter crashes when Redis is unreachable"
/autofix --from-rootcause
"just fix it"
```

### manual install

```
mkdir -p ~/.claude/skills/autofix
cp SKILL.md ~/.claude/skills/autofix/SKILL.md
```

## the loop

1. **ingest root cause** — from /rootcause evidence, findings file, or user description
2. **blast radius** — live grep to find everything that imports the affected code
3. **confirm fix plan** — human gate before any code is touched
4. **worktree isolation** — all work on a temporary git branch
5. **TDD-first** — validation tests written *before* the fix, confirmed failing
6. **apply fix** — minimal change, committed immediately as revert checkpoint
7. **run tests** — all must pass
8. **browser verify** — reproduce the original symptom, confirm it's gone
9. **blast radius check** — verify no regressions on affected pages
10. **finalize** — merge, write results, clean up

if any step fails → re-diagnose → retry (max 3 cycles). if all cycles fail → revert everything, report what was tried.

## the chain

```
npx rootcause-skill
```

`/rootcause` finds the problem (read-only) → `/autofix` ships the fix (worktree-isolated, TDD-first). describe a symptom, walk away.

## key principles

- **tests before fix** — validation designed before code is written, keeps the check honest
- **worktree isolation** — all work on a temporary branch, clean revert on failure
- **human confirmation gate** — fix plan presented and confirmed before any code is touched
- **re-diagnosis on failure** — doesn't retry blindly, figures out why the fix didn't work
- **max 3 cycles** — escalates to human when genuinely stuck

## license

MIT
