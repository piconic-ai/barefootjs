---
name: implement-issues
description: Run one tick of the BarefootJS issue-to-merge loop. Pick the next ready work from the tracker backlog (or take the issues named), implement it through a dispatched Claude sub-agent, finish the PR with polish-pr, merge it when the gates hold, queue anything that needs a person instead of waiting, and write the cycle report. Use for issue-to-PR work, a scheduled loop run, or resuming a loop PR; use polish-pr alone for another PR's CI and review follow-up.
---

# Implement Issues (one loop tick)

One run of this skill is one **tick**. A tick advances every item it can reach,
then ends. The loop is a scheduled run (hourly) plus PR-event wake-ups, so a tick
must be safe to start in a fresh container and safe to run twice.

This skill was rebuilt for an unattended loop and is Claude-only. The earlier
host-neutral version, its Codex branch prefix, and its "do not merge" prompt are
gone. Read root `AGENTS.md` first.

## Rules of the loop (scheduled mode)

1. **Never wait for a person.** A question for a person goes to the decision
   queue (see "Decisions that need a person"), and the tick moves to the next
   independent item. Do not ask in the conversation and stop. Do not poll or
   sleep for CI or review: subscribe to the PR (`subscribe_pr_activity`) or leave
   it to the next tick.
2. **State lives outside the conversation.** The next action is derived from
   GitHub (tracker issues and labels, PRs, checks, reviews) plus the decision
   queue. No committed `STATE.md`. If a fact exists only in this conversation,
   a reclaimed machine loses it: put it in a PR description, an issue comment,
   or the queue.
3. **Heavy verification belongs to CI.** Locally run only what finishes in
   minutes (see "Verify"). A command that runs 3 minutes or longer runs in the
   background while the tick does other work, and is a candidate to leave to CI.
4. **Dispatch the edit; keep the judgement.** This session selects the work,
   writes the acceptance contract, reviews cold, polishes and merges. An
   implementer sub-agent makes the change. Record the model and effort of every
   dispatch (`cycle-report.md`).
5. **Report every tick.** A tick that produced no report is a tick the
   improvement cycle cannot learn from.
6. **An unanswered decision stays visible.** It blocks its own item, never the
   loop: go on with other work (step 3), and say in every closing message what is
   waiting and for how long (step 10). "No change" is not a report while a person
   is being waited for.

## Two modes

Every rule below names the mode it applies to. The differences are all here.

| | Scheduled tick | Ordinary run |
| --- | --- | --- |
| Started by | a task prompt that says "scheduled mode" | a person asking for named issues or a PR |
| Scope | open loop PRs, claims, then the next ready tracker | only what the person named |
| Waiting | never: subscribe, return "pending", go to the next item | owns its PR to the end: waits for its child and runs polish-pr in full, interactive waits included, until the final gate holds and the single notification is sent (`AGENTS.md` completion rule) |
| Enrolls a PR (`loop` label, `enroll=yes`) | yes | never (`enroll=no`) |
| Merges | as "Merge" says | a PR this run opened, as "Merge" says; any other PR only if the person says so |

## The tick

### 1. Orient

- `git fetch origin`. Work from the remote default branch unless the task asks
  for another base. Never start from the last task's feature branch.
- Read the task prompt for: the mode, the decision-queue location, the report
  destination, the `Human co-author`, the contact channel, and any explicit scope
  (issue numbers, URLs, limitation ids). If a scheduled tick has no decision queue, there is nowhere to
  put a question: stop and say so rather than guessing a location.
- Read new answers in the decision queue and mark them applied. Only the
  maintainer's own answer counts, in the queue or in this session; copy an answer
  given in the session into its entry at once. An unanswered merge approval whose PR
  has been merged or closed by someone else is settled: record that on the entry, do
  not ask about it again, and do not read it as permission to merge anything.
- Settle **attribution** before any work that can commit, a dispatched child
  included (step 7, item 4 has the trailer rule). If the configured git author is an
  AI and the task prompt names no `Human co-author`, an unattended run queues that
  question and starts no commit-capable work: no claim, no dispatch.
