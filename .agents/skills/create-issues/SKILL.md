---
name: create-issues
description: >-
  File a BarefootJS GitHub issue the right way. Route a finding to a fixture, an existing
  root-cause tracker, a standalone issue, or a new tracker, then label and write it. Use
  before running `gh issue create`, or when asked to "file an issue", "open a ticket" or
  "report this bug". Not for implementing an issue (implement-issues) or reconciling the
  backlog (triage-issues).
---

# Create issues

Most findings should not become an issue. Backlog growth came from "found while
fixing" follow-ups filed one symptom at a time, and an agent handed a single symptom
patches the symptom instead of the shared root cause. Route the finding first; create
an issue only at the end of the routing below.

The routing rules are owned by `.agents/skills/implement-issues/SKILL.md`, section
"Findings outside this PR's scope". This skill is the checklist for the moment you are
about to create one; if the two ever disagree, that section wins and this file is the
one to fix.

## 1. Route before you write anything

1. **Is it reproducible?** A fixture shows the divergence: deliver a registry entry +
   correct-output fixture + pins (`AGENTS.md`, known-limitation registry). No issue.
   Then go to step 2 to attach it to a tracker.
2. **Is there a tracker whose root cause it is an instance of?**
   `gh issue list --label tracker --state open --json number,title,body`. Read the
   candidates' "Root cause" and "Target". If one fits, **append one comment** to it
   (registry id or fixture id, one line of symptom, the repro) and stop. Do not edit the
   tracker body: parallel agents overwrite each other's edits; the triager folds
   comments later (`.agents/skills/triage-issues/SKILL.md`).
3. **Search for a duplicate** before opening anything: `gh issue list --state all
   --search "<keywords>"`, closed issues included. A closed symptom is usually folded
   into a tracker; comment on that tracker instead.
4. **Not reproduced** (hypothesis, code reading only): do not call it a defect. If a
   tracker fits, append a comment marked `needs-repro`. Otherwise open a standalone
   `needs-repro` issue (shape in section 3). The PR description alone is not enough: it is gone
   once the PR merges.
5. **No tracker fits.** Open exactly one issue, and choose its shape:
   - The **root cause is known** (you can name the decision that is made in several
     places, or is missing): open a **tracker** (below), even for a first symptom.
   - The **root cause is unknown**: open a **standalone issue** (below).

Never open an issue to record "I noticed X while doing Y" without a repro or a root
cause. An outside report (someone else's issue) is the exception: it stays an issue and
is reproduced and folded by triage.

## 2. Labels (the daily lint checks these)

Exactly one of each group; `scripts/lib/triage-lint.ts` is the source of truth.

| Group | Labels | Notes |
|---|---|---|
| Type | `bug` `enhancement` `tech-debt` `chore` `design` | One only. `performance` and `documentation` are topics, not types. |
| Readiness | `ready` `needs-repro` `needs-design` | One only. `blocked` may stand alone. |
| Contract | `contract:silent` `contract:loud` `contract:reference` | Required on every `bug`. `silent` = wrong output with no diagnostic; `loud` = fails with an error or refusal; `reference` = the Hono reference is wrong. |
| Tracker | `tracker` | Plus exactly `ready` or `needs-design`; never `needs-repro`. |

Meaning of readiness: `ready` = direction is clear and an agent can take it as is;
`needs-repro` = hypothesis only, write the fixture first; `needs-design` = a decision is
required first, no per-symptom patches.

## 3. Standalone issue body

```
## Problem
<what is wrong, one or two sentences; name the adapter(s) or layer>

## Reproduction
<minimal TSX component and props, or the fixture id once it exists>

## Expected
<the Hono reference output, or the stated contract>

## Actual
<what renders instead, or the diagnostic>
```

Add `## Notes` only for evidence a reader cannot rederive. A bug with a repro that
fits a fixture should become a fixture and a registry entry instead (step 1).

## 4. Tracker body

```
## Root cause
<the decision made in several places, or missing; one paragraph>

## Target
<what the single decision looks like after the fix; the invariant>

## Acceptance
- [ ] <observable completion criteria; the tracker closes only when all hold>

## Symptoms
- [ ] <one line> (registry: `<id>`)
  <details><summary>repro</summary> ... </details>
```

- Labels: `tracker`, a type label, `needs-design` (a design note must be merged
  before work) or `ready` (a path exists), and `contract:*` if it is a bug class.
- Put each symptom's repro in the body; a registry id alone is not enough, because an
  entry can be graduated away.
- A `needs-design` tracker names the design note it waits for (for example a section
  of `spec/`), so "ready" has a checkable meaning.

## 5. Create it

```
# standalone issue
gh issue create --title "<title>" --label <type>,<readiness>[,contract:...] --body-file <file>
# root-cause tracker: `tracker` is required, readiness is `needs-design` or `ready`
gh issue create --title "<title>" --label tracker,<type>,<needs-design|ready>[,contract:...] --body-file <file>
```

- Use `gh` subcommands (REST); avoid `gh api graphql`.
- Write issues in English. Do not reference a private repository's issue or PR in a
  public issue; put the repro code in the issue instead.
- Title: the symptom or the root-cause decision in one line, not the discovery story.
- After creating, report the number and which route you took in the PR or thread that
  triggered it.
