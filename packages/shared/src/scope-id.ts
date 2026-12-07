/**
 * Deterministic, position-only scope ids (spec/scope-ids.md).
 *
 * A server render names every component instance with a `bf-s` id:
 * `Name_` + 6 base36 characters + a unit tag.
 *
 * - The UNIT is what the router swaps or keeps as a whole: the document (its
 *   shell), the children of one `<Region>`, one permanent node, one fragment
 *   response. Its tag is spelled from the region id, permanent key or
 *   fragment namespace the author wrote, by an injective escape, so ids of
 *   two units never share a text, whichever responses they came from.
 * - The 6 characters hash the instance's POSITION in its unit, never its
 *   props: a component a compiled parent renders is placed by the parent's
 *   slot scope (`__bfScope`) plus its row path; a component nothing compiled
 *   placed (a root) is placed by its call path.
 *
 * - An instance under an ASYNC BOUNDARY (a component whose output is
 *   stringified when its promise settles) also carries the ordinal of each
 *   such boundary around it, so ids do not depend on which promise settles
 *   first (`asyncTag`).
 *
 * Within one async domain a per-render set of the ids already used settles
 * the rest (duplicate loop keys, a hash collision): the occurrence number `k`
 * advances until the id is free. The set lives with the adapter's
 * per-request state; this module only defines the pure functions every
 * adapter implements identically, pinned by
 * `packages/adapter-tests/vectors/scope-ids.json`.
 */

/** Length of the base36 part after `Name_`. Existing selectors expect 6. */
export const SCOPE_ID_SUFFIX_LENGTH = 6

/**
 * 36^6: the suffix space. Below 2^32, so a 32-bit hash covers it. A literal,
 * and the encoder below is marked pure, so a bundle that takes only
 * `browserScopeId` from this module (the client runtime) drops both.
 */
const SUFFIX_SPACE = 2_176_782_336

const encoder = /* @__PURE__ */ new TextEncoder()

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

/**
 * What the router swaps or keeps as a whole. Every id minted inside a unit
 * carries the unit's tag; an instance belongs to the innermost unit around it.
 */
export type ScopeUnit =
  | { kind: 'document' }
  | { kind: 'region'; id: string }
  | { kind: 'permanent'; key: string }
  | { kind: 'fragment'; namespace: string }

/** The document unit: its tag is empty, so shell ids keep the `Name_xxxxxx` shape. */
export const DOCUMENT_UNIT: ScopeUnit = { kind: 'document' }

/**
 * The tag sigil per unit kind. `!` is reserved for ids the browser mints
 * (`browserScopeId`). None of these is in the escape alphabet below, so the
 * tag starts at the first sigil after the 6 characters.
 */
const UNIT_SIGIL = { region: '.', permanent: '~', fragment: '^' } as const
const BROWSER_SIGIL = '!'

/**
 * Spell an author-written name in the tag alphabet: `[A-Za-z0-9]` as it is,
 * every other UTF-8 byte as `-` and two lowercase hex digits. Injective, and
 * the result holds no `_` (so it cannot end like a `_s<N>` slot segment), no
 * `|` (comment scopes split on it), no `--` and no quote.
 */
export function escapeUnitName(text: string): string {
  let out = ''
  for (const byte of encoder.encode(text)) {
    const isAlnum = (byte >= 48 && byte <= 57) || (byte >= 65 && byte <= 90) || (byte >= 97 && byte <= 122)
    out += isAlnum ? String.fromCharCode(byte) : `-${byte.toString(16).padStart(2, '0')}`
  }
  return out
}

/** The tag a unit appends to every id minted in it. */
export function unitTag(unit: ScopeUnit): string {
  switch (unit.kind) {
    case 'document':
      return ''
    case 'region':
      return UNIT_SIGIL.region + escapeUnitName(unit.id)
    case 'permanent':
      return UNIT_SIGIL.permanent + escapeUnitName(unit.key)
    case 'fragment':
      return UNIT_SIGIL.fragment + escapeUnitName(unit.namespace)
  }
}

