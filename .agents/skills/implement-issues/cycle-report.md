# Cycle report

One report per tick, appended to the destination the task prompt names. The
improvement session reads these reports and nothing else, so a number that is
not here cannot be improved. Compute from GitHub and from the dispatched
sessions' own event logs wherever possible (timestamps cannot be misremembered);
record by hand only what neither can show.

## Definitions

These match how the Codex-era numbers (first implementation 19.9 h, rework
44.0 h, long verification commands 61 %) were counted, so a cycle can be compared
with them. Do not change a definition without recording the change in the report
header; a changed definition breaks every earlier comparison.

- **Job:** one dispatch to an implementer (a child session, or a sub-agent).
- **Job time:** completion time minus start time of the job, summed over jobs.
  Waits inside the job count (waiting for a command, a wait loop, an API reply).
  Time between the request and the start does not.
- **Unit:** job time is not elapsed calendar time. Jobs overlap; say so when
  jobs ran in parallel.
- **First implementation:** job time of the jobs that started before the PR was
  created. **Rework:** job time of the jobs that started at or after PR creation.
  **Rework ratio:** rework / first implementation. A job is matched to a PR by
  its branch. Jobs with no PR are reported separately, not folded in.
- **Long command:** one command that ran 3 minutes or longer, from its start to
  its completion or failure. **Long-verification share:** the time covered by
  long commands (overlapping commands counted once) divided by total job time.
  Record each long command's kind from its command line at run time: `test`,
  `build`, `lint`, `fixtures`, `other`. The Codex logs cut command text at about
  100 characters, so their split by kind is a guess; ours should not be.
- **Review round trip:** one review (Pullfrog or a person, counted separately)
  that raised a finding, followed by a push that answered it.
- **Rework count:** pushes to the PR branch after PR creation.
- **Person wait:** per decision, time answered minus time queued.
- **Standstill:** time in which no job, CI run or review was in progress and at least
  one decision was unanswered (overlapping decisions counted once). It is the number
  the loop exists to bring to zero. First measurement, 2026-12-21 15:44 to 12-25
  06:20 UTC: about 40 of 87 hours.
- **Idle tick:** a tick that dispatched, pushed, merged and reviewed nothing.

## Per tick

| Field | Source |
| --- | --- |
| Tick start/end, skill version (`git rev-parse origin/main` at start) | session, git |
| Items touched, each with: issue/limitation id, PR, risk tier, size (changed lines, files) | GitHub |
| Per dispatch: model, effort, job start/end, job time, cost if the host reports it | dispatch result, `get_session`, `list_events` |
| First implementation, rework, rework ratio, rework count | derived as above |
| Review round trips per PR, by reviewer | GitHub reviews + commits |
| Long commands: count, total time, share, by kind | session event log |
| Stops: each with reason, start, end | below |
| Decisions queued and answered, with the person wait of each | decision queue |
| Standstill since the last report, and the running total | stops below, session event log |
| Idle ticks in a row, and why nothing else could be taken | this tick, step 3 |
| Merges: PR, time the final gate first held, time merged | GitHub |
| Quality: reverts of loop merges, minutes `main` was red, drift failures after merge | GitHub |

## Stop reasons

Every interval in which an item made no progress gets exactly one reason:

- `human-decision`: waiting in the decision queue.
- `human-merge`: gate held, a person must merge (see "Merge" in `SKILL.md`).
- `ci`, `review`: waiting for checks or a Pullfrog review on the current head.
- `between-ticks`: nothing was running; the next tick had not started.
- `dependency`: blocked on another PR or issue.
- `infra`: rate limit, reclaimed machine, tool outage; say which.

`between-ticks` and `human-*` are the intervals the loop exists to remove; the
report must keep them visible rather than folded into "other". Consecutive idle
ticks share one line, updated with the count and the hours, instead of one section
each.

## Improvement hand-off

The improvement session may change skills, prompts and tools only. For each
change it cites the report rows that motivated it and the metric it expects to
move. The next tick states which skill version it ran, so the effect can be read
against the right baseline.
