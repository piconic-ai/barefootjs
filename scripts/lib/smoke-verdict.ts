/**
 * The one place `fixtures:smoke` decides whether a suite passed.
 *
 * A suite passes only when `bun test` started, finished on its own within the
 * timeout, exited 0, printed its final summary, and that summary shows at
 * least one passing test, no failing test and no unhandled error. Every other
 * outcome is a failure with a named reason, so a suite that did not really
 * run (a limitation file that failed to load, a crash, a hang, a pattern that
 * matched nothing, all matches skipped) can never read as a pass.
 *
 * The verdict comes from the summary's counts and the process's end, never
 * from other lines: bun writes its report (summary, `(fail)` lines, the
 * no-match refusal) to stderr, so only stderr is read, and a `(fail)` / `\u2717`
 * line only explains a failure the counts already show. Whatever a passing
 * test prints cannot turn a clean run red.
 */

/** `setTimeout` keeps its delay in a signed 32-bit millisecond count; a longer one fires at once. */
export const MAX_SUITE_TIMEOUT_SECONDS = Math.floor((2 ** 31 - 1) / 1000)

/**
 * `BF_SMOKE_SUITE_TIMEOUT_SECONDS` as a number of seconds, or the reason it is
 * rejected. Unset or empty means the default; otherwise only plain decimal
 * digits from 1 to `MAX_SUITE_TIMEOUT_SECONDS` are accepted (no sign,
 * fraction, exponent, hex or surrounding spaces).
 */
export function parseSuiteTimeout(raw: string | undefined, fallback: number): number | { error: string } {
  if (raw === undefined || raw === '') return fallback
  const seconds = /^[1-9]\d*$/.test(raw) ? Number(raw) : Number.NaN
  if (!(seconds <= MAX_SUITE_TIMEOUT_SECONDS)) {
    return {
      error: `BF_SMOKE_SUITE_TIMEOUT_SECONDS must be a whole number of seconds from 1 to ${MAX_SUITE_TIMEOUT_SECONDS}, got "${raw}"`,
    }
  }
  return seconds
}

export interface SuiteRun {
  exitCode: number | null
  signalCode?: string | number | null
  /** `true` when the run was killed for exceeding the timeout. */
  timedOut?: boolean
  timeoutSeconds?: number
  /** Set when `bun test` could not be spawned at all; nothing else is read then. */
  spawnError?: string
  /** What the tests themselves printed (bun's own report goes to stderr); never read for the verdict. */
  stdout: string
  /** bun's report: the summary, `(fail)` lines, errors outside a test. */
  stderr: string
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
 * `\r` read as what it ends up showing.
 */
export function plainLines(output: string): string[] {
  return output
    .replace(ANSI_ESCAPE, '')
    .split(/\r?\n/)
    .map(line => line.slice(line.lastIndexOf('\r') + 1))
}

/** A failed test's line: `(fail) name`, or `\u2717 name` under colour, as `(fail) name`. */
function failLine(line: string): string | null {
  if (line.startsWith('(fail) ')) return line
  if (line.startsWith('\u2717 ')) return `(fail)${line.slice(1)}`
  return null
}

/** Why the counts say the suite failed, with the `(fail)` lines that name the tests. */
function failureReasons(lines: string[], fail: number, errors: number): string[] {
  if (fail === 0 && errors === 0) return []
  const listed = lines.flatMap(line => failLine(line) ?? [])
  const reasons = [...listed]
  // bun counts an error thrown while loading the test file as a failure too,
  // without a `(fail)` line, so the errors explain that many unlisted failures.
  if (errors > 0) {
    reasons.push(
      `${plural(errors, 'unhandled error')} outside a test (a module such as a limitation file failed to load, or code threw between tests)`,
    )
  }
  const unlisted = fail - listed.length - errors
  if (unlisted > 0) reasons.push(`${plural(unlisted, 'failing test')} without a (fail) line`)
  if (reasons.length === 0) reasons.push(`${plural(fail, 'failing test')}`)
  return reasons
}

export function judgeSuiteRun(run: SuiteRun): SuiteVerdict {
  if (run.spawnError !== undefined) {
    return { pass: 0, fail: 0, skip: 0, errors: 0, problems: [`bun test could not start: ${run.spawnError}`] }
  }
  // Every check below reads these lines: bun's report, never the tests' stdout.
  const lines = plainLines(run.stderr)
  const summary = readSummary(lines)
  const pass = summary?.pass ?? 0
  const fail = summary?.fail ?? 0
  const skip = summary?.skip ?? 0
  const errors = summary?.error ?? 0
  const problems: string[] = []

  const ended = abnormalEnd(run, lines, summary !== null)
  if (ended) problems.push(ended)
  problems.push(...failureReasons(lines, fail, errors))
  if (summary && pass === 0 && fail === 0 && errors === 0) {
    problems.push(`no test passed (${skip > 0 ? `${skip} skipped` : 'none ran'})`)
  }
  if (problems.length === 0 && run.exitCode !== 0) problems.push(`bun test exited ${run.exitCode}`)

  return { pass, fail, skip, errors, problems }
}
