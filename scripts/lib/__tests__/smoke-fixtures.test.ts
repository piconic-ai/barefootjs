import { describe, expect, test } from 'bun:test'
import { chmodSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { judgeSuiteRun, MAX_SUITE_TIMEOUT_SECONDS, parseSuiteTimeout } from '../smoke-verdict'

const root = fileURLToPath(new URL('../../..', import.meta.url))

test('fixture smoke fails when its selected backend cannot render', () => {
  const bin = mkdtempSync(join(tmpdir(), 'bf-smoke-no-runtime-'))
  try {
    symlinkSync(process.execPath, join(bin, 'bun'))
    const result = Bun.spawnSync([
      process.execPath, 'scripts/smoke-fixtures.ts',
      'template-literal-static-delimiters', '--only', 'jinja',
    ], {
      cwd: root,
      env: { ...process.env, PATH: bin, BF_REQUIRE_RENDER: '0' },
      stdout: 'pipe',
      stderr: 'pipe',
    })
    const output = result.stdout.toString() + result.stderr.toString()
    expect(result.exitCode).toBe(1)
    expect(output).toContain('PythonNotAvailableError')
    expect(output).not.toContain('passes on 1 suites')
  } finally {
    rmSync(bin, { recursive: true, force: true })
  }
})

// The smoke script decides pass/fail from what `bun test` prints and how it
// exits. A fake `bun` on PATH replays each outcome shape that bun 1.4 was
// observed to produce, so every path from "the suite did not really pass"
// to the verdict is pinned without depending on a backend runtime. The mode
// is chosen per suite directory (`adapter-hono`, `adapter-jinja`, …).
const FAKE_BUN = `#!${process.execPath}
const modes = JSON.parse(process.env.FAKE_BUN_MODES ?? '{}')
const mode = modes[require('node:path').basename(process.cwd())] ?? 'pass'
const summary = (counts, ran) => counts.map(c => ' ' + c).join('\\n') + '\\nRan ' + ran + ' tests across 1 file. [5.00ms]\\n'
// FAKE_BUN_STYLE=color mimics bun's FORCE_COLOR output (SGR codes around each
// line, \\u2717 in place of "(fail)"); crlf mimics CRLF line ends.
const style = process.env.FAKE_BUN_STYLE
const E = '\\u001b['
const styled = s => style === 'color'
  ? s.split('\\n').map(l => l === '' ? l : l.startsWith('(fail)')
    ? E + '0m' + E + '31m\\u2717' + E + '0m' + E + '0m' + E + '1m' + l.slice('(fail)'.length) + E + '0m'
    : E + '0m' + E + '31m' + l + E + '0m').join('\\n')
  : style === 'crlf' ? s.replaceAll('\\n', '\\r\\n') : s
const out = s => process.stdout.write(styled(s))
const err = s => process.stderr.write(styled(s))
// A grandchild that inherits stdout/stderr and outlives this process; its pid
// goes to FAKE_BUN_PIDFILE so the test can check it was killed.
const grandchild = () => {
  const child = require('node:child_process').spawn('/bin/sleep', ['30'], { stdio: 'inherit' })
  require('node:fs').writeFileSync(process.env.FAKE_BUN_PIDFILE, String(child.pid))
}
switch (mode) {
  case 'pass':
    err(summary(['2 pass', '0 fail'], 2)); process.exit(0)
  case 'test-fail':
    err('error: expect(received).toBe(expected)\\n(fail) fixture alpha [0.2ms]\\n' + summary(['1 pass', '1 fail'], 2)); process.exit(1)
  case 'load-error':
    err('# Unhandled error between tests\\n-------------------------------\\nerror: packages/adapter-tests/limitations/broken.ts must \\u0060export default defineLimitation({...})\\u0060\\n-------------------------------\\n\\n' + summary(['0 pass', '1 fail', '1 error'], 1)); process.exit(1)
  case 'error-after-pass':
    err('# Unhandled error between tests\\nerror: Cannot find module ./missing\\n' + summary(['1 pass', '0 fail', '1 error'], 1)); process.exit(1)
  case 'stray-counts':
    out(' 3 pass\\n 0 fail\\n')
    err('# Unhandled error between tests\\nerror: boom\\n' + summary(['0 pass', '1 fail', '1 error'], 1)); process.exit(1)
  case 'fail-exit-zero':
    err(summary(['1 pass', '1 fail'], 2)); process.exit(0)
  case 'error-exit-zero':
    err(summary(['1 pass', '0 fail', '1 error'], 1)); process.exit(0)
  case 'skip-only':
    err(summary(['0 pass', '1 skip', '0 fail'], 1)); process.exit(0)
  case 'no-summary':
    process.exit(0)
  case 'no-match':
    err('error: regex "nope" matched 0 tests. Searched 1 file (skipping 2 tests) [74.00ms]\\n'); process.exit(1)
  case 'exit-only':
    process.exit(3)
  case 'signal':
    process.kill(process.pid, 'SIGKILL')
  case 'hang':
    setTimeout(() => { err(summary(['2 pass', '0 fail'], 2)); process.exit(0) }, 30000)
    break
  case 'pass-with-marks':
    // A passing suite whose tests print lines that look like bun's failure marks.
    out('\\u2717 negative case correctly rejected\\n(fail) printed by a test\\n')
    err('\\u2717 logged to stderr by a passing test\\n' + summary(['2 pass', '0 fail'], 2)); process.exit(0)
  case 'fail-with-marks':
    out('\\u2717 negative case correctly rejected\\n')
    err('(fail) fixture alpha [0.2ms]\\n' + summary(['1 pass', '1 fail'], 2)); process.exit(1)
  case 'ignore-sigterm':
    process.on('SIGTERM', () => {})
    setTimeout(() => { err(summary(['2 pass', '0 fail'], 2)); process.exit(0) }, 30000)
    break
  case 'grandchild-outlives':
    grandchild()
    err(summary(['2 pass', '0 fail'], 2)); process.exit(0)
  case 'grandchild-hang':
    grandchild()
    process.on('SIGTERM', () => {})
    setTimeout(() => process.exit(0), 30000)
    break
}
`

/** Whether `pid` is a live process; a zombie awaiting its reaper counts as gone. */
function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
  } catch {
    return false
  }
  try {
    return !/^\S+ \(.*\) Z/.test(readFileSync(`/proc/${pid}/stat`, 'utf8'))
  } catch {
    return false
  }
}

