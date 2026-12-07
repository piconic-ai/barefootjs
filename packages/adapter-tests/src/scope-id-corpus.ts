/**
 * The scope-id corpus and its two ledgers (spec/scope-ids.md).
 *
 * `scope-id-conformance.ts` renders every input of `SCOPE_ID_CORPUS` with the
 * Hono reference and with an adapter, reads every scope id out of both
 * documents with `scopeIdsOf`, and compares the lists byte for byte, with no
 * id normalization. This module is the pure half (no `bun:test`), so
 * `packages/compat` can read the ledger as a pin site of the limitation
 * registry.
 *
 * The ledger is an adapter's own `scopeIdLedger` (declared in the adapter's
 * package, next to its `renderDivergences`; see `ScopeIdLedger`). It is
 * shrink-only and asserted both ways: a declaration that no longer holds
 * fails ("remove the declaration"), and an adapter with none must match.
 */

import type { ScopeIdLedger } from '@barefootjs/jsx'
import { forEachTagAndComment, tagAttributes } from './exposure-conformance'

/**
 * How a corpus input places its component:
 *
 * - `harness`: the fixture is rendered as every conformance fixture is, one
 *   root with the host's own props. The root is minted, not named: the
 *   suite passes `MINT_ROOT_PROPS`.
 * - `host`: the host places `calls` instances of the component itself, in one
 *   page: a runtime's `island(name, props)` called `calls` times, and for the
 *   reference `calls` sibling `<Component />` roots rendered in one response.
 */
export type ScopeIdPlacement = 'harness' | 'host'

export interface ScopeIdInput {
  /** The corpus fixture (`packages/adapter-tests/fixtures/<id>.ts`); also the key in every ledger. */
  fixture: string
  placement: ScopeIdPlacement
  /** `host` only: how many roots the host places. */
  calls?: number
}

/**
 * What the suite passes as props so that a harness mints the root's scope id
 * through its runtime instead of naming it (`'test'`): `__instanceId` is
 * `null`, not absent. The Hono harness spreads `props` after its own
 * `__instanceId="test"`, so the value overrides it; a template harness
 * treats a `null` as "no host-given id".
 */
export const MINT_ROOT_PROPS: Readonly<Record<string, unknown>> = Object.freeze({ __instanceId: null })

/**
 * The inputs, each chosen for the field of the hash input it exercises
 * (`spec/scope-ids.md` "Derivation"). Fixtures named `scope-id-*` exist for
 * this suite; the `unit-*` ones are the ownership fixtures.
 *
 * Async domains are not here: the template runtimes render synchronously and
 * no template adapter has an async boundary, so there is no second domain to
 * compare. Hono's own are held by `packages/adapter-hono`'s tests.
 */
export const SCOPE_ID_CORPUS: readonly ScopeIdInput[] = [
  // child position: the parent's slot scope, no loop; same name twice, another name
  { fixture: 'scope-id-slot-children', placement: 'harness' },
  // row path: the key, the index, both keys of two loops, a duplicate key (k advances)
  { fixture: 'scope-id-keyed-loop', placement: 'harness' },
  { fixture: 'scope-id-index-key-loop', placement: 'harness' },
  { fixture: 'scope-id-nested-loops', placement: 'harness' },
  { fixture: 'scope-id-duplicate-keys', placement: 'harness' },
  // key text: non-ASCII, colon, an integer; the empty key
  { fixture: 'scope-id-row-key-shapes', placement: 'harness' },
  { fixture: 'scope-id-empty-row-key', placement: 'harness' },
  // a component without its own id passes the row path on
  { fixture: 'scope-id-loop-through-server-component', placement: 'harness' },
  // a loop with no key (fragment rows): the client child takes the loop's slot scope
  { fixture: 'scope-id-unkeyed-loop', placement: 'harness' },
  // units: a region child of a shell host, a permanent node in the shell, in a region, same-unit host link
  { fixture: 'unit-region-child-independent-root', placement: 'harness' },
  { fixture: 'unit-permanent-child-independent-root', placement: 'harness' },
  { fixture: 'scope-id-permanent-in-region', placement: 'harness' },
  { fixture: 'unit-same-unit-child-keeps-host-link', placement: 'harness' },
  // the other two markers: a fragment root's comment pair (bf-scope), a portal's owner (bf-po)
  { fixture: 'fragment-root-keyed-loop-row', placement: 'harness' },
  { fixture: 'loop-row-child-own-child-row-prop-portal', placement: 'harness' },
  // roots: host-placed, two of one name (occurrence number)
  { fixture: 'scope-id-two-roots', placement: 'host', calls: 2 },
]

