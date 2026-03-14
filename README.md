# /autofix

autonomous fix-and-verify loop for claude code.

give it a root cause. it designs a fix, writes its own validation tests, applies the fix, runs the tests. if tests fail - it re-diagnoses and tries a different approach. max 3 cycles. chains with [/rootcause](https://github.com/ecstatic-pirate/rootcause) for a full diagnose → fix → verify pipeline.

## how it works

1. takes a root cause (from /rootcause or from you)
2. designs validation tests *before* writing the fix
3. applies the fix on a temporary git branch
4. runs the tests
5. if tests fail → re-diagnoses → tries again (max 3 cycles)
6. if all cycles fail → reverts everything, reports what was tried

## install

copy `SKILL.md` to `~/.claude/skills/autofix/SKILL.md`

then use it:

```
/autofix "API_KEY was cleared in deploy config - need to remove the override"
/autofix "rate limiter crashes when Redis is unreachable"
/autofix --from-rootcause    # reads the last /rootcause report
```

## the loop

same DNA as karpathy's autoresearch - but for fixing instead of optimization:

- **tests before fix** - validation designed before code is written, keeps the check honest
- **git branch isolation** - all work on a temporary branch, clean revert on failure
- **re-diagnosis on failure** - doesn't retry blindly, figures out why the fix didn't work
- **max 3 cycles** - escalates to human when genuinely stuck

## the chain

`/rootcause` finds the problem (read-only) → `/autofix` ships the fix (read-write). describe a symptom, walk away.

## license

MIT
