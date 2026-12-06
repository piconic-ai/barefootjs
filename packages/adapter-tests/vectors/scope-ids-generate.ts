/**
 * Scope-id vector generator (spec/scope-ids.md).
 *
 * Runs every case below through the `@barefootjs/shared` reference
 * (`fnv1a32`, `scopeId`, `mintScopeId`) and writes scope-ids.json: the
 * language-independent data each adapter runtime's id minting is held to.
 *
 *   cd packages/adapter-tests && bun run generate:scope-id-vectors
 *
 * The freshness test in src/__tests__/scope-id-vectors.test.ts fails CI when
 * scope-ids.json is out of date with these cases.
 */
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fnv1a32, mintScopeId, rowPath, scopeId, scopeIdInput } from '@barefootjs/shared'
import type { ScopePosition } from '@barefootjs/shared'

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
type Case = { kind: 'child'; parent: string; rowKeys: RowKey[] } | { kind: 'root'; namespace: string }
const child = (parent: string, rowKeys: RowKey[]): Case => ({ kind: 'child', parent, rowKeys })
const root = (namespace: string): Case => ({ kind: 'root', namespace })

/** The position a case describes, its row keys encoded with `rowPath`. */
function position(c: Case): ScopePosition {
  return c.kind === 'child' ? { kind: 'child', parent: c.parent, row: rowPath('', ...c.rowKeys) } : c
}

/** A case as written to the file: the row keys and their encoding both, so a harness checks `rowPath` too. */
function encode(c: Case): Case & { row?: string } {
  return c.kind === 'child' ? { ...c, row: rowPath('', ...c.rowKeys) } : c
}

export const idCases: Array<{ note: string; name: string; position: Case; k: number }> = [
  { note: 'root, top of document', name: 'Counter', position: root(''), k: 0 },
  { note: 'root, second occurrence', name: 'Counter', position: root(''), k: 1 },
  { note: 'root in a region', name: 'Counter', position: root('nav:0'), k: 0 },
  { note: 'root in a derived region id', name: 'Counter', position: root('e6a68a47:0'), k: 0 },
  { note: 'root, non-ascii namespace', name: 'Counter', position: root(MIXED), k: 0 },
  { note: 'child outside loops', name: 'Toggle', position: child('Page_k3x9qa_s2', []), k: 0 },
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
]

/**
 * Sequences minted into one used-set, in order. They pin when `k` advances:
 * only on an id already taken, never by counting.
 */
export const mintCases: Array<{ note: string; mints: Array<{ name: string; position: Case }> }> = [
  {
    note: 'same root twice advances k',
    mints: [
      { name: 'Counter', position: root('') },
      { name: 'Counter', position: root('') },
      { name: 'Counter', position: root('') },
    ],
  },
  {
    note: 'different names at one position do not advance k',
    mints: [
      { name: 'Counter', position: root('') },
      { name: 'Toggle', position: root('') },
    ],
  },
  {
    note: 'one root in two regions does not advance k',
    mints: [
      { name: 'Counter', position: root('a:0') },
      { name: 'Counter', position: root('b:0') },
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

export interface ScopeIdVectorFile {
  version: number
  generator: string
  spec: string
  hash: Array<{ note: string; text: string; expect: number }>
  ids: Array<{ note: string; name: string; position: Case & { row?: string }; k: number; input: string; expect: string }>
  mint: Array<{ note: string; mints: Array<{ name: string; position: Case & { row?: string } }>; expect: string[] }>
}

export function buildScopeIdVectors(): ScopeIdVectorFile {
  return {
    version: 1,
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
