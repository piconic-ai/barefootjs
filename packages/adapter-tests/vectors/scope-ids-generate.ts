/**
 * Scope-id vector generator (spec/scope-ids.md).
 *
 * Runs every case below through the `@barefootjs/shared` reference
 * (`fnv1a32`, `rowPath`, `unitTag`, `scopeId`, `mintScopeId`) and writes scope-ids.json: the
 * language-independent data each adapter runtime's id minting is held to.
 *
 *   cd packages/adapter-tests && bun run generate:scope-id-vectors
 *
 * The freshness test in src/__tests__/scope-id-vectors.test.ts fails CI when
 * scope-ids.json is out of date with these cases.
 */
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { asyncTag, fnv1a32, mintScopeId, rowPath, scopeId, scopeIdInput, unitTag } from '@barefootjs/shared'
import type { ScopePosition, ScopeUnit } from '@barefootjs/shared'

export const SCOPE_ID_VECTORS_PATH = join(dirname(fileURLToPath(import.meta.url)), 'scope-ids.json')

/** Text whose UTF-8 bytes exercise 1-, 2-, 3- and 4-byte sequences. */
const MIXED = 'aé日😀'

export const hashCases: Array<{ note: string; text: string }> = [
  { note: 'empty', text: '' },
  { note: 'a', text: 'a' },
  { note: 'foobar', text: 'foobar' },
  { note: 'nul inside', text: 'a\0b' },
  { note: 'utf8 1-4 bytes', text: MIXED },
]

type RowKey = string | number
type Case =
  | { kind: 'child'; unit: ScopeUnit; parent: string; rowKeys: RowKey[]; async?: number[] }
  | { kind: 'root'; unit: ScopeUnit; pathOrdinals: number[]; async?: number[] }

const DOC: ScopeUnit = { kind: 'document' }
const MAIN: ScopeUnit = { kind: 'region', id: 'main' }
const child = (parent: string, rowKeys: RowKey[], unit: ScopeUnit = DOC): Case => ({ kind: 'child', unit, parent, rowKeys })
const root = (unit: ScopeUnit = DOC, pathOrdinals: number[] = []): Case => ({ kind: 'root', unit, pathOrdinals })
/** The same case inside the async boundaries `ordinals` (outermost first). */
const inAsync = (c: Case, ordinals: number[]): Case => ({ ...c, async: ordinals })

/** The position a case describes, its row keys and call path encoded with `rowPath`. */
function position(c: Case): ScopePosition {
  return c.kind === 'child'
    ? { kind: 'child', unit: c.unit, parent: c.parent, row: rowPath('', ...c.rowKeys), async: c.async }
    : { kind: 'root', unit: c.unit, path: rowPath('', ...c.pathOrdinals), async: c.async }
}

/**
 * A case as written to the file: the raw keys, their encoding and the unit
 * tag, so a harness checks `rowPath` and `unitTag` too.
 */
function encode(c: Case): Case & { row?: string; path?: string; tag: string } {
  const tag = unitTag(c.unit) + asyncTag(c.async)
  return c.kind === 'child'
    ? { ...c, row: rowPath('', ...c.rowKeys), tag }
    : { ...c, path: rowPath('', ...c.pathOrdinals), tag }
}