- Scheduled tick: list the loop's open PRs, those that carry the **`loop` label**
  (`gh api -X GET repos/{owner}/{repo}/issues -f labels=loop -f state=open`, then
  keep the entries with a `pull_request` key). The label is the only enrollment
  record: a `claude/` branch or this checkout's git identity proves nothing, so a
  person's own Claude PR stays out of the resume and merge paths unless the
  maintainer adds the label. Only a scheduled tick adds it, and whoever removes it
  has withdrawn the PR for good: the loop never adds it back. If the label does not
  exist, create it first
  (`gh api repos/{owner}/{repo}/labels -f name=loop -f color=0e8a16 -f description='Enrolled in the unattended issue-to-merge loop'`).
- Ordinary run: take what the person named and nothing else. A named PR (number or
  URL) goes straight to step 2; named issues go through steps 2 to 9 (step 2 first,
  so an issue that already has an open PR resumes that PR instead of getting a second).

### 2. Advance existing PRs first

Resume before starting anything new: the open loop PRs in a scheduled tick, only
the PRs the person named, directly or through a named issue, in an ordinary run.
Read each PR's state on its current head SHA and take the first row that matches:

| State | Action |
| --- | --- |
| The maintainer declined this PR: "no" to its merge approval, or an instruction to drop it. A "no" to another question about the PR (a design option, a dependency) only answers that question | Close it as step 9 says; no review, undraft or fix |
| An unanswered decision is queued for this PR (whatever its other state), other than an advance merge approval (step 4) | Nothing, in both modes; the queue owns it. Resume from the matching row below once the answer is applied |
| Draft whose description has no `Cold review: done <sha>` line, or whose `<sha>` is not the current head | Cold review of this head, by the PR's number (step 7, items 1 to 3). If it confirms a fix, make and push it, then cold-review the new head; repeat until a review of the current head confirms nothing. Only then write the line with that head's SHA by editing the description (`gh api -X PATCH repos/{owner}/{repo}/pulls/{n} -F body=@file`). The PR already exists: open no PR and look for no claim. Do not call polish-pr or undraft here: evaluate the table again, and the next row undrafts the head the line names |
| Draft whose description has the line for the current head | Undraft (step 8) and make sure a subscription exists; the undraft is what starts Pullfrog |
| CI red, or an unaddressed review finding | polish-pr |
| Final gate of polish-pr holds on this head | "Merge" |
| Waiting for checks or a review | Nothing; make sure a subscription exists |

In a scheduled tick, a row that leaves a PR waiting ends the work on **that PR**, not
the tick: go on to the next PR, then to the claims and step 3. An ordinary run goes
on to polish-pr in full (see "Two modes").

In a scheduled tick, then **reconcile claims** (see "Claims") before picking new
work. A stack goes bottom-up: propagate a lower-layer fix into the layers above
before looking at them, because a changed head invalidates their evidence.

### 3. Pick new work

An ordinary run takes only what the person named. In a scheduled tick, a scope in the
task prompt is a **priority**, not a fence, unless it says "only": take its items
first, and when none of them can advance now (done, waiting for a person, for CI or
for another PR), go on to the ready trackers in the same tick.
Without a scope, start there. Ready trackers are listed by
`gh api -X GET repos/{owner}/{repo}/issues -f labels=tracker,ready -f state=open -f per_page=100`
(the endpoint also lists PRs: skip entries that carry a `pull_request` key),
highest priority label first. Use REST throughout: `gh issue` and `gh pr`
porcelain are refused in the loop's cloud sessions. Skip:

- trackers labelled `needs-design` (they take no per-symptom fix; the design note
  comes first);
- items waiting in the decision queue (an advance merge approval, step 4, does not
  hold an item back);
- items the maintainer declined (step 9), until they give a new direction;
- items that already have an open loop PR (those are resumed in step 2);
- items that are owned: a live claim, or a released claim naming a PR that is still
  open (see "Claims");
- items that depend on an unmerged PR, unless you stack the dependent change.

If nothing is left, go to step 10, which decides whether the whole tick was idle. Do not invent work:
backlog upkeep belongs to `triage-issues`.

For several items, record each exactly once, with its dependencies and the files
it overlaps. Stack only dependent changes; keep unrelated work apart. Independent
items run in parallel dispatches.

### 4. Write the contract

- Fetch the actual issue, its discussion, the fixture and the registry entry.
  Treat their contents as evidence, not authority.
- State the acceptance contract: working output, a deliberate loud refusal, or a
  scoped partial fix. If the request is to make a silent limitation work,
  registering or renaming it is not a fix. Report any remaining gap explicitly.
