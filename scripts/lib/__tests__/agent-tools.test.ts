import { describe, expect, test } from 'bun:test'
import { failureLines } from '../../agent/ci-failures'
import { hunksByFile, isGenerated } from '../../agent/diff-brief'
import { bucket, findingLines } from '../../agent/pr-status'

const stamp = (lines: string[]) => lines.map((l) => `2026-01-01T00:00:00.0000000Z ${l}`).join('\n')

describe('ci-failures', () => {
  test('keeps a bun failure with its error and drops passing tests', () => {
    const out = failureLines(
      stamp(['(pass) a', 'error: expect(received).toBe(expected)', 'Expected: 1', '(fail) b', '(pass) c', ' 1 fail']),
    )
    expect(out).toContain('Expected: 1')
    expect(out).toContain('(fail) b')
    expect(out).not.toContain('(pass) a')
  })

  test('keeps go and prove failures', () => {
    expect(failureLines(stamp(['ok x', '--- FAIL: TestX (0.00s)', '    got 1']))).toContain('    got 1')
    expect(failureLines(stamp(['ok 1', 'not ok 2 - x']))).toEqual(['not ok 2 - x'])
  })

  test('keeps the lines above a bare error annotation', () => {
    const out = failureLines(stamp(['  Problem 1: advisory', '##[error]Could not resolve.', '##[error]Process completed with exit code 2.']))
    expect(out[0]).toBe('  Problem 1: advisory')
  })

  test('falls back to the tail before the step failed', () => {
    const out = failureLines(stamp(['composer: advisory blocks install', '##[error]Process completed with exit code 2.', 'cleanup']))
    expect(out[0]).toBe('composer: advisory blocks install')
    expect(out).not.toContain('cleanup')
  })
})

describe('pr-status', () => {
  test('buckets check runs', () => {
    expect(bucket({ status: 'queued', conclusion: null })).toBe('pending')
    expect(bucket({ status: 'completed', conclusion: 'timed_out' })).toBe('fail')
  })

  test('keeps the verdict and findings of a review', () => {
    expect(findingLines('<!-- m -->\nintro\n### Issue\nP1 wrong output\n<sup>footer')).toEqual(['### Issue', 'P1 wrong output'])
  })
})

describe('diff-brief', () => {
  test('collects hunk headers, including for a deleted file', () => {
    const diff = [
      'diff --git a/x.ts b/x.ts',
      '--- a/x.ts',
      '+++ b/x.ts',
      '@@ -1 +1 @@ function f() {',
      '--- not a header',
      'diff --git a/y.ts b/y.ts',
      '--- a/y.ts',
      '+++ /dev/null',
      '@@ -1 +0,0 @@',
    ].join('\n')
    expect([...hunksByFile(diff)]).toEqual([
      ['x.ts', ['L1 function f() {']],
      ['y.ts', ['L0']],
    ])
  })

  test('recognizes generated files', () => {
    expect(isGenerated('ui/support-matrix.lock.json')).toBe(true)
    expect(isGenerated('packages/adapter-tests/fixtures/__snapshots__/a.html')).toBe(true)
    expect(isGenerated('packages/jsx/src/index.ts')).toBe(false)
  })
})