/**
 * The tag of an async domain: `:` and the boundary's ordinal in base36 for
 * each async boundary around the instance, outermost first. The ordinal
 * counts the async boundaries invoked in the parent domain, in invocation
 * order, which follows the source, not which promise settles first. `''`
 * outside async boundaries. `:` is outside the unit-tag alphabet, so the
 * async tag reads off after the unit tag.
 */
export function asyncTag(ordinals: readonly number[] = []): string {
  let out = ''
  for (const n of ordinals) {
    if (!Number.isSafeInteger(n) || n < 0) throw new Error(`[barefootjs] an async boundary ordinal must be a non-negative integer, got ${n}`)
    out += `:${n.toString(36)}`
  }
  return out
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
 * - `root`: placed by no compiled parent. `path` is its encoded call path
 *   (`rowPath` of the sibling ordinal at each level of the hand-written tree
 *   since the unit began), or `''` where the runtime cannot track one; then
 *   the occurrence number alone tells two roots of one name apart.
 *
 * `unit` is the innermost unit around the instance. `async` is the ordinal of
 * each async boundary around it (`asyncTag`); it is not hashed, it only
 * names the domain whose used-set the id is minted in.
 */
export type ScopePosition =
  | { kind: 'child'; unit: ScopeUnit; parent: string; row: string; async?: readonly number[] }
  | { kind: 'root'; unit: ScopeUnit; path: string; async?: readonly number[] }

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
  const tag = unitTag(position.unit)
  if (position.kind === 'child') {
    return ['c', tag, position.parent, position.row, name, String(k)].join('\0')
  }
  return ['r', tag, position.path, name, String(k)].join('\0')
}

/** `Name_` plus the 6 base36 characters, without the unit tag. */
function scopeIdBase(name: string, position: ScopePosition, k: number): string {
  const suffix = (fnv1a32(scopeIdInput(name, position, k)) % SUFFIX_SPACE)
    .toString(36)
    .padStart(SCOPE_ID_SUFFIX_LENGTH, '0')
  return `${name}_${suffix}`
}

/** Everything after the 6 characters: the unit tag, then the async tag. */
function scopeIdTag(position: ScopePosition): string {
  return unitTag(position.unit) + asyncTag(position.async)
}

/**
 * The id for one position and occurrence: `Name_`, 6 base36 characters, the
 * unit tag and the async tag.
 */
export function scopeId(name: string, position: ScopePosition, k = 0): string {
  return scopeIdBase(name, position, k) + scopeIdTag(position)
}

/**
 * The id for `position` whose `Name_xxxxxx` base `used` does not hold yet;
 * the base is recorded in `used`. `k` starts at 0 and advances only when the
 * base is taken, so the first instance at a position always gets
 * `scopeId(name, position, 0)`. The set is keyed on the base, not the whole
 * id, so within one async domain a base names one instance in any unit.
 *
 * Pass one set per async domain (the document outside async boundaries is
 * one domain; each boundary starts its own). Instances minted in different
 * domains then never see each other's bases, so the order in which promises
 * settle cannot move `k`; the async tag keeps their ids apart.
 */
export function mintScopeId(used: Set<string>, name: string, position: ScopePosition): string {
  // Validate the tag before recording anything, so a refused position leaves `used` as it was.
  const tag = scopeIdTag(position)
  let k = 0
  let base = scopeIdBase(name, position, k)
  while (used.has(base)) base = scopeIdBase(name, position, ++k)
  used.add(base)
  return base + tag
}

/**
 * An id the browser mints (a component created on the client, not received
 * from the server): `Name_`, the page-lifetime counter `n` in base36 padded to
 * 6 characters, and the reserved tag `!`. No server id carries `!`, and the
 * counter makes browser ids unique among themselves.
 */
export function browserScopeId(name: string, n: number): string {
  if (!Number.isSafeInteger(n) || n < 0) throw new Error(`[barefootjs] a browser scope id counter must be a non-negative integer, got ${n}`)
  return `${name}_${n.toString(36).padStart(SCOPE_ID_SUFFIX_LENGTH, '0')}${BROWSER_SIGIL}`
}