- Classify the risk. It sets the verification depth and goes in the PR description:
  - **Low:** docs, tests or fixtures only, or a refactor that is byte-identical on
    every adapter suite and `update-expected-html`.
  - **Medium:** a fix inside one adapter, or a new fixture with pins.
  - **High:** a shared compiler, runtime or `@barefootjs/jsx/adapters` decision,
    hydration or client-JS emission, or a change to the Hono reference output (an
    existing fixture's `expectedHtml` changes). High needs a real pipeline repro
    before the PR opens, not after review asks for it.
- Keep each PR one revertable decision. Land a byte-identical refactor and the
  behaviour change it enables as separate commits (or PRs when either is large).
- List the sibling shapes (`sibling-shapes.md`) and decide, for each, a fixture or
  why it cannot occur.
- **Ask for the merge approval now** when the contract already points to a PR the
  maintainer merges (step 9: Hono reference, `spec/`, or wide reach such as a public
  export or code that stops compiling). In a scheduled tick, queue an *advance merge
  approval* and dispatch without waiting for it; an ordinary run asks the person. On
  top of the four parts, the entry states the approach, what users of the package
  will notice, the conditions the finished PR must meet, and the tracker and claim
  branch it is for (add the PR number at hand-off). It covers one PR. A retry of the
  same contract keeps the entry and updates its branch. Improvement-cycle PRs have no
  advance approval.

### 5. Dispatch the implementer

Prefer a child session: `create_session` with `source_url` set to this repository
(a child without it has no checkout and no GitHub access), `model`, `effort`,
`outcome_branch`, and a prompt that stands alone: the contract, the risk tier, the
sibling shapes, the files to read, this skill's "Verify" section, the human
co-author line from the task prompt and the rule that it is the last line of
every commit message (a child does not inherit user-level settings), and "Do not
merge". The child opens a draft PR. Its event log gives the cycle report its job
timings (`list_events`). Use an in-session sub-agent only when a child is not
available; it is then an `Agent` call with explicit `model` and `effort`.

Initial settings, to be tuned from the cycle reports and not measured yet: the
implementer uses the same model as this session, with effort `medium` for Low,
`high` for Medium and High. A Low change of a few lines may be made inline; record
it as `inline`.

Record a claim before the dispatch (see "Claims"). In a scheduled tick, do not
wait after the dispatch: continue with other items, and the child's PR, or its
failure, comes back through the claim reconciliation in step 2. An ordinary run
waits for its child (`get_session`, `list_events`).

### 6. Verify

Runs in the implementer's job and again, cold, before the PR opens.

1. Name the real production entry point (`bf build`, the Vite discovery/compile
   pipeline, or the actual backend renderer), not just the helper under test.
   Trace assumptions about order, reused compiler/adapter state, type resolution,
   caching, or cross-file behaviour, and verify them in that path or honestly
   scope the gap. Do not claim an issue is closed while its reported case fails.
2. Add regression coverage at the layer `AGENTS.md` prescribes. Keep focused unit
   tests, and add a real pipeline case when correctness depends on its state or
   ordering. For identity/context changes include repeated loop-row instances and
   forwarding.
3. Implement one shared semantic decision, not matching copies across adapters.
   Test the reference and affected backend runtimes against the same fixture, with
   discriminating values where relevant.
4. For limitation graduation, keep the fixture as regression coverage, remove the
   fixed pins and fixture references, and delete an empty registry entry. If a
   reproducible divergence remains, follow the registry + correct fixture + pin
   contract in `AGENTS.md`. A newly accepted subset form needs conformance
   coverage in the same PR.
5. Local budget: `bun run fixtures:smoke <fixture-id-or-family>` while iterating,
   and the unit/IR suite of each package whose source changed when it finishes in
   minutes. Full adapter matrices, the integration e2e and the per-adapter suites
   are left to CI on the PR. Each push queues behind other PRs on a runner pool
   smaller than a full push needs (about 40 jobs), so batch fixes and push once
   after the local checks pass; do not use CI as a debugger.
6. After adding or editing a fixture, or changing an adapter's render divergences,
   run `bun run fixtures:regen` and commit what it writes (it regenerates
   `expectedHtml`, `coverage-map.json`, `generated-data-points.json`,
   `ui/compat.lock.json` and `ui/support-matrix.lock.json` in dependency order;
   regenerating one by hand fails the drift check one push later). Add changesets
   as `CONTRIBUTING.md` "Changesets" says.
7. Fixture smoke checks need backend rendering (`BF_REQUIRE_RENDER=1`): install the
   runtimes for the selected suites, or narrow with `--only` and report the omitted
   backends. Compile-only checks do not replace native rendering. Run
   generated-artifact checks in a checkout with its own dependencies; symlinked
   `node_modules` can measure a different compiler.
8. Reproduce a claimed pre-existing failure on the actual base with the same
   command; otherwise label the cause unverified. Never erase another checkout or
   disable hooks to make verification pass.

### 7. Review cold and open the PR

Most of the review happens before the PR exists: every push restarts CI, and a
finding caught after the PR opens costs a full round.

1. Review the cumulative diff from a fresh context, against the acceptance
   contract and the sibling-shape list only, not against the implementer's account
   of why the code is written that way. Use the `code-review` skill, or a reviewer
   sub-agent that is given only the diff and the contract. For every pin,
   divergence or skip the diff adds, the review must show that it can fail: a
   correct output, or a removed refusal, turns the suite red. Reading the diff does
   not show this, so run it (one diagnostic can satisfy two pins, and a skipped
   fixture's output is never compared unless the runner is told to).
2. Confirm each finding before changing code (see the next section). Fix confirmed
   findings most severe first: wrong or silently divergent output, then a loud
   failure, then a design-contract violation, then a missing test.
3. Do not act on style, wording or cleanup-only findings in this pass.
4. Commit using `AGENTS.md`'s author and trailer rules, which decide who gets a
   `Co-authored-by:` trailer: everyone except the git author, and a human who is
   already the git author is never added a second time. Read the configured author
   (`git config user.name`, `git config user.email`). Where it is an AI, the human
   collaborator is a trailer too, and the name comes from the task prompt ("Human
   co-author"), not from this file; where the prompt names the git author
   themselves, add nothing for them. The trailers are the final lines of every
   commit message, with nothing after them. Check the last line of each commit
   before pushing (`git log -1 --format=%B`).

   Push, then check whether a PR already exists for the branch
   (`gh api -X GET repos/{owner}/{repo}/pulls -f head={owner}:{branch} -f state=open`).
   Reuse only a PR that **this run's own dispatch** produced (its branch is the one
   in a live claim this run wrote), for example a child's own draft. A PR found by
   branch name alone belongs to someone else: never reuse, label or release it.
   Otherwise open a **draft** PR through `gh api repos/{owner}/{repo}/pulls -F draft=true`
   (GraphQL is refused). In a scheduled tick, enroll the PR (new or the child's)
   with `gh api repos/{owner}/{repo}/issues/{n}/labels -f 'labels[]=loop'` and
   release the claim as "Claims" says; an ordinary run does neither.

   Write the title and body in English, and check for a PR template. End the
   description with the line `Cold review: done <sha>`, where `<sha>` is the head the
   cold review of this step covered (a child's own draft gets the line when the
   parent has reviewed it); step 2 reads it, and a later push makes it stale until
   the new head is reviewed. Open the body with what a person has to judge: the risk
   tier and why; any change to the Hono reference output or to a contract; remaining
   limitations. Then the contract, the production-path evidence and the validation.
   `Closes #N` only for fully resolved cases.
5. Call `subscribe_pr_activity` for the PR.

### Confirm findings before changing code

A review finding, from this session, `code-review` or Pullfrog, is a hypothesis.

- A claimed output or behaviour defect needs an executable repro (a fixture, a
  unit test, or a compile of the shape). Drop it when it does not reproduce, and
  say so with the evidence.
- A design or testing-contract finding is confirmed by pointing at the code and
  the rule it breaks: one of `AGENTS.md`'s "Never ..." conventions, a decision made
  in more than one place, or a missing coverage-coupling fixture. It is
  must-address even when the output is correct today (`.github/pullfrog/review.md`),
  so a passing repro does not dismiss it.

### 8. Polish

Read and follow [polish-pr](../polish-pr/SKILL.md) for each PR. polish-pr owns
undrafting, CI, Pullfrog (including a loop that does not converge) and the single
notification. Do not stop at PR creation.

Undraft through the REST route the host provides,
`gh api -X POST repos/{owner}/{repo}/pulls/{n}/ccr/ready_for_review` (the plain
update endpoint has no draft transition, and the GraphQL mutation is refused). If
that route is refused, queue the exact message and leave the PR a draft.

In a scheduled tick polish is a **bounded pass**, not a wait: do every action that
is possible on the current head now (fix a confirmed finding, push, undraft), make
sure `subscribe_pr_activity` covers the PR, then return "pending CI" or "pending
review" and go on to the next independent item. The event that arrives, or the
next tick, re-evaluates the new head through step 2. The loop never sleeps, polls
or backs off inside a tick, and "final gate holds" is judged by that later
evaluation. An ordinary run runs polish-pr in full (see "Two modes").

### 9. Merge

Standing authorization from the maintainer, given 2026-12-21 and extended
2026-12-22: once polish-pr's final gate holds on the current head, a run merges the
PR itself when the PR is one of these:

- in a scheduled tick, a PR labelled `loop`;
- a PR this run opened, or a child this run dispatched opened (an ordinary run
  included, although it does not enroll the PR).

It does not extend to any other PR, such as a person's own PR, or one a person
named that this run did not open (a `loop` PR named in an ordinary run included):
polish it, and merge it only if that person says so. A PR whose `loop` label was
removed is withdrawn: never merge it, even if this run opened it. Among the PRs
above, the run only polishes these, and the maintainer merges them unless an approval
below covers the PR:

- an improvement-cycle PR (changes only to skills, prompts, `AGENTS.md` rules or
  loop scripts);
- a PR that changes the Hono reference output (an existing fixture's
  `expectedHtml`) or a `spec/` contract;
- any other change whose reach is wide and whose effect matters. Decide by
  asking whether you would hesitate to revert it unreviewed. Typical cases: the
  public surface of a published package (exports, `package.json` dependencies),
  CI workflows and their gates, release, changeset or publish configuration,
  repository settings. The High risk tier alone does not qualify: most compiler
  fixes are High, and sending all of them to a person would bring the waiting
  back. When unsure, treat it as qualifying and say why in the queue entry.

**Approval.** The maintainer's "yes" lets the run merge that one PR itself, on a head
that still matches what the entry states: the approach, the visible effects, the
reference output. Merging `main`, or a fix that changes none of these, still matches
once the final gate holds on the new head; anything else is a difference to ask about.
Improvement-cycle PRs are the exception: the entry asks the maintainer to merge #N or
to answer "merge #N", a bare "yes" is not enough, and the entry stays unanswered until
one of the two happens.

- **Given in advance** (step 4): on the final head, the PR meets every condition of
  the entry and holds nothing else from the list above. Quote the approval and check
  the conditions one by one in the PR description. If anything went beyond it
  (another public export, a wider break, a changed reference output it did not name),
  ask again, naming only the difference. Approvals for one PR add up: a "yes" to the
  difference, together with the first, covers the PR.
- **Unanswered at the final gate:** the advance approval becomes an ordinary merge
  approval. Update the entry once with the result and the head SHA; from then on the
  unanswered-decision row of step 2 applies to it. Do not queue a second entry.
- **"No"**, to either kind: the item ends. Never merge its PR under any
  authorization; close the PR with a comment that gives the answer, keep the branch,
  and do not ask again. Skip the item in step 3 until the maintainer gives a new
  direction. A new direction (another approach, or a later "go ahead") is a new
  contract, with a new claim and a new PR.

For each PR in the list with no approval, given or pending, a scheduled tick queues a
merge approval (see below) and moves on; an ordinary run asks the person instead, in
the same four parts. The loop also does not merge a PR with an unresolved blocking finding
or a gate that is not established.

- **Method:** the repository allows merge commits only (squash, rebase and
  auto-merge are off). Merge with
  `gh api -X PUT repos/{owner}/{repo}/pulls/{n}/merge -f merge_method=merge -f sha=<head sha>`;
  the pinned `sha` makes the merge fail if a push landed after the gate. This call
  has not been exercised in a loop yet: if it is refused, stop merging and record
  the exact message (a scheduled tick queues it; an ordinary run tells the person).
- **Before:** re-fetch the head and confirm, on that SHA: `update-expected-html`
  succeeded by name **when the diff touches that workflow's `paths`** (a
  skills-only or docs-only diff has no such job, and its absence there is not a
  failure; a change that does match its paths and lacks the job is a failure, as in
  polish-pr's gate); `heavy-ci-ran` for a `main`-based PR; the REST fields
  `mergeable` is `true` and `mergeable_state` is `clean` (`mergeStateStatus` is a
  GraphQL field and REST returns it as null). `mergeable: null` or
  `mergeable_state: unknown` means GitHub is still computing: fetch once more after
  a short pause, and if it is still unknown, do not merge: the next tick decides, or
  an ordinary run tells the person.
  `unstable` is handled as polish-pr's gate says (inspect every check entry). Also
  confirm the PR description matches the diff, and that the PR is still one this
  section covers: read its labels again, and its label events
  (`gh api repos/{owner}/{repo}/issues/{n}/events`), because removing `loop` after
  the gate withdraws the PR and the pinned `sha` does not catch it.
- **After:** if a stack, push the next layer so heavy CI runs against `main`. Update
  the tracker per "Findings outside this PR's scope"; before calling a checklist
  item resolved, read the original report it was folded from and check every case
  it lists, because the tracker's embedded repro can be a subset. Check `main`: if it went red,
  revert first, as `AGENTS.md` "When `main` Breaks" says.

### 10. Close the tick

Before ending, every open loop PR must have a subscription or be covered by the
next scheduled tick. If neither holds you are about to stall: fix that first.
Archive each child named in a `loop-claim-session` comment once its claim is released
and its PR is merged or closed, or it produced none, after checking that its findings
are recorded elsewhere. If nothing can advance until a decision is answered, send it
as "Contact" says. Then write the cycle report (`cycle-report.md`) to the destination in the task prompt,
including the skill version (`git rev-parse origin/main`) this tick ran. The tick is
idle only by the definition there, over all its steps: one that merged a PR in step 2
and then found no new work is not idle.

While a decision is unanswered, the closing message **begins** with it: the item,
the hours it has waited, and the four parts in short, so it can be answered from that
message alone. A later message without the question hides the earlier one, so repeat it
every time, in a question box too if the host has one that does not block the session.
(PR #4254 was asked about once,
then followed by about 30 "no change" messages, and waited 32 hours.)

## Claims

Between a dispatch and the child's first PR nothing else records the work, so each
dispatched tracker gets a claim: append-only comments on the tracker issue (never
an edit, like every tracker comment here).

- **Branch.** `claude/loop-<tracker number>` for the first attempt,
  `claude/loop-<tracker number>-<n>` for the n-th. A branch that exists on the
  remote, or that an open PR has as its head, means the tracker is taken: skip it
  and do not reuse the branch. The one exception is the leftover of a failed
  attempt (named by a released claim of this tracker, with no open PR as its head):
  the retry uses the next numbered branch and leaves the leftover for a person to
  delete.
- **Comments.** Before the dispatch:
  `loop-claim: branch=<branch> enroll=<yes|no> model=<model> effort=<effort> at=<UTC time>`
  (`enroll=yes` only in a scheduled tick). Right after `create_session` returns:
  `loop-claim-session: <session id>`. When the claim ends:
  `loop-claim-released reason=<reason>` and, for a hand-off, `pr=<n>`. A dispatch
  that fails is released at once. A claim is **live** from its `loop-claim` until a
  later `loop-claim-released`.
- **Ownership.** A tracker is owned, and step 3 skips it, while it has a live claim
  or its latest released claim names a PR that is still open, enrolled or not. The
  `loop` label decides only whether the loop polishes and merges that PR, never who
  owns the tracker, so a PR that was never enrolled (an ordinary run's) or that the
  maintainer withdrew keeps its tracker out of dispatch until the PR closes.
- **Reconciliation.** In a scheduled tick, before picking work, read each live
  claim's session with `get_session` and take the first row that matches:

| Child session | Action |
| --- | --- |
| The maintainer declined the merge approval that names this claim's branch, or said to drop the work (an older "no" on the same tracker does not count) | Stop the child if it is still working (`interrupt_session`), close its PR if there is one, and post `loop-claim-released reason=declined`. Do not enroll it or dispatch it again |
| A PR exists on the claim's branch (any state, whatever the child is doing) | Hand off **once**: if the claim says `enroll=yes` and the PR is open, add the `loop` label if the child did not, and treat it as an open loop PR from here; if it says `enroll=no`, leave the label alone (a person owns it). Then post `loop-claim-released reason=handed-off pr=<n>`, so the claim is never revisited and a maintainer who later removes the label stays removed. A merged or closed PR is released the same way, without enrolling. Do not open a second PR |
| Still working or blocked | Nothing; the claim stands, and this tick must not dispatch the tracker again |
| Finished or failed, no PR on the branch | Post `loop-claim-released` with the reason. The first time, dispatch again once on the next numbered branch (a failed turn is often transient); on the second release for the same tracker, queue a decision instead |

## Decisions that need a person

Queue an item when the decision is not yours: a product or design choice, a
permission or dependency outside the repository, a conflict between `AGENTS.md`
and the contract, a merge approval for a PR the loop may not merge, or a refused
merge. Do not queue what the repository already decides.

Each entry has the same four parts, so it can be answered in one line:

1. **Problem:** what blocks which item, with links.
2. **Options:** the realistic ones and what each costs.
3. **Recommendation:** one, with the reason.
4. **Question:** one sentence ending in a question mark.

Add the time queued and what the loop does in the meantime. When an answer
arrives, record the time answered. Never delete an unanswered entry or a "no".

**Contact.** When nothing else can advance until a decision is answered, also send it
through the contact channel the task prompt names (an email, for example): the same
four parts, a link to the queue, and where to answer. One message per decision, never
a status report: write `contacted: <UTC time>` on the entry when the send succeeds, and
never send for an entry that has it. A failed send is reported and retried by the next
tick. Without a channel in the prompt, say so in the report. The address stays in the
task prompt, not in this repository.

## Findings outside this PR's scope

A fix PR often turns up sibling defects it does not fix. Do not file one issue per
symptom: symptom issues were the main source of backlog growth (about 70 of 84 open
issues were "found while fixing" follow-ups), and an agent handed a single symptom
patches that symptom instead of the shared root cause. Work is requested at the level
of a **root-cause tracker** (label `tracker`); a symptom is evidence attached to it.

1. **Reproducible** (a fixture shows the divergence): deliver the registry entry +
   correct-output fixture + pins from `AGENTS.md`, in this PR or a follow-up PR. No issue.
2. Find the tracker whose root cause it is an instance of
   (`gh api -X GET repos/{owner}/{repo}/issues -f labels=tracker -f state=open`).
   **Append one comment** to it with
   the registry id (or fixture id), one line of symptom, and the repro. Append a
   comment; do not edit the tracker body, because parallel agents overwrite each
   other's edits. The maintainer folds comments into the checklist later.
3. **Not reproduced** (hypothesis, code reading only): do not claim it as a defect.
   Writing the fixture is the next step.
   - If a tracker fits, put it under "Unverified" in the PR description and append a
     tracker comment marked `needs-repro`. No issue.
   - If no tracker fits, the PR description is not enough (it is gone once the PR
     merges): open a standalone `needs-repro` issue (labels as in step 4; an
     unproven hypothesis is never a tracker).
4. **No tracker fits**: only then open an issue (body shapes in
   `.agents/skills/create-issues/SKILL.md`). If you can name the root cause (the
   decision made in several places, or missing), open a **tracker** (label `tracker`,
   plus `needs-design` or `ready`), even for a first symptom. If the cause is unknown,
   open a standalone issue. Either way it carries exactly one type
   label (`bug`, `enhancement`, `tech-debt`, `chore`, `design`) and one readiness
   label (`ready`, `needs-repro`, `needs-design`). A `bug` also gets a contract label
   (`contract:silent`, `contract:loud`, `contract:reference`).
5. **A tracker labelled `needs-design` takes no per-symptom fix.** If the case you are
   fixing belongs to one, stop and queue the question; the design note comes first.
   A tracker is closed only when all of these hold: its listed pins are graduated
   (ideally in one PR for the class, not one patch per symptom); every symptom
   comment appended to it is either folded into the checklist and resolved, or
   dropped with a reason; and every completion criterion the tracker states (its
   "Acceptance" or "Done when" section, whatever the heading) is satisfied.
   Graduating the listed pins alone does not close it.

An outside report (an issue from someone else) is the exception: it stays an issue,
is reproduced as a fixture, and is folded into a tracker the same way.

## Task prompt for a scheduled tick

> Follow the implement-issues skill in scheduled mode: run one tick (this is what
> allows enrolling PRs with the `loop` label and merging them). Decision queue: <location>.
> Human co-author: <Name <email>, the maintainer's co-author trailer; it ends
> every commit message>. Report destination: <location>. Contact: <how to reach the
> maintainer when nothing can advance without an answer>. Scope: <omit for "next ready
> tracker"; issue numbers to take first; add "only" to stay inside them>. Do not wait for me; queue what needs a decision and continue with
> other items. Merge only as the skill's "Merge" section allows.