export const idCases: Array<{ note: string; name: string; position: Case; k: number }> = [
  { note: 'root, top of document', name: 'Counter', position: root(), k: 0 },
  { note: 'root, second occurrence', name: 'Counter', position: root(), k: 1 },
  { note: 'root, call path', name: 'Counter', position: root(DOC, [0, 2]), k: 0 },
  { note: 'root in a region', name: 'Counter', position: root(MAIN), k: 0 },
  { note: 'root in a derived region id', name: 'Counter', position: root({ kind: 'region', id: 'e6a68a47:0' }), k: 0 },
  { note: 'root, non-ascii region id', name: 'Counter', position: root({ kind: 'region', id: MIXED }), k: 0 },
  { note: 'root in a permanent', name: 'Player', position: root({ kind: 'permanent', key: 'player' }), k: 0 },
  { note: 'root in a fragment', name: 'Card', position: root({ kind: 'fragment', namespace: 'feed:2' }), k: 0 },
  { note: 'child outside loops', name: 'Toggle', position: child('Page_k3x9qa_s2', []), k: 0 },
  // A child placed into a region by a shell parent: same parent scope, own unit.
  { note: 'child in a region below a shell parent', name: 'Post', position: child('Page_k3x9qa_s2', [], MAIN), k: 0 },
  { note: 'child of a region parent', name: 'Toggle', position: child('List_ab12cd.main_s0', [], MAIN), k: 0 },
  { note: 'child, unkeyed row index 0', name: 'Toggle', position: child('Page_k3x9qa_s2', [0]), k: 0 },
  { note: 'child, unkeyed row index 10', name: 'Toggle', position: child('Page_k3x9qa_s2', [10]), k: 0 },
  { note: 'child, string key', name: 'Toggle', position: child('Page_k3x9qa_s2', ['post-1']), k: 0 },
  // A key is its text: the string '10' is the same position as the integer 10.
  { note: 'child, numeric string key', name: 'Toggle', position: child('Page_k3x9qa_s2', ['7']), k: 0 },
  { note: 'child, nested loops', name: 'Toggle', position: child('Page_k3x9qa_s2', ['a', 3]), k: 0 },
  // A non-interactive child in row 'a' takes its host's scope and passes the
  // path on: its own loop's row 3 then extends it, giving the same position.
  { note: 'child, path carried through a non-interactive child', name: 'Item', position: child('Page_k3x9qa_s2_s0', ['a', 3]), k: 0 },
  { note: 'child, key text with a colon', name: 'Toggle', position: child('Page_k3x9qa_s2', ['1:a']), k: 0 },
  { note: 'child, key text with nul', name: 'Toggle', position: child('Page_k3x9qa_s2', ['a\0b']), k: 0 },
  { note: 'child, non-ascii key', name: 'Toggle', position: child('Page_k3x9qa_s2', [MIXED]), k: 0 },
  { note: 'child, negative integer key', name: 'Toggle', position: child('Page_k3x9qa_s2', [-7]), k: 0 },
  { note: 'child, empty string key', name: 'Toggle', position: child('Page_k3x9qa_s2', ['']), k: 0 },
  { note: 'child, duplicate key, second occurrence', name: 'Toggle', position: child('Page_k3x9qa_s2', ['dup']), k: 1 },
  { note: 'child of a nested slot', name: 'Item', position: child('Page_k3x9qa_s2_s0', []), k: 0 },
  { note: 'root under an async boundary', name: 'Counter', position: inAsync(root(), [1]), k: 0 },
  { note: 'root under nested async boundaries', name: 'Counter', position: inAsync(root(), [1, 0]), k: 0 },
  { note: 'region root under an async boundary', name: 'List', position: inAsync(root(MAIN), [1]), k: 0 },
  { note: 'child under an async boundary, ordinal past 9', name: 'Toggle', position: inAsync(child('Page_k3x9qa_s2', ['a']), [11]), k: 0 },
]

/**
 * Sequences minted into one used-set, in order. They pin when `k` advances:
 * only on an id already taken, never by counting.
 */
