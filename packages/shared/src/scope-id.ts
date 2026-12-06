/**
 * Deterministic, position-only scope ids (spec/scope-ids.md).
 *
 * A server render names every component instance with a `bf-s` id. The id is
 * a function of the instance's POSITION in the render, never of its props:
 *
 * - a component a compiled parent renders is placed by the parent's slot
 *   scope (`__bfScope`) plus its row path: the key of every loop around it
 *   since the nearest instance that minted its own id;
 * - a component nothing compiled placed (a root in a hand-written template)
 *   is placed by its id namespace (a `<Region>`, a fragment endpoint) and its
 *   name.
 *
 * Two instances can still land on one position (duplicate loop keys in the
 * data, a root rendered twice, a hash collision). A per-render set of the ids
 * already used settles that: the occurrence number `k` advances until the id
 * is free. The set lives with the adapter's per-request state; this module
 * only defines the pure functions every adapter implements identically,
 * pinned by `packages/adapter-tests/vectors/scope-ids.json`.
 */

/** Length of the base36 part after `Name_`. Existing selectors expect 6. */
export const SCOPE_ID_SUFFIX_LENGTH = 6

/** 36^6: the suffix space. Below 2^32, so a 32-bit hash covers it. */
const SUFFIX_SPACE = 36 ** SCOPE_ID_SUFFIX_LENGTH

const encoder = new TextEncoder()

/** FNV-1a, 32 bits, over the UTF-8 bytes of `text`. */
export function fnv1a32(text: string): number {
  const bytes = encoder.encode(text)
  let hash = 0x811c9dc5
  for (let i = 0; i < bytes.length; i++) {
    hash ^= bytes[i]
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

/** A loop key or, for an unkeyed loop, the row index. */
export type ScopeRowKey = string | number

/**
 * Where an instance sits in the render.
 *
 * - `child`: rendered by a compiled parent. `parent` is the slot scope the
 *   parent passes (`__bfScope`, e.g. `Page_k3x9qa_s2`); `row` is its encoded
 *   row path (`rowPath`): the key (or index) of every loop around the call
 *   since the nearest instance that minted its own id, outermost first. A
 *   component that takes its host's scope instead of minting one (a
 *   non-interactive component) passes the path it received on to its own
 *   children, extended by its own loops. `''` outside loops.
 * - `root`: placed by no compiled parent. `namespace` is the id namespace
 *   the render is in: a region id, a fragment endpoint's declared namespace,
 *   or `''` at the top of a document.
 */
export type ScopePosition =
  | { kind: 'child'; parent: string; row: string }
  | { kind: 'root'; namespace: string }

/**
 * The text a row key contributes. Strings are used as they are; integers in
 * decimal. Other numbers use JS `String()`, which other runtimes do not all
 * reproduce, so a cross-adapter id is only guaranteed for string and safe
 * integer keys.
 */
export function rowKeyText(key: ScopeRowKey): string {
  if (typeof key === 'string') return key
  if (!Number.isFinite(key)) throw new Error(`[barefootjs] a scope row key must be finite, got ${key}`)
  return String(key)
}

function utf8Length(text: string): number {
  return encoder.encode(text).length
}

/**
 * Append row keys to an encoded row path. Each key is written as
 * `<utf8 bytes>:<text>`, so no key text, NUL included, can make two different
 * paths read the same, and appending to a received path equals encoding the
 * whole key list at once: `rowPath(rowPath('', a), b) === rowPath('', a, b)`.
 */
export function rowPath(prefix: string, ...keys: ScopeRowKey[]): string {
  let out = prefix
  for (const key of keys) {
    const text = rowKeyText(key)
    out += `${utf8Length(text)}:${text}`
  }
  return out
}

/** The hash input for one position and occurrence. Fields are joined by NUL. */
export function scopeIdInput(name: string, position: ScopePosition, k: number): string {
  if (position.kind === 'child') {
    return ['c', position.parent, position.row, name, String(k)].join('\0')
  }
  return ['r', position.namespace, name, String(k)].join('\0')
}

/** `Name_` plus the 6-char base36 suffix for one position and occurrence. */
export function scopeId(name: string, position: ScopePosition, k = 0): string {
  const suffix = (fnv1a32(scopeIdInput(name, position, k)) % SUFFIX_SPACE)
    .toString(36)
    .padStart(SCOPE_ID_SUFFIX_LENGTH, '0')
  return `${name}_${suffix}`
}

/**
 * The id for `position` that `used` does not hold yet, recorded in `used`.
 * `k` starts at 0 and advances only when the id is taken, so the first
 * instance at a position always gets `scopeId(name, position, 0)`.
 */
export function mintScopeId(used: Set<string>, name: string, position: ScopePosition): string {
  let k = 0
  let id = scopeId(name, position, k)
  while (used.has(id)) id = scopeId(name, position, ++k)
  used.add(id)
  return id
}
