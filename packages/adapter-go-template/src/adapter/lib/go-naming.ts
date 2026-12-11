/**
 * Go identifier / field-name conventions: the single source of truth for
 * capitalisation, initialism handling, and slot/loop-key → Go field-path
 * lowering. Pure helpers — none read adapter instance state.
 */

/** Matches a bare Go identifier (no dots, no brackets). */
export const GO_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/

/** Go common initialisms that should be fully uppercased (https://go.dev/wiki/CodeReviewComments#initialisms) */
export const GO_INITIALISMS = new Set([
  'id', 'url', 'http', 'https', 'api', 'json', 'xml', 'html', 'css', 'sql',
  'ip', 'tcp', 'udp', 'dns', 'ssh', 'tls', 'ssl', 'uri', 'uid', 'uuid',
  'ascii', 'utf8', 'eof', 'grpc', 'rpc', 'cpu', 'gpu', 'ram', 'os',
])

/**
 * Go reserved keywords. When hoisting a local var named after a JSX prop, a
 * collision with one of these is resolved by appending `_` until free.
 */
export const GO_KEYWORDS = new Set([
  'break', 'case', 'chan', 'const', 'continue', 'default', 'defer',
  'else', 'fallthrough', 'for', 'func', 'go', 'goto', 'if', 'import',
  'interface', 'map', 'package', 'range', 'return', 'select', 'struct',
  'switch', 'type', 'var',
])

/**
 * Capitalise a name for use as a Go template field projection. A whole-word
 * Go initialism uppercases entirely (`id` → `ID`, `url` → `URL`) so the
 * `bf_sort` / `bf_reduce` reflect lookup resolves the generated exported
 * field instead of silently folding a zero value.
 */
export function capitalize(s: string): string {
  if (s.length === 0) return s
  if (GO_INITIALISMS.has(s.toLowerCase())) {
    return s.toUpperCase()
  }
  return exportedHead(s)
}

/**
 * Upper-case a name's first character so the Go identifier is exported. A
 * leading `_` has no upper case, and `_x` / `__bf_x` would stay unexported
 * (html/template cannot read an unexported field), so such a name gets an
 * `X` prefix instead (`__bf_root_value` → `X__bf_root_value`), the
 * protobuf-go convention for the same problem (#3336). The rest of the name
 * is kept verbatim, so it cannot collide with an ordinary prop's field
 * (`value` → `Value`) and stays distinct per spelling (`_a` vs `__a`).
 */
function exportedHead(name: string): string {
  if (name.startsWith('_')) return `X${name}`
  return name.charAt(0).toUpperCase() + name.slice(1)
}

/** Capitalise a JSX prop / field name to its exported Go struct field name. */
export function capitalizeFieldName(name: string): string {
  if (!name) return name
  // Whole-name initialism (e.g. 'id' → 'ID').
  if (GO_INITIALISMS.has(name.toLowerCase())) {
    return name.toUpperCase()
  }
  return exportedHead(name)
}

/**
 * Resolve ANY source property key — identifier or not (`data-priority`,
 * `aria-label`, a numeric key) — to a valid Go struct field name. Splits on
 * runs of characters that are invalid in a Go identifier (underscores are
 * VALID and preserved, so a snake_case key round-trips to the exact same
 * name `capitalizeFieldName` alone has always produced — `foo_bar` →
 * `Foo_bar`, never `FooBar`; renaming it would break both existing member
 * emission and consumers' hand-written constructors against generated
 * types) and PascalCases each segment through `capitalizeFieldName`, so a
 * hyphenated key gets a real field instead of being silently dropped
 * (`data-priority` → `DataPriority`). A result that would start with a
 * digit (numeric key `0`) is prefixed with `Field` (`Field0`), and a key
 * with no usable characters at all falls back to `Field` — both keep the
 * emitted struct compiling (not expected from real TS property names, but
 * keeps the function total).
 *
 * Single source of truth for the source-key → Go-name mapping: used for
 * struct-field generation (#2087 Phase B — `structFieldsFor`), inline-map
 * baking (`bakeInlineObjectAsGoMap`), and the `member()` dot-access
 * emitter, so the baked side and the accessor side can never disagree
 * (PR #2089 review).
 */
export function goFieldNameForKey(key: string): string {
  const parts = key.split(/[^A-Za-z0-9_]+/).filter(Boolean)
  if (parts.length === 0) return 'Field'
  const name = parts.map(capitalizeFieldName).join('')
  return /^[0-9]/.test(name) ? `Field${name}` : name
}

/**
 * The punctuation a non-identifier key of a synthesized struct may hold:
 * what Go's `encoding/json` accepts in a struct tag name, without `$`.
 */
const SYNTH_KEY_PUNCTUATION = '!#%&()*+-./:;<=>?@[]^_{|}~ '

/**
 * Whether a SYNTHESIZED struct can carry the source key `key` as a field
 * that every read finds again. A Go identifier is read by its field name
 * (`row.id` → `.ID`). Any other key (`'a.b'`, `'*'`, `0`) is read by
 * `bf_get row "a.b"`, which matches the field's JSON tag, so the key has to
 * survive as that tag unchanged: ASCII letters, digits and the punctuation
 * `encoding/json` accepts in a tag name, not `-` (the tag that hides a
 * field), and no leading capital, which the tag spelling lowers. `$` and
 * non-ASCII letters stay out: such a key can be a JS identifier
 * (`row.$id`), which is read as a field path Go cannot spell.
 */
export function isSynthStructFieldKey(key: string): boolean {
  if (GO_IDENTIFIER.test(key)) return true
  if (key === '' || key === '-') return false
  if (/^[A-Z]/.test(key)) return false
  return [...key].every(ch => SYNTH_KEY_PUNCTUATION.includes(ch) || /^[A-Za-z0-9]$/.test(ch))
}

/**
 * Source-key → Go-field-name pairs for a struct's properties, deduped
 * first-wins on the Go name (two source keys that sanitize to the same Go
 * identifier can't both get a field). The name-only half of
 * `structFieldsFor` (`type/struct-decls.ts`) — factored out so a caller
 * that only needs the name mapping (not `structFieldsFor`'s Go
 * type-per-field, which needs a `GoEmitContext`) can share the exact same
 * dedup rule instead of re-deriving it (`registerChildComponentShape`, #2925).
 */
export function structFieldNamePairs(
  properties: readonly { name: string }[],
): Array<{ tsName: string; goName: string }> {
  const pairs: Array<{ tsName: string; goName: string }> = []
  const seenGoNames = new Set<string>()
  for (const prop of properties) {
    const goName = goFieldNameForKey(prop.name)
    if (seenGoNames.has(goName)) continue
    seenGoNames.add(goName)
    pairs.push({ tsName: prop.name, goName })
  }
  return pairs
}

/**
 * Convert a slot ID (e.g., 's6') to a Go struct field suffix (e.g., 'Slot6').
 * Keeps field names human-readable regardless of the internal slot ID format.
 */
export function slotIdToFieldSuffix(slotId: string): string {
  // Strip the parent-owned prefix (^).
  const cleanId = slotId.startsWith('^') ? slotId.slice(1) : slotId
  const match = cleanId.match(/^s(\d+)$/)
  if (match) {
    return `Slot${match[1]}`
  }
  // Fallback for non-standard IDs.
  return cleanId.replace('slot_', 'Slot')
}

/** Convert a field name to its JSON tag (camelCase). */
export function toJsonTag(name: string): string {
  return name.charAt(0).toLowerCase() + name.slice(1)
}