/** What the ledger says about one input whose ids `differs` from (or equal) the reference's. */
export type ScopeIdVerdict = 'ok' | 'must-match' | 'by-design-but-equal'

export function judgeScopeIds(ledger: ScopeIdLedger, fixture: string, differs: boolean): ScopeIdVerdict {
  if (ledger.pending) return 'ok'
  if (ledger.byDesign?.[fixture]) return differs ? 'ok' : 'by-design-but-equal'
  return differs ? 'must-match' : 'ok'
}

/** Where a scope id was written: an attribute, or the open comment of a fragment root (`bf-scope`, and its `h=` host link). */
export type ScopeIdMarker = 'bf-s' | 'bf-h' | 'bf-po' | 'bf-scope' | 'bf-scope-host'

/**
 * Every scope id in `html`, in document order, with the marker that carries
 * it: per opening tag its `bf-s`, `bf-h` and `bf-po` (in that order, whatever
 * order the tag spells them), and per `<!--bf-scope:ID|h=HOST|...-->` comment
 * the id and the host. The marker is part of what is compared: `bf-h` (a host
 * link) and `bf-po` (a portal owner) drive different runtime behavior, so the
 * same id under another marker is a different answer. Ids are read as
 * emitted: no decoding beyond the HTML attribute's own, no normalization (the
 * unit tag, the async tag and `_sN` stay).
 *
 * The `bf-call` marker of an independent root is not read: it names the call
 * site (the id the host would have given the call), which a template adapter
 * writes on its own schedule (`independent-root-across-units`), and it is not
 * an id of an instance.
 */
export function scopeRefsOf(html: string): Array<{ marker: ScopeIdMarker; id: string }> {
  const refs: Array<{ marker: ScopeIdMarker; id: string }> = []
  forEachTagAndComment(html, {
    comment: text => {
      if (!text.startsWith('bf-scope:')) return
      const segments = text.slice('bf-scope:'.length).split('|')
      refs.push({ marker: 'bf-scope', id: segments[0] })
      if (segments[1]?.startsWith('h=')) refs.push({ marker: 'bf-scope-host', id: segments[1].slice(2) })
    },
    tag: text => {
      const attrs = tagAttributes(text)
      for (const marker of ['bf-s', 'bf-h', 'bf-po'] as const) {
        const value = attrs.get(marker)
        if (value !== undefined) refs.push({ marker, id: value })
      }
    },
  })
  return refs
}

/** `scopeRefsOf` as the strings the suite compares and prints: `marker=id`. */
export function scopeIdsOf(html: string): string[] {
  return scopeRefsOf(html).map(ref => `${ref.marker}=${ref.id}`)
}

/** The id of one `scopeIdsOf` entry. */
export const idOfRef = (ref: string): string => ref.slice(ref.indexOf('=') + 1)

const SLOT_SCOPE = /_s\d+$/

/**
 * The minted `bf-s` values of `html` that occur more than once, in
 * first-occurrence order. A slot scope (`Host_xxxxxx_s0`) is not a mint: a
 * child the host initializes, and a component that takes its host's scope,
 * carry the slot's id, which every row of a loop repeats (the host tells the
 * rows apart by `bf-m` and the row's `data-key`).
 */
export function repeatedMintedScopes(html: string): string[] {
  const seen = new Set<string>()
  const repeated = new Set<string>()
  forEachTagAndComment(html, {
    comment: () => {},
    tag: text => {
      const value = tagAttributes(text).get('bf-s')
      if (value === undefined || SLOT_SCOPE.test(value)) return
      if (seen.has(value)) repeated.add(value)
      seen.add(value)
    },
  })
  return [...repeated]
}

/**
 * Where two id lists first differ, for a failure message that names the id:
 * `null` when they are equal.
 */
export function firstDifference(
  expected: readonly string[],
  actual: readonly string[],
): { index: number; expected: string | undefined; actual: string | undefined } | null {
  const length = Math.max(expected.length, actual.length)
  for (let index = 0; index < length; index++) {
    if (expected[index] !== actual[index]) return { index, expected: expected[index], actual: actual[index] }
  }
  return null
}
