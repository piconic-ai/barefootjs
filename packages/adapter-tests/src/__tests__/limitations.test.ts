/**
 * Lint for the known-limitation registry (`packages/adapter-tests/limitations/`).
 *
 * The registry is the source of truth for what is limited; this test
 * keeps every entry in the one fixed shape `src/limitations.ts` documents
 * so entries read alike and never grow into prose reports:
 *
 *   - every file in the directory loads as an entry (discovery is the
 *     directory listing itself, so there is no second list to drift);
 *   - the id (file name) is a kebab-case slug;
 *   - every text slot is one line with no trailing period;
 *   - `given` names no adapter (affected adapters are derived from pins);
 *   - `actual` (silent kind) starts with a verb;
 *   - no slot references an issue or PR (`#1234`, a github.com URL) —
 *     those pointers rot; git history holds the story;
 *   - `fixtures` is non-empty, each id exists in the corpus, is not an
 *     escape twin, and has a single owner except for the pinned overlaps.
 *
 * The other half — every pin cites an existing id, every listed fixture
 * is actually pinned under that id somewhere — needs every adapter
 * loaded and lives in `packages/compat/src/__tests__/limitations-join.test.ts`.
 */

import { describe, test, expect } from 'bun:test'
import { resolve } from 'node:path'
import { npmPublishablePackages } from '../../../../scripts/lib/npm-packages'
import { jsxFixtures } from '../../fixtures'
import { limitations, listLimitationIds } from '../../limitations'
import { LIMITATION_ID_RE, limitationDiagnostics, type Limitation } from '../limitations'

const repoRoot = resolve(import.meta.dir, '../../../..')

/**
 * Words that name an adapter, derived from the workspace: every published
 * `packages/adapter-*` package's short name (`@barefootjs/go-template` →
 * `go-template`), plus its space-separated spelling. Not hand-listed, so a
 * new adapter package is covered the moment it exists. Adapter *ids* that
 * differ from the package name (`minijinja` for `@barefootjs/rust`) are
 * checked from the loaded adapters in `limitations-join.test.ts`.
 */
