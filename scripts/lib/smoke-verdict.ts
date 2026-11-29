/**
 * The one place `fixtures:smoke` decides whether a suite passed.
 *
 * A suite passes only when `bun test` started, finished on its own within the
 * timeout, exited 0, printed its final summary, and that summary shows at
 * least one passing test, no failing test and no unhandled error. Every other
 * outcome is a failure with a named reason, so a suite that did not really
 * run (a limitation file that failed to load, a crash, a hang, a pattern that
 * matched nothing, all matches skipped) can never read as a pass.
 */

export interface SuiteRun {
  exitCode: number | null
  signalCode?: string | number | null
  /** `true` when the run was killed for exceeding the timeout. */
  timedOut?: boolean
  timeoutSeconds?: number
  /** Set when `bun test` could not be spawned at all; nothing else is read then. */
  spawnError?: string
  /** stdout and stderr of the run, concatenated. */
  output: string
}

export interface SuiteVerdict {
  pass: number
  fail: number
  skip: number
  errors: number
  /** Why the suite failed; empty exactly when it passed. */
  problems: string[]
}

/** One count line of the summary block: ` 3 pass`, ` 1 error`, ` 12 expect() calls`, … */
const SUMMARY_LINE = /^\s*(\d+) (\S.*)$/

/**
 * The counts of bun's final summary block (the ` N pass` / ` N fail` / …
 * lines directly above `Ran N tests across …`). Counts a test printed itself earlier in the
 * output are ignored. `null` when no summary was printed.
 */
function readSummary(lines: string[]): Record<string, number> | null {
  const ran = lines.findLastIndex(line => /^Ran \d+ tests? across /.test(line))
  if (ran < 0) return null
  const counts: Record<string, number> = {}
  for (let i = ran - 1; i >= 0; i--) {
    const [, count, label] = lines[i]?.match(SUMMARY_LINE) ?? []
    if (count === undefined || label === undefined) break
    counts[label === 'errors' ? 'error' : label] = Number(count)
  }
  return counts
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`
}

/** Why the process did not end with a summary of its own, or `null` when it did. */
function abnormalEnd(run: SuiteRun, lines: string[], hasSummary: boolean): string | null {
  if (run.timedOut) return `bun test timed out after ${run.timeoutSeconds}s`
  if (run.signalCode) return `bun test was killed by ${run.signalCode}`
  if (hasSummary) return null
  // bun's own refusal (`error: regex "x" matched 0 tests. …`) replaces the summary.
  if (lines.some(line => /^error: regex .* matched 0 tests\b/.test(line))) return 'the pattern matched no test'
  return run.exitCode === 0
    ? 'bun test printed no summary (it exited before the run finished)'
    : `bun test exited ${run.exitCode} without a summary (the suite did not load)`
}

/** ANSI escape sequences: CSI (`ESC [ … final`, colours and cursor moves) and OSC (`ESC ] … BEL|ST`). */
// biome-ignore lint/suspicious/noControlCharactersInRegex: matching the escape character is the point
const ANSI_ESCAPE = /\u001b\[[0-?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g

/**
 * The output as plain lines, whatever terminal styling bun used: escape codes
 * removed (FORCE_COLOR=1), CRLF read as LF, and a line rewritten in place with
 * `\r` read as what it ends up showing. bun under colour also marks a failed
 * test with `\u2717` instead of `(fail)`; that is rewritten to `(fail)` so the
 * rest of the judgment sees one form.
 */
export function plainLines(output: string): string[] {
  return output
    .replace(ANSI_ESCAPE, '')
    .split(/\r?\n/)
    .map(line => line.slice(line.lastIndexOf('\r') + 1))
    .map(line => (line.startsWith('\u2717 ') ? `(fail)${line.slice(1)}` : line))
}

export function judgeSuiteRun(run: SuiteRun): SuiteVerdict {
  if (run.spawnError !== undefined) {
    return { pass: 0, fail: 0, skip: 0, errors: 0, problems: [`bun test could not start: ${run.spawnError}`] }
  }
  // Every check below reads these lines, never `run.output` directly.
  const lines = plainLines(run.output)
  const summary = readSummary(lines)
  const pass = summary?.pass ?? 0
  const fail = summary?.fail ?? 0
  const skip = summary?.skip ?? 0
  const errors = summary?.error ?? 0
  const problems: string[] = []

  const ended = abnormalEnd(run, lines, summary !== null)
  if (ended) problems.push(ended)
  const failLines = lines.filter(line => line.startsWith('(fail)'))
  problems.push(...failLines)
  // bun counts an error thrown while loading the test file as a failure too,
  // without a `(fail)` line, so the errors explain that many unlisted failures.
  if (errors > 0) {
    problems.push(
      `${plural(errors, 'unhandled error')} outside a test (a module such as a limitation file failed to load, or code threw between tests)`,
    )
  }
  const unlisted = fail - failLines.length - errors
  if (unlisted > 0) problems.push(`${plural(unlisted, 'failing test')} without a (fail) line`)
  if (summary && pass === 0 && fail === 0 && errors === 0) {
    problems.push(`no test passed (${skip > 0 ? `${skip} skipped` : 'none ran'})`)
  }
  if (problems.length === 0 && run.exitCode !== 0) problems.push(`bun test exited ${run.exitCode}`)

  return { pass, fail, skip, errors, problems }
}