/**
 * Wait until `pid` is gone. SIGKILL is delivered asynchronously, so a process
 * that smoke has just killed can still look alive for a few milliseconds on a
 * loaded machine; only a process still alive after the wait was left behind.
 */
function waitUntilGone(pid: number, timeoutMs = 5000): boolean {
  const deadline = Date.now() + timeoutMs
  while (isAlive(pid)) {
    if (Date.now() >= deadline) return false
    Bun.sleepSync(25)
  }
  return true
}

function runSmoke(
  modes: Record<string, string>,
  only: string,
  extraEnv: Record<string, string> = {},
  bunOnPath = true,
) {
  const bin = mkdtempSync(join(tmpdir(), 'bf-smoke-fake-bun-'))
  try {
    if (bunOnPath) {
      writeFileSync(join(bin, 'bun'), FAKE_BUN)
      chmodSync(join(bin, 'bun'), 0o755)
    }
    const started = performance.now()
    const result = Bun.spawnSync([process.execPath, 'scripts/smoke-fixtures.ts', 'alpha', '--only', only], {
      cwd: root,
      env: { ...process.env, PATH: bin, FAKE_BUN_MODES: JSON.stringify(modes), ...extraEnv },
      stdout: 'pipe',
      stderr: 'pipe',
    })
    return {
      exitCode: result.exitCode,
      seconds: (performance.now() - started) / 1000,
      stdout: result.stdout.toString(),
      output: result.stdout.toString() + result.stderr.toString(),
    }
  } finally {
    rmSync(bin, { recursive: true, force: true })
  }
}

