/**
 * Run the fixtures whose name matches a pattern against every adapter:
 *
 *   bun run fixtures:smoke <test-name-pattern> [--only go-template,jinja]
 *
 * The pattern is passed to `bun test -t`, so a fixture id
 * (`member-seeded-nullable-signal-attr`) or a family
 * (`seeded-nullable-signal`) selects the conformance cases of every adapter
 * suite, plus the CSR conformance suite. One run takes a minute or two, so
 * use it after each change instead of an adapter's full suite. Run the full
 * suite only for the packages whose source changed, and leave the rest to
 * the per-adapter CI workflows: one push of a PR against `main` starts
 * about 40 jobs, more than the runner concurrency the repository has.
 *
 * Requires backend rendering; an unavailable runtime is a failure.
 * Exits 1 unless every selected suite passed. `judgeSuiteRun`
 * (`lib/smoke-verdict.ts`) is the one place that decides it: a failing
 * test, an error outside a test (a limitation file that fails to load), a
 * crash, a run longer than `BF_SMOKE_SUITE_TIMEOUT_SECONDS` (default 1200),
 * a pattern that matches no test, and a run in which no test passed all fail
 * the suite with a named reason. Colour codes (`FORCE_COLOR=1`) and CRLF
 * line ends do not change the verdict.
 */

import { closeSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { judgeSuiteRun, type SuiteRun } from './lib/smoke-verdict'

const SUITES: ReadonlyArray<{ name: string; dir: string; file: string }> = [
  { name: 'hono', dir: 'packages/adapter-hono', file: '__tests__/hono-adapter.test.ts' },
  { name: 'blade', dir: 'packages/adapter-blade', file: 'src/__tests__/blade-adapter.test.ts' },
  { name: 'erb', dir: 'packages/adapter-erb', file: 'src/__tests__/erb-adapter.test.ts' },
  { name: 'jinja', dir: 'packages/adapter-jinja', file: 'src/__tests__/jinja-adapter.test.ts' },
  { name: 'rust', dir: 'packages/adapter-rust', file: 'src/__tests__/minijinja-adapter.test.ts' },
  { name: 'mojolicious', dir: 'packages/adapter-mojolicious', file: 'src/__tests__/mojo-adapter.test.ts' },
  { name: 'pebble', dir: 'packages/adapter-pebble', file: 'src/__tests__/pebble-conformance.test.ts' },
  { name: 'twig', dir: 'packages/adapter-twig', file: 'src/__tests__/twig-adapter.test.ts' },
  { name: 'xslate', dir: 'packages/adapter-xslate', file: 'src/__tests__/xslate-adapter.test.ts' },
  { name: 'go-template', dir: 'packages/adapter-go-template', file: 'src/__tests__/go-template-adapter.test.ts' },
  { name: 'csr', dir: 'packages/adapter-tests', file: 'src/__tests__/csr-conformance.test.ts' },
]

const args = process.argv.slice(2)
const onlyIndex = args.indexOf('--only')
const usage = `usage: bun run fixtures:smoke <test-name-pattern> [--only ${SUITES.map(s => s.name).join(',')}]`
const onlyArg = onlyIndex >= 0 ? args[onlyIndex + 1] : undefined
const only = onlyIndex >= 0 ? new Set((onlyArg?.startsWith('--') ? '' : (onlyArg ?? '')).split(',').filter(Boolean)) : null
if (only) {
  const unknown = [...only].filter(name => !SUITES.some(s => s.name === name))
  if (only.size === 0 || unknown.length > 0) {
    console.error(only.size === 0 ? '--only needs at least one suite name' : `unknown suite: ${unknown.join(', ')}`)
    console.error(usage)
    process.exit(2)
  }
}
const pattern = args.find((a, i) => !a.startsWith('--') && (onlyIndex < 0 || i !== onlyIndex + 1))
if (!pattern) {
  console.error(usage)
  process.exit(2)
}

const DEFAULT_TIMEOUT_SECONDS = 1200
const timeoutArg = process.env.BF_SMOKE_SUITE_TIMEOUT_SECONDS
const timeoutSeconds = timeoutArg === undefined || timeoutArg === '' ? DEFAULT_TIMEOUT_SECONDS : Number(timeoutArg)
if (!Number.isInteger(timeoutSeconds) || timeoutSeconds <= 0) {
  console.error(`BF_SMOKE_SUITE_TIMEOUT_SECONDS must be a positive whole number of seconds, got "${timeoutArg}"`)
  process.exit(2)
}

const root = fileURLToPath(new URL('..', import.meta.url))
let ran = 0
let failedSuites = 0
const failures: string[] = []

/** SIGKILL the suite's whole process group: `bun test` and anything it started. */
function killGroup(pid: number): void {
  try {
    process.kill(-pid, 'SIGKILL')
  } catch {
    // The group is already gone.
  }
}

// The suite runs in its own process group (`detached`), so a terminal's ^C
// no longer reaches it; pass it on before exiting.
let running: number | undefined
for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]] as const) {
  process.on(signal, () => {
    if (running !== undefined) killGroup(running)
    process.exit(code)
  })
}

