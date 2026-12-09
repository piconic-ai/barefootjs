import { describe, expect, test } from 'bun:test'
import { entryKind, lintIssues, render, uncoveredSilentEntries } from '../triage-lint'

const issue = (number: number, ...labels: string[]) => ({ number, title: `t${number}`, labels })
const problems = (...labels: string[]) => lintIssues([issue(1, ...labels)]).map((f) => f.problem)

describe('lintIssues', () => {
  test('a typed, ready enhancement is clean', () => {
    expect(problems('enhancement', 'ready')).toEqual([])
  })

  test('an unlabelled issue lacks both a type and a readiness', () => {
    expect(problems()).toHaveLength(2)
  })

  test('two type labels are rejected; performance and documentation are topics, not types', () => {
    expect(problems('tech-debt', 'chore', 'ready')[0]).toContain('more than one type')
    expect(problems('enhancement', 'performance', 'ready')).toEqual([])
    expect(problems('performance', 'ready')[0]).toContain('no type label')
  })

  test('two readiness labels are rejected', () => {
    expect(problems('enhancement', 'ready', 'needs-design')[0]).toContain('more than one readiness')
  })

  test('`blocked` alone satisfies readiness and composes with the type', () => {
    expect(problems('enhancement', 'blocked')).toEqual([])
  })

  test('a bug needs a contract label', () => {
    expect(problems('bug', 'ready')[0]).toContain('contract label')
    expect(problems('bug', 'ready', 'contract:silent')).toEqual([])
  })

  test('a tracker is needs-design or ready, not needs-repro and not neither', () => {
    expect(problems('tracker', 'tech-debt', 'ready')).toEqual([])
    expect(problems('tracker', 'tech-debt', 'needs-design')).toEqual([])
    expect(problems('tracker', 'tech-debt', 'needs-repro').some((p) => p.includes('tracker must be'))).toBe(true)
    expect(problems('tracker', 'tech-debt').some((p) => p.includes('tracker must be'))).toBe(true)
  })

  test("another workflow's tracking issue is exempt", () => {
    expect(problems('nightly-sweep')).toEqual([])
  })
})

describe('registry coverage', () => {
  const entries = [
    { id: 'alpha', kind: 'silent' },
    { id: 'beta', kind: 'silent' },
    { id: 'gamma', kind: 'refusal' },
  ]

  test('only silent entries a tracker does not mention are reported', () => {
    expect(uncoveredSilentEntries(entries, ['- [ ] x (registry: `alpha`)'])).toEqual(['beta'])
  })

  test('a refusal or by-design entry is never reported', () => {
    expect(uncoveredSilentEntries(entries, [])).toEqual(['alpha', 'beta'])
  })

  test('entryKind reads the kind slot of an entry source', () => {
    expect(entryKind("export default defineLimitation({\n  kind: 'by-design',\n  title: 'x',\n})")).toBe('by-design')
    expect(entryKind('export default {}')).toBeUndefined()
  })
})

describe('render', () => {
  test('lists findings and truncates a long registry list', () => {
    const out = render([{ number: 7, title: 'T', problem: 'no type label' }], ['a', 'b', 'c'], 2)
    expect(out).toContain('- #7 T: no type label')
    expect(out).toContain('… and 1 more')
  })

  test('prints the whole registry list by default', () => {
    const ids = Array.from({ length: 60 }, (_, i) => `id-${i}`)
    expect(render([], ids)).toContain('`id-59`')
  })
})