describe('fixture smoke verdict', () => {
  test('passes and exits 0 only when every suite passed', () => {
    const r = runSmoke({}, 'hono,jinja')
    expect(r.exitCode).toBe(0)
    expect(r.stdout).toContain('✔ hono')
    expect(r.stdout).toContain('✔ jinja')
    expect(r.stdout).toContain('✔ "alpha" passes on 2 suites')
  })

  // Each row: fake outcome for the jinja suite (hono passes alongside it),
  // and the reason the failure list must name.
  const cases: Array<[mode: string, reason: string]> = [
    ['test-fail', 'jinja: (fail) fixture alpha'],
    // The reported case: a limitation file fails to load. bun counts it as
    // "1 fail" but prints no "(fail)" line.
    ['load-error', 'jinja: 1 unhandled error outside a test'],
    ['error-after-pass', 'jinja: 1 unhandled error outside a test'],
    ['stray-counts', 'jinja: 1 unhandled error outside a test'],
    ['fail-exit-zero', 'jinja: 1 failing test without a (fail) line'],
    ['error-exit-zero', 'jinja: 1 unhandled error outside a test'],
    ['skip-only', 'jinja: no test passed'],
    ['no-summary', 'jinja: bun test printed no summary'],
    ['no-match', 'jinja: the pattern matched no test'],
    ['exit-only', 'jinja: bun test exited 3'],
    ['signal', 'jinja: bun test was killed by SIGKILL'],
  ]
  for (const [mode, reason] of cases) {
    test(`fails and exits 1 when a suite ends with ${mode}`, () => {
      const r = runSmoke({ 'adapter-jinja': mode }, 'hono,jinja')
      expect(r.exitCode).toBe(1)
      expect(r.stdout).toContain('✔ hono')
      expect(r.stdout).toContain('✖ jinja')
      expect(r.output).toContain(reason)
      expect(r.output).toContain('✖ "alpha" fails on 1 of 2 suites')
      expect(r.output).not.toContain('passes on')
    })
  }

  // bun colours its output under FORCE_COLOR=1 and the CRLF variant stands in
  // for any line-end translation: neither may turn a pass into a failure or
  // hide a failure.
  for (const style of ['color', 'crlf']) {
    test(`reads ${style} output: a passing suite passes`, () => {
      const r = runSmoke({}, 'hono,jinja', { FAKE_BUN_STYLE: style })
      expect(r.output).not.toContain('no test passed')
      expect(r.exitCode).toBe(0)
      expect(r.stdout).toMatch(/✔ jinja\s+2 pass\s+0 fail/)
      expect(r.stdout).toContain('✔ "alpha" passes on 2 suites')
    })
    const styledCases: Array<[mode: string, reason: string]> = [
      ['test-fail', 'jinja: (fail) fixture alpha'],
      ['load-error', 'jinja: 1 unhandled error outside a test'],
      ['skip-only', 'jinja: no test passed (1 skipped)'],
      ['no-match', 'jinja: the pattern matched no test'],
    ]
    for (const [mode, reason] of styledCases) {
      test(`reads ${style} output: ${mode} fails`, () => {
        const r = runSmoke({ 'adapter-jinja': mode }, 'hono,jinja', { FAKE_BUN_STYLE: style })
        expect(r.exitCode).toBe(1)
        expect(r.stdout).toContain('✔ hono')
        expect(r.stdout).toContain('✖ jinja')
        expect(r.output).toContain(reason)
        expect(r.output).not.toContain('without a (fail) line')
      })
    }
  }

  // The counts decide; a line a test prints that starts like bun's failure
  // mark only explains a failure the counts already show.
  for (const style of ['plain', 'color', 'crlf']) {
    test(`a passing suite whose tests print \u2717 / (fail) lines still passes (${style})`, () => {
      const r = runSmoke({ 'adapter-jinja': 'pass-with-marks' }, 'jinja', { FAKE_BUN_STYLE: style })
      expect(r.output).not.toContain('jinja: (fail)')
      expect(r.exitCode).toBe(0)
      expect(r.stdout).toMatch(/✔ jinja\s+2 pass\s+0 fail/)
    })
    test(`a failing suite is failed by its counts and named by its (fail) line (${style})`, () => {
      const r = runSmoke({ 'adapter-jinja': 'fail-with-marks' }, 'jinja', { FAKE_BUN_STYLE: style })
      expect(r.exitCode).toBe(1)
      expect(r.stdout).toMatch(/✖ jinja\s+1 pass\s+1 fail/)
      expect(r.output).toContain('jinja: (fail) fixture alpha')
      expect(r.output).not.toContain('jinja: (fail) negative case')
    })
  }

  test('reports the counts of the final summary, not a test\'s own output', () => {
    const r = runSmoke({ 'adapter-jinja': 'stray-counts' }, 'jinja')
    expect(r.stdout).toMatch(/✖ jinja\s+0 pass\s+1 fail/)
  })

  test('fails a suite that runs past the timeout', () => {
    const r = runSmoke({ 'adapter-jinja': 'hang' }, 'hono,jinja', { BF_SMOKE_SUITE_TIMEOUT_SECONDS: '1' })
    expect(r.exitCode).toBe(1)
    expect(r.output).toContain('jinja: bun test timed out after 1s')
    expect(r.output).not.toContain('passes on')
  })

  test('kills a suite that ignores SIGTERM at the timeout, then runs the next suite', () => {
    const r = runSmoke({ 'adapter-jinja': 'ignore-sigterm' }, 'jinja,go-template', { BF_SMOKE_SUITE_TIMEOUT_SECONDS: '1' })
    expect(r.exitCode).toBe(1)
    expect(r.output).toContain('jinja: bun test timed out after 1s')
    expect(r.stdout).toContain('✔ go-template')
    expect(r.seconds).toBeLessThan(15)
  }, 30_000)

  const leftBehind: Array<[mode: string, verdict: string]> = [
    ['grandchild-outlives', '✔ jinja'],
    ['grandchild-hang', '✖ jinja'],
  ]
  for (const [mode, verdict] of leftBehind) {
    test(`does not wait on, and kills, a process the suite left behind (${mode})`, () => {
      const pidDir = mkdtempSync(join(tmpdir(), 'bf-smoke-pid-'))
      const pidFile = join(pidDir, 'pid')
      try {
        const r = runSmoke({ 'adapter-jinja': mode }, 'jinja', { BF_SMOKE_SUITE_TIMEOUT_SECONDS: '3', FAKE_BUN_PIDFILE: pidFile })
        expect(r.stdout).toContain(verdict)
        expect(r.seconds).toBeLessThan(15)
        const pid = Number(readFileSync(pidFile, 'utf8'))
        expect(waitUntilGone(pid)).toBe(true)
      } finally {
        rmSync(pidDir, { recursive: true, force: true })
      }
    }, 30_000)
  }

  test('fails when bun test cannot be started', () => {
    const r = runSmoke({}, 'hono', {}, false)
    expect(r.exitCode).toBe(1)
    expect(r.output).toContain('hono: bun test could not start')
    expect(r.output).toContain('✖ "alpha" fails on 1 of 1 suites')
  })

  test('rejects a malformed timeout instead of running without one', () => {
    const r = runSmoke({}, 'hono', { BF_SMOKE_SUITE_TIMEOUT_SECONDS: 'soon' })
    expect(r.exitCode).toBe(2)
    expect(r.output).toContain('BF_SMOKE_SUITE_TIMEOUT_SECONDS')
  })

  // setTimeout holds at most 2^31-1 ms; one second past it would fire at once.
  test('accepts the longest timeout a timer can hold', () => {
    const r = runSmoke({}, 'hono', { BF_SMOKE_SUITE_TIMEOUT_SECONDS: String(MAX_SUITE_TIMEOUT_SECONDS) })
    expect(r.exitCode).toBe(0)
    expect(r.stdout).toContain('✔ hono')
  })

  test('rejects a timeout one second longer than a timer can hold', () => {
    const r = runSmoke({}, 'hono', { BF_SMOKE_SUITE_TIMEOUT_SECONDS: String(MAX_SUITE_TIMEOUT_SECONDS + 1) })
    expect(r.exitCode).toBe(2)
    expect(r.output).toContain(`from 1 to ${MAX_SUITE_TIMEOUT_SECONDS}`)
    expect(r.stdout).not.toContain('hono')
  })
})