/**
 * Run one suite to completion. Output goes to files rather than pipes, so a
 * process the suite left behind holding stdout/stderr cannot keep the run
 * open; the run ends when `bun test` itself exits. On the timeout, and again
 * once it has exited, the suite's process group is SIGKILLed: a SIGTERM the
 * suite ignores cannot stall the remaining suites, and no backend process it
 * started outlives it.
 */
async function runSuite(suite: (typeof SUITES)[number]): Promise<SuiteRun> {
  const dir = mkdtempSync(join(tmpdir(), 'bf-smoke-'))
  const stdoutFd = openSync(join(dir, 'stdout'), 'w')
  const stderrFd = openSync(join(dir, 'stderr'), 'w')
  try {
    const proc = Bun.spawn(['bun', 'test', suite.file, '-t', pattern as string], {
      cwd: `${root}/${suite.dir}`,
      env: { ...process.env, BF_REQUIRE_RENDER: '1' },
      stdin: 'ignore',
      stdout: stdoutFd,
      stderr: stderrFd,
      detached: true,
    })
    running = proc.pid
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      killGroup(proc.pid)
    }, timeoutSeconds * 1000)
    await proc.exited
    clearTimeout(timer)
    killGroup(proc.pid)
    running = undefined
    return {
      exitCode: proc.exitCode,
      signalCode: proc.signalCode,
      timedOut,
      timeoutSeconds,
      output: `${readFileSync(join(dir, 'stdout'), 'utf8')}\n${readFileSync(join(dir, 'stderr'), 'utf8')}`,
    }
  } catch (error) {
    return { exitCode: null, spawnError: error instanceof Error ? error.message : String(error), output: '' }
  } finally {
    closeSync(stdoutFd)
    closeSync(stderrFd)
    rmSync(dir, { recursive: true, force: true })
  }
}

for (const suite of SUITES) {
  if (only && !only.has(suite.name)) continue
  const started = performance.now()
  const run = await runSuite(suite)
  const { pass, fail, problems } = judgeSuiteRun(run)
  const seconds = (performance.now() - started) / 1000
  ran++
  if (problems.length > 0) failedSuites++
  for (const problem of problems) failures.push(`${suite.name}: ${problem}`)
  if (problems.length > 0 && run.output.trim()) console.error(run.output.trim())
  console.log(`${problems.length > 0 ? '✖' : '✔'} ${suite.name.padEnd(12)} ${String(pass).padStart(3)} pass ${String(fail).padStart(3)} fail  ${seconds.toFixed(0)}s`)
}

if (failures.length > 0) {
  console.error(`\n${failures.join('\n')}`)
  console.error(`\n✖ "${pattern}" fails on ${failedSuites} of ${ran} suites`)
  process.exit(1)
}
console.log(`\n✔ "${pattern}" passes on ${ran} suites`)