export const mintCases: Array<{ note: string; mints: Array<{ name: string; position: Case }> }> = [
  {
    note: 'same root twice advances k',
    mints: [
      { name: 'Counter', position: root() },
      { name: 'Counter', position: root() },
      { name: 'Counter', position: root() },
    ],
  },
  {
    note: 'different names at one position do not advance k',
    mints: [
      { name: 'Counter', position: root() },
      { name: 'Toggle', position: root() },
    ],
  },
  {
    note: 'one root in two regions does not advance k',
    mints: [
      { name: 'Counter', position: root({ kind: 'region', id: 'a' }) },
      { name: 'Counter', position: root({ kind: 'region', id: 'b' }) },
    ],
  },
  {
    note: 'sibling roots on distinct call paths do not advance k',
    mints: [
      { name: 'Counter', position: root(DOC, [1]) },
      { name: 'Counter', position: root(DOC, [0]) },
    ],
  },
  {
    note: 'one name in the shell and in a region does not advance k',
    mints: [
      { name: 'Counter', position: root() },
      { name: 'Counter', position: root(MAIN) },
    ],
  },
  {
    note: 'duplicate loop keys advance k',
    mints: [
      { name: 'Toggle', position: child('Page_k3x9qa_s2', ['dup']) },
      { name: 'Toggle', position: child('Page_k3x9qa_s2', ['other']) },
      { name: 'Toggle', position: child('Page_k3x9qa_s2', ['dup']) },
    ],
  },
]

/**
 * Mints spread over async domains, each domain with its own used-set (keyed
 * by its async tag). The `order` lists the mints in the order they run; the
 * expected ids are the same whichever order a domain's promise settles in.
 */
const COLLIDE_A = root(DOC, [85888])
const COLLIDE_B = root(DOC, [352093])
export const domainCases: Array<{ note: string; mints: Array<{ name: string; position: Case }> }> = [
  {
    note: 'a colliding pair in one domain advances k',
    mints: [
      { name: 'Counter', position: COLLIDE_A },
      { name: 'Counter', position: COLLIDE_B },
    ],
  },
  {
    note: 'the colliding pair in two domains keeps k = 0 in both',
    mints: [
      { name: 'Counter', position: inAsync(COLLIDE_B, [1]) },
      { name: 'Counter', position: inAsync(COLLIDE_A, [0]) },
    ],
  },
]

export interface ScopeIdVectorFile {
  version: number
  generator: string
  spec: string
  hash: Array<{ note: string; text: string; expect: number }>
  ids: Array<{ note: string; name: string; position: Case & { row?: string; path?: string; tag: string }; k: number; input: string; expect: string }>
  mint: Array<{ note: string; mints: Array<{ name: string; position: Case & { row?: string; path?: string; tag: string } }>; expect: string[] }>
  domains: Array<{ note: string; mints: Array<{ name: string; position: Case & { row?: string; path?: string; tag: string } }>; expect: string[] }>
}

export function buildScopeIdVectors(): ScopeIdVectorFile {
  return {
    version: 3,
    generator: 'packages/adapter-tests/vectors/scope-ids-generate.ts',
    spec: 'spec/scope-ids.md',
    hash: hashCases.map(c => ({ ...c, expect: fnv1a32(c.text) })),
    ids: idCases.map(c => ({
      ...c,
      position: encode(c.position),
      input: scopeIdInput(c.name, position(c.position), c.k),
      expect: scopeId(c.name, position(c.position), c.k),
    })),
    mint: mintCases.map(c => {
      const used = new Set<string>()
      return {
        note: c.note,
        mints: c.mints.map(m => ({ name: m.name, position: encode(m.position) })),
        expect: c.mints.map(m => mintScopeId(used, m.name, position(m.position))),
      }
    }),
    domains: domainCases.map(c => {
      const sets = new Map<string, Set<string>>()
      const usedIn = (domain: string) => {
        if (!sets.has(domain)) sets.set(domain, new Set())
        return sets.get(domain)!
      }
      return {
        note: c.note,
        mints: c.mints.map(m => ({ name: m.name, position: encode(m.position) })),
        expect: c.mints.map(m => mintScopeId(usedIn(asyncTag(m.position.async)), m.name, position(m.position))),
      }
    }),
  }
}

export function serializeScopeIdVectors(): string {
  return `${JSON.stringify(buildScopeIdVectors(), null, 2)}\n`
}

if (import.meta.main) {
  const { writeFileSync } = await import('node:fs')
  writeFileSync(SCOPE_ID_VECTORS_PATH, serializeScopeIdVectors())
  console.log(`wrote ${SCOPE_ID_VECTORS_PATH}`)
}