describe('parseSuiteTimeout', () => {
  test('the limit is the last whole second within 2^31-1 ms', () => {
    expect(MAX_SUITE_TIMEOUT_SECONDS).toBe(2147483)
    expect(MAX_SUITE_TIMEOUT_SECONDS * 1000).toBeLessThanOrEqual(2 ** 31 - 1)
    expect((MAX_SUITE_TIMEOUT_SECONDS + 1) * 1000).toBeGreaterThan(2 ** 31 - 1)
  })

  test('unset or empty means the default', () => {
    expect(parseSuiteTimeout(undefined, 1200)).toBe(1200)
    expect(parseSuiteTimeout('', 1200)).toBe(1200)
  })

  test('plain whole seconds within the limit are accepted', () => {
    expect(parseSuiteTimeout('1', 1200)).toBe(1)
    expect(parseSuiteTimeout('90', 1200)).toBe(90)
    expect(parseSuiteTimeout('2147483', 1200)).toBe(2147483)
  })

  for (const raw of ['0', '-1', '+5', '1.5', '1.0', 'NaN', 'Infinity', '1e3', '0x10', ' 5', '5 ', '05', 'soon', '2147484', '99999999999999999999']) {
    test(`rejects ${JSON.stringify(raw)}`, () => {
      expect(parseSuiteTimeout(raw, 1200)).toHaveProperty('error')
    })
  }
})

