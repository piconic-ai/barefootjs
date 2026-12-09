---
name: triage-issues
description: >-
  Maintain the BarefootJS issue backlog. Read the Triage Lint report, fold symptom comments
  into root-cause trackers, flip `needs-design` to `ready`, adopt untracked silent registry
  entries, and close trackers whose closing rule holds. Use for "triage the issues", "tidy
  the backlog", "fold the tracker comments", or a failing Triage Lint run. Not for filing a
  new issue (create-issues) or fixing one (implement-issues).
---

# Triage issues

The backlog is organised by **root-cause trackers** (label `tracker`), not by symptom.
Agents append evidence to trackers as comments (append-only, because parallel agents
overwrite each other's edits); triage is the single-writer pass that turns those
comments into checklist items and keeps each tracker's state honest. The rules live in
`.agents/skills/implement-issues/SKILL.md`, section "Findings outside this PR's scope";
the label contract is enforced by `scripts/lib/triage-lint.ts`.

Do this pass **one agent at a time**: it edits tracker bodies, which nobody else may
do concurrently. Use `gh` subcommands (REST), not `gh api graphql`. Write issue and
comment text in English; report to the user in Japanese.

## 1. Read the state

```
GITHUB_TOKEN=$(gh auth token) GITHUB_REPOSITORY=piconic-ai/barefootjs bun scripts/ci/triage-lint.ts
```

Read-only. It prints (a) label-contract findings and (b) `silent` registry entries that
no open tracker mentions. The same report is in the daily "Triage Lint" job log (the
"Nightly: Triage Lint" issue only carries the verdict). Then list the trackers:

```
gh issue list --label tracker --state open --json number,title,labels,comments
```

## 2. Fix label-contract findings

Each finding names an issue and the missing or doubled label. Fix with
`gh issue edit <n> --add-label ... --remove-label ...`. Do not guess a contract label
for a bug you have not understood: `contract:silent` (wrong output, no diagnostic),
`contract:loud` (error or refusal), `contract:reference` (Hono is wrong). Read the issue
and, if needed, its fixture.

## 3. Adopt untracked silent registry entries

An entry listed as uncovered is a known defect no tracker owns. For each:

1. Read `packages/adapter-tests/limitations/<id>.ts` and its fixture.
2. Find the tracker whose root cause it is an instance of. If one fits, append a
   comment there: the registry id, one line of symptom, and one line of why it belongs.
   Mark an uncertain assignment as such.
3. If no tracker fits, route the entry through the filing rules in
   `.agents/skills/create-issues/SKILL.md`, one entry or several sharing a cause. A
   nameable root cause gets a **tracker** (body shape in section 4 there), even for a
   single entry. A registry entry must be carried by a tracker, because Triage Lint
   reads only tracker bodies and comments: an entry filed as a standalone issue would
   come back as uncovered on every pass. So an entry whose cause is not yet analysed
   also gets a tracker, `needs-design`, whose Root cause says it is unanalysed and whose
   first Acceptance item is a root-cause note: a short document at a path the tracker
   names (a section of `spec/`), written by a PR. That note is the "design note" of
   step 6, so merging it is what allows the flip to `ready`, even when it only
   records that the path is clear. The entry already has a fixture,
   so it is never `needs-repro`; choose the readiness from the work that remains
   (`needs-design` if a decision or analysis is missing, `ready` if a path exists).

## 4. Fold symptom comments into each tracker

For each open tracker with comments you have not folded:

1. Read the body and every comment. A symptom comment is **pending** when its link is
   not listed in any earlier fold record (step 5); do not use "comments after the last
   record", because a comment can land between reading and posting the record.
2. For each comment, decide its disposition:
   - **Add**: a new symptom. Add a checklist line under "Symptoms" with the registry id
     and the repro code in a `<details>` block (a registry id alone can be graduated
     away, so the body must keep the repro).
   - **Duplicate**: already a checklist item. Drop it, citing the item.
   - **Not an instance**: wrong tracker. Move it (comment on the right tracker) and drop
     here, citing where.
   - **Unverified** (`needs-repro`): add it as an unchecked item marked unverified, or
     drop it with a reason if it will not be pursued.
3. Edit the body once per tracker (`gh issue edit <n> --body-file <file>`), rewriting
   text rather than annotating corrections: no strikethrough, the edit history holds the
   story. Keep the tracker's Root cause, Target and Acceptance unchanged unless a symptom
   shows them wrong; if it does, say so in the fold comment.
4. If a folded symptom has an old standalone issue still open, close it with a comment
   linking the tracker item (`gh issue close <n> --comment ...`; the work is carried by
   the tracker, so use the "duplicate" or "not planned" close reason).

## 5. Record the fold

Post **one comment per tracker** after editing the body: a list of the folded comments
(link each) with its disposition ("→ checklist item", "duplicate of …", "moved to #N",
"dropped: reason"). This is what makes the closing rule checkable: every symptom comment
must appear in a fold record.

## 6. Advance tracker state

- `needs-design` → `ready` only when the design note the tracker names is **merged** (a
  merged PR into `spec/` or the named location; for a tracker adopted in step 3 with an
  unanalysed cause, that note is its root-cause note). Flip with
  `gh issue edit <n> --remove-label needs-design --add-label ready`, and say which PR
  settled it. A tracker without a named design note: add the sentence before flipping.
- A `ready` tracker may be handed to an agent ("fix tracker #N"). A `needs-design`
  tracker is not.
- **Close a tracker** only when all three hold: its listed pins are graduated (ideally
  in one PR for the class); every symptom comment is in a fold record as folded-and-resolved
  or dropped with a reason; and every completion criterion in its "Acceptance" or "Done
  when" section is met. Graduating the pins alone does not close it. When closing, list
  the PRs that settled each item.
- Priority when several trackers are ready: a security or silent-wrong-output class with
  a known rule first, then the largest `silent` count, then the rest. Do not reorder
  `needs-design` trackers by guessing their design.

## 7. Report

Report to the user (Japanese): lint findings fixed, entries adopted and where, symptoms
folded per tracker, state changes with the PR that justified each, trackers closed, and
anything left undecided (name the decision needed, not a vague "needs thought").
Re-run the lint once at the end; it should be clean.

## Out of scope

- Reproducing, fixing or designing anything: triage only organises. A symptom without a
  fixture stays unverified.
- Automatically triaging other people's issues: the volume is small; read each outside
  report, reproduce it as a fixture when you can, then fold it as above.