const ADAPTER_WORDS = npmPublishablePackages(repoRoot)
  .filter(p => p.rel.startsWith('packages/adapter-'))
  .map(p => p.pkg.name.replace(/^@barefootjs\//, ''))
  .flatMap(name => (name.includes('-') ? [name, name.replace(/-/g, ' ')] : [name]))

/** `actual` must say what renders, starting with a verb from this (growable) list. */
const ACTUAL_VERBS = ['renders', 'emits', 'drops', 'seeds', 'reuses', 'omits', 'leaves', 'keeps', 'throws', 'mirrors']

const ISSUE_REF_RE = /(^|[^\w/`])#\d+\b|github\.com/i

function textSlots(entry: Limitation): Array<[string, string]> {
  const slots: Array<[string, string]> = [
    ['title', entry.title],
    ['given', entry.given],
    ['expected', entry.expected],
  ]
  if (entry.actual !== undefined) slots.push(['actual', entry.actual])
  if (entry.kind === 'by-design') slots.push(['reason', entry.reason])
  return slots
}

/** Every `escapes[].fixture` id declared anywhere in the corpus — never a limitation's own repro. */
const escapeTwinIds = new Set(jsxFixtures.flatMap(f => (f.escapes ?? []).map(e => e.fixture)))
const corpusIds = new Set(jsxFixtures.map(f => f.id))

describe('limitation registry', () => {
  test('every file in the directory is loaded as an entry, in id order', () => {
    expect(limitations.map(l => l.id)).toEqual(listLimitationIds())
  })

  test('at least one entry is registered', () => {
    expect(limitations.length).toBeGreaterThan(0)
  })

  // By-design output differences may overlap a defect. The DataTable filter
  // has a DSL refusal and a CSR render divergence. The style spread has a Go
  // refusal and a Pebble render divergence. Go's child constructor refusals
  // can coexist with a more specific refusal or render divergence elsewhere.
  // One fixture holding two refused reads (a `typeof` memo and a method-call memo)
  // is refused for both reasons, and cites each entry.
  // A const handed to a child (a shorthand method call, a callback-computed
  // value) is refused on Go's constructor and renders empty elsewhere.
  // A found element read as text is refused where the render would fail
  // (go-template, mojolicious) and renders empty elsewhere.
  // An object memo's row printed as text is refused on Go beside a loop and
  // renders the object stringified elsewhere.
  // The compat suite checks that an adapter never declares both outcomes.
  test('defect overlaps match the exact pairs declared across adapters', () => {
    const owners = new Map<string, string[]>()
    for (const entry of limitations) {
      if (entry.kind === 'by-design' && entry.actual !== undefined) continue
      for (const fixtureId of entry.fixtures) {
        owners.set(fixtureId, [...(owners.get(fixtureId) ?? []), entry.id])
      }
    }
    const shared = [...owners.entries()].filter(([, ids]) => ids.length > 1)
    expect(shared).toEqual([
      ['destructure-default-spread-inline-child-prop', ['array-literal-element-spread', 'go-constructor-child-prop']],
      ['destructure-default-spread-const-child-prop', ['array-literal-element-spread', 'go-constructor-child-prop']],
      ['literal-const-method-shorthand-child-prop', ['child-prop-literal-const-method-call', 'unbound-const-read-handed-on']],
      ['component-const-callback-find-read', ['component-const-callback-element-read', 'component-const-callback-method-read']],
      ['component-const-filter-read', ['component-const-callback-element-read', 'component-const-callback-method-read']],
      ['module-const-inherited-key-child-prop', ['const-literal-inherited-key', 'go-constructor-child-prop']],
      ['module-let-pushed-array-loop', ['csr-module-initialization-write', 'module-let-reassigned-const-read']],
      ['module-let-reassigned-array-loop', ['csr-module-initialization-write', 'module-let-reassigned-const-read']],
      ['module-let-reassigned-const-read-alias', ['csr-module-initialization-write', 'module-let-reassigned-const-read']],
      ['module-let-reassigned-const-read-attribute', ['csr-module-initialization-write', 'module-let-reassigned-const-read']],
      ['module-let-reassigned-const-read-chain', ['csr-module-initialization-write', 'module-let-reassigned-const-read']],
      ['module-let-reassigned-const-read-child', ['csr-module-initialization-write', 'module-let-reassigned-const-read']],
      ['module-let-reassigned-const-read-condition', ['csr-module-initialization-write', 'module-let-reassigned-const-read']],
      ['module-let-reassigned-const-read-delete', ['csr-module-initialization-write', 'module-let-reassigned-const-read']],
      ['module-let-reassigned-const-read-destructured-alias', ['csr-module-initialization-write', 'module-let-reassigned-const-read']],
      ['module-let-reassigned-const-read-destructuring-write', ['csr-module-initialization-write', 'module-let-reassigned-const-read']],
      ['module-let-reassigned-const-read-reassigned-alias', ['csr-module-initialization-write', 'module-let-reassigned-const-read']],
      ['module-let-reassigned-const-read-escape', ['csr-module-initialization-write', 'module-let-reassigned-const-read']],
      ['module-let-reassigned-const-read-object', ['csr-module-initialization-write', 'module-let-reassigned-const-read']],
      ['module-let-reassigned-const-read-text', ['csr-module-initialization-write', 'module-let-reassigned-const-read']],
      ['module-let-reassigned-const-read-values-alias', ['csr-module-initialization-write', 'module-let-reassigned-const-read']],
      ['module-let-reassigned-const-read-values-callback', ['csr-module-initialization-write', 'module-let-reassigned-const-read']],
      ['module-let-reassigned-const-read-populated-slot', ['csr-module-initialization-write', 'module-let-reassigned-const-read']],
      ['module-let-reassigned-const-read-assigned-destination', ['csr-module-initialization-write', 'module-let-reassigned-const-read']],
      ['module-let-reassigned-const-read-exported-class', ['csr-module-initialization-write', 'module-let-reassigned-const-read']],
      ['module-let-reassigned-const-read-map-key', ['csr-module-initialization-write', 'module-let-reassigned-const-read']],
      ['child-prop-typeof', ['go-constructor-child-prop', 'server-read-unlowered-operator']],
      ['component-const-callback-child-prop', ['go-constructor-child-prop', 'unbound-const-read-handed-on']],
      ['server-value-child-prop-typeof-out-of-vocabulary', ['go-constructor-child-prop', 'server-read-unlowered-operator']],
      ['memo-object-literal-printed-whole', ['object-memo-whole-use', 'object-text-child']],
      ['server-value-extra-static-object-spread-style', ['pebble-spread-object-style', 'settled-intrinsic-spread']],
      ['memo-typeof-method-call-prop', ['server-read-unlowered-operator', 'unlowered-method-call']],
    ])
  })

  for (const entry of limitations) {
    describe(entry.id, () => {
      test('id is a kebab-case slug', () => {
        expect(entry.id).toMatch(LIMITATION_ID_RE)
      })

      for (const [name, text] of textSlots(entry)) {
        test(`${name} is one line with no trailing period`, () => {
          expect(text.trim()).toBe(text)
          expect(text.length).toBeGreaterThan(0)
          expect(text).not.toMatch(/\n/)
          if (name !== 'reason') expect(text).not.toMatch(/\.$/)
        })

        test(`${name} references no issue or PR`, () => {
          expect(text).not.toMatch(ISSUE_REF_RE)
        })
      }

      test('given names no adapter package (affected adapters are derived from pins)', () => {
        expect(ADAPTER_WORDS.length).toBeGreaterThan(0)
        const lower = entry.given.toLowerCase()
        const named = ADAPTER_WORDS.filter(w => new RegExp(`(^|[^a-z-])${w}([^a-z-]|$)`).test(lower))
        expect(named).toEqual([])
      })

      if (entry.actual !== undefined) {
        const actual = entry.actual
        test('actual starts with a verb', () => {
          const first = actual.split(/\s+/)[0].toLowerCase()
          expect(ACTUAL_VERBS).toContain(first)
        })
      } else {
        test('diagnostic codes are BFnnn', () => {
          const codes = limitationDiagnostics(entry)
          expect(codes.length).toBeGreaterThan(0)
          for (const code of codes) expect(code).toMatch(/^BF\d{3}$/)
        })
      }

      test('fixtures are non-empty, unique, in the corpus, and not escape twins', () => {
        expect(entry.fixtures.length).toBeGreaterThan(0)
        expect(new Set(entry.fixtures).size).toBe(entry.fixtures.length)
        const missing = entry.fixtures.filter(id => !corpusIds.has(id))
        expect(missing).toEqual([])
        const twins = entry.fixtures.filter(id => escapeTwinIds.has(id))
        expect(twins).toEqual([])
      })
    })
  }
})