describe('judgeSuiteRun reads only bun\'s report', () => {
  const passing = ' 2 pass\n 0 fail\nRan 2 tests across 1 file. [5.00ms]\n'

  test('a test\'s stdout cannot fail a clean run', () => {
    const stdout = '\u2717 negative case\n(fail) printed\n 0 pass\n 3 fail\nRan 3 tests across 1 file.\nerror: regex "x" matched 0 tests.\n'
    expect(judgeSuiteRun({ exitCode: 0, stdout, stderr: passing }).problems).toEqual([])
  })

  test('a \u2717 line on stderr does not fail a clean run', () => {
    expect(judgeSuiteRun({ exitCode: 0, stdout: '', stderr: `\u2717 logged by a passing test\n${passing}` }).problems).toEqual([])
  })

  test('a summary printed by a test on stdout does not stand in for a missing one', () => {
    const stdout = ' 2 pass\n 0 fail\nRan 2 tests across 1 file.\n'
    expect(judgeSuiteRun({ exitCode: 0, stdout, stderr: '' }).problems).toEqual([
      'bun test printed no summary (it exited before the run finished)',
    ])
  })
})

// Output captured verbatim from bun 1.4.4, including the lines the fake
// above leaves out (`expect() calls`, the `bun test` banner).
describe('judgeSuiteRun on real bun output', () => {
  test('a clean run passes', () => {
    const output = 'bun test v1.4.4 (38afee6c8)\n\n 7 pass\n 2 filtered out\n 0 fail\n 21 expect() calls\nRan 7 tests across 1 file. [1.06s]\n'
    expect(judgeSuiteRun({ exitCode: 0, stdout: '', stderr: output })).toEqual({ pass: 7, fail: 0, skip: 0, errors: 0, problems: [] })
  })

  test('a limitation file that fails to load fails the suite', () => {
    const output = [
      'bun test v1.4.4 (38afee6c8)',
      '',
      '# Unhandled error between tests',
      '-------------------------------',
      "error: packages/adapter-tests/limitations/broken.ts must `export default defineLimitation({...})` with a kind of 'silent' | 'refusal' | 'by-design'",
      '-------------------------------',
      '',
      '',
      ' 0 pass',
      ' 1 fail',
      ' 1 error',
      'Ran 1 test across 1 file. [1368.00ms]',
    ].join('\n')
    const verdict = judgeSuiteRun({ exitCode: 1, stdout: '', stderr: output })
    expect(verdict).toMatchObject({ pass: 0, fail: 1, errors: 1 })
    expect(verdict.problems).toEqual([
      '1 unhandled error outside a test (a module such as a limitation file failed to load, or code threw between tests)',
    ])
  })

  test('a clean run printed with FORCE_COLOR=1 passes', () => {
    const output = '\u001b[0m\u001b[1mbun test \u001b[0m\u001b[2mv1.4.4 (38afee6c8)\u001b[0m\n\n\u001b[0m\u001b[32m 1 pass\u001b[0m\n \u001b[0m\u001b[2m1 filtered out\u001b[0m\n\u001b[0m\u001b[2m 0 fail\u001b[0m\nRan 1 test across 1 file. \u001b[0m\u001b[2m[\u001b[1m13.00ms\u001b[0m\u001b[2m]\u001b[0m\n'
    expect(judgeSuiteRun({ exitCode: 0, stdout: '', stderr: output })).toEqual({ pass: 1, fail: 0, skip: 0, errors: 0, problems: [] })
  })

  test('a failing test printed with FORCE_COLOR=1 is listed by its \u2717 line', () => {
    const output = '\u001b[0m\u001b[31m\u2717\u001b[0m\u001b[0m\u001b[1m alpha one\u001b[0m \u001b[0m\u001b[2m[0.22ms\u001b[0m\u001b[2m]\u001b[0m\n\n 0 pass\u001b[0m\n\u001b[0m\u001b[31m 1 fail\u001b[0m\n 1 expect() calls\nRan 1 test across 1 file. \u001b[0m\u001b[2m[\u001b[1m8.00ms\u001b[0m\u001b[2m]\u001b[0m\n'
    expect(judgeSuiteRun({ exitCode: 1, stdout: '', stderr: output }).problems).toEqual(['(fail) alpha one [0.22ms]'])
  })

  test('a load error printed with FORCE_COLOR=1 fails the suite', () => {
    const output = '\u001b[1m\u001b[2m#\u001b[0m \u001b[31m\u001b[1mUnhandled error\u001b[0m\u001b[2m between tests\u001b[0m\n\u001b[31merror\u001b[0m\u001b[2m: \u001b[0m\u001b[1mCannot find module\u001b[0m\n\n 0 pass\u001b[0m\n\u001b[0m\u001b[31m 1 fail\u001b[0m\n \u001b[0m\u001b[31m1 error\u001b[0m\nRan 1 test across 1 file. \u001b[0m\u001b[2m[\u001b[1m7.00ms\u001b[0m\u001b[2m]\u001b[0m\n'
    expect(judgeSuiteRun({ exitCode: 1, stdout: '', stderr: output })).toMatchObject({ pass: 0, fail: 1, errors: 1 })
  })

  test('a no-match refusal printed with FORCE_COLOR=1 is named', () => {
    const output = '\u001b[31merror\u001b[0m\u001b[2m:\u001b[0m regex \u001b[1m"zzz"\u001b[0m matched 0 tests. Searched 1 file (skipping 2 tests) \u001b[0m\u001b[2m[\u001b[1m9.00ms\u001b[0m\u001b[2m]\u001b[0m\n'
    expect(judgeSuiteRun({ exitCode: 1, stdout: '', stderr: output }).problems).toEqual(['the pattern matched no test'])
  })

  test('CRLF line ends and a progress line overwritten with \\r read like plain output', () => {
    const output = 'running 1/7\rrunning 7/7\r\n 7 pass\r\n 0 fail\r\nRan 7 tests across 1 file. [1.06s]\r\n'
    expect(judgeSuiteRun({ exitCode: 0, stdout: '', stderr: output })).toEqual({ pass: 7, fail: 0, skip: 0, errors: 0, problems: [] })
  })

  test('a failing test is listed by its (fail) line', () => {
    const output = '(fail) alpha one [0.34ms]\n\n 0 pass\n 1 fail\n 1 expect() calls\nRan 1 test across 1 file. [21.00ms]\n'
    expect(judgeSuiteRun({ exitCode: 1, stdout: '', stderr: output }).problems).toEqual(['(fail) alpha one [0.34ms]'])
  })
})
