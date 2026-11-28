import { describe, expect, test } from 'bun:test'
import { chmodSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { judgeSuiteRun } from '../smoke-verdict'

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
const out = s => process.stdout.write(s)
const err = s => process.stderr.write(s)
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
}
`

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
    const result = Bun.spawnSync([process.execPath, 'scripts/smoke-fixtures.ts', 'alpha', '--only', only], {
      cwd: root,
      env: { ...process.env, PATH: bin, FAKE_BUN_MODES: JSON.stringify(modes), ...extraEnv },
      stdout: 'pipe',
      stderr: 'pipe',
    })
    return {
      exitCode: result.exitCode,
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
})

// Output captured verbatim from bun 1.4.4, including the lines the fake
// above leaves out (`expect() calls`, the `bun test` banner).
describe('judgeSuiteRun on real bun output', () => {
  test('a clean run passes', () => {
    const output = 'bun test v1.4.4 (38afee6c8)\n\n 7 pass\n 2 filtered out\n 0 fail\n 21 expect() calls\nRan 7 tests across 1 file. [1.06s]\n'
    expect(judgeSuiteRun({ exitCode: 0, output })).toEqual({ pass: 7, fail: 0, skip: 0, errors: 0, problems: [] })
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
    const verdict = judgeSuiteRun({ exitCode: 1, output })
    expect(verdict).toMatchObject({ pass: 0, fail: 1, errors: 1 })
    expect(verdict.problems).toEqual([
      '1 unhandled error outside a test (a module such as a limitation file failed to load, or code threw between tests)',
    ])
  })

  test('a failing test is listed by its (fail) line', () => {
    const output = '(fail) alpha one [0.34ms]\n\n 0 pass\n 1 fail\n 1 expect() calls\nRan 1 test across 1 file. [21.00ms]\n'
    expect(judgeSuiteRun({ exitCode: 1, output }).problems).toEqual(['(fail) alpha one [0.34ms]'])
  })
})
