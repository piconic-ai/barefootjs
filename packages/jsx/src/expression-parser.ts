/**
 * Expression Parser for BarefootJS
 *
 * Parses JavaScript expressions into a structured AST-like representation
 * using TypeScript Compiler API. This enables proper support detection
 * and conversion to backend template syntax.
 */

import ts from 'typescript'
import { isIdentifierName } from './props-binding.ts'
import { readsFunctionName, readsFunctionReceiver } from './value-references.ts'
import { loweringNodeChildren, type LoweringMatcher } from './lowering-registry.ts'
import {
  arrowBodyNeedsParens,
  assignmentOperandNeedsParens,
  binaryOperandNeedsParens,
  conditionalTestNeedsParens,
  groupLeadingBrace,
  parenthesize,
  receiverNeedsParens,
  unaryArgumentNeedsParens,
} from './parsed-expr-precedence.ts'

// =============================================================================
// Parsed Expression Types
// =============================================================================

export type ParsedExpr =
  | { kind: 'identifier'; name: string }
  // `raw` is the numeric literal's `ts.NumericLiteral.text` — the token TS
  // itself normalises (separators stripped, radix / exponent folded to
  // decimal: `1_000`/`0x10`/`1e3` → `1000`/`16`/`1000`). It is NOT the
  // verbatim source spelling. Its value is that it equals the exact string an
  // adapter's literal lowering already emits, so a structured lowering matches
  // byte-for-byte — which the lossy `parseFloat` `value` can't guarantee (e.g.
  // `parseFloat('1_000')` is 1, and large integers lose precision). Only
  // populated for numeric literals; string / boolean / null carry their
  // canonical form in `value`.
  | { kind: 'literal'; value: string | number | boolean | null; literalType: 'string' | 'number' | 'boolean' | 'null'; raw?: string }
  | { kind: 'call'; callee: ParsedExpr; args: ParsedExpr[]; optional: boolean }
  // `optional` is true for a `?.`-written access (`user?.name`,
  // `arr?.[0]`) — the ONE hop that was actually optional-chained in JS
  // source; a plain `.`/`[]` access is `false`. Adapters whose member
  // lowering is already null-safe by construction (e.g. Jinja's `[]`
  // subscript swallows a `None` receiver, Blade's `data_get` helper)
  // ignore this field entirely; Go and ERB (whose native `.` access
  // panics/raises on a nil/undefined receiver) route an `optional: true`
  // access through a defensive form (`bf_get`, Ruby `&.`) instead. NOTE:
  // this does NOT reproduce JS's whole-chain short-circuit for a
  // MULTI-hop chain (`a?.b.c` also guards `.c` in JS once `a` is
  // nullish) — only the single hop written with `?.` is marked; a
  // following plain `.c` on a possibly-nullish `a?.b` is a known,
  // untracked limitation on Go/ERB (not exercised by the current
  // `optional-chaining-prop` fixture, which is single-hop only).
  | { kind: 'member'; object: ParsedExpr; property: string; computed: boolean; optional: boolean }
  // Element access with a NON-literal index (`selected()[index]`,
  // `rows[i + 1]`). A literal-index access (`arr[0]`, `obj['key']`)
  // stays a `member` (computed) since the key is statically known and
  // folds into the same property path. The variable case can't, so the
  // index travels as its own `ParsedExpr` for the adapter to lower
  // (array `->[$i]` vs hash `->{$k}` in Perl, `[index]` in JS). #1897
  // (data-table's per-row `selected()[index]`).
  | { kind: 'index-access'; object: ParsedExpr; index: ParsedExpr; optional: boolean }
  | { kind: 'binary'; op: string; left: ParsedExpr; right: ParsedExpr }
  | { kind: 'unary'; op: string; argument: ParsedExpr }
  | { kind: 'conditional'; test: ParsedExpr; consequent: ParsedExpr; alternate: ParsedExpr }
  | { kind: 'logical'; op: '&&' | '||' | '??'; left: ParsedExpr; right: ParsedExpr }
  | { kind: 'template-literal'; parts: TemplatePart[] }
  // Expression-bodied arrow (`(a, b) => …`), multi-parameter. A
  // single-`return` block body is normalised to its returned expression;
  // a single object-binding-pattern param (`({done}) => done`) is rewritten
  // to a synthetic identifier param with dotted-access body. Higher-order
  // callbacks (`.filter`/`.sort`/`.reduce`/`.flatMap`) arrive as a generic
  // `call` whose argument is this kind; the adapter serializes `body` to the
  // runtime evaluator (#2018). Block bodies with locals / multiple statements,
  // and array-binding-pattern params, stay `unsupported`. `callKind` marks an
  // async arrow / function or a generator function: calling one returns a
  // Promise or an iterator, not `body`'s value (#3562 review).
  | { kind: 'arrow'; params: string[]; defaults?: (ParsedExpr | undefined)[]; rest?: true; body: ParsedExpr; callKind?: 'async' | 'generator' }
  // A regex literal carried as its exact source text (`/\/+$/`), so the Go
  // ctor lowering matches the one trailing-slash-strip pattern it recognises
  // (`String.replace`). Outside that narrow surface a regex resolves to
  // `unsupported`.
  | { kind: 'regex'; raw: string }
  | { kind: 'array-literal'; elements: ParsedExpr[] }
  // Object literal `{ a: 1, b: x }` / shorthand `{ a }` / spread
  // `{ ...t, a: 1 }` (#2696 Step 2). Carried so an adapter that lowers an
  // object *value* (Go `map[string]interface{}`, Perl hashref) can emit
  // from structure instead of re-parsing the source with
  // `ts.createSourceFile`. `properties` is an ORDER-PRESERVING list of
  // `prop` / `spread` entries — order carries JS's override semantics
  // (`{...t, k: v}` vs `{k: v, ...t}` differ in which value wins a shared
  // key), so it is one list, never split into separate spread/prop
  // arrays. A computed key, method, or getter/setter still falls through
  // to `unsupported`. The JS printer reads the properties after a rewrite.
  // Keep the original grouped source for consumers that report it in a
  // diagnostic or use it as a fallback in a template. It may describe the
  // expression before a rename, substitution or fold, so it cannot supply
  // the values of the current properties.
  | { kind: 'object-literal'; properties: ObjectLiteralProperty[]; raw: string }
  // Non-higher-order array methods. Discriminated by `method` so each
  // adapter handles the full set via one exhaustive switch instead of
  // sprinkling per-method branches across the call / member emitters.
  // The set is intentionally narrow; extending it adds a TS compile
  // error in every adapter that hasn't been updated (the same drift
  // defence used for `ParsedExpr.kind`).
  | {
      kind: 'array-method'
      method:
        | 'join'
        | 'includes'
        | 'indexOf'
        | 'lastIndexOf'
        | 'at'
        | 'concat'
        | 'slice'
        | 'reverse'
        | 'toReversed'
        | 'toLowerCase'
        | 'toUpperCase'
        | 'trim'
        | 'trimStart'
        | 'trimEnd'
        | 'toFixed'
        | 'split'
        | 'startsWith'
        | 'endsWith'
        | 'replace'
        | 'replaceAll'
        | 'repeat'
        | 'padStart'
        | 'padEnd'
      object: ParsedExpr
      args: ParsedExpr[]
    }
  // `.flat(depth?)` (#1448 Tier C, dynamic depth #2094). The flatten depth
  // is validated at parse time — a literal integer / `Infinity` /
  // unary-minus-literal normalises into a structured `FlatDepth` and the
  // literal never reaches `args`, so adapters fold via a runtime helper
  // instead of re-inspecting the depth argument. A non-literal depth that
  // itself parses to a SUPPORTED `ParsedExpr` (a numeric prop, signal read,
  // arithmetic, …) becomes a DYNAMIC depth: `depthExpr` carries that
  // expression and `flatDepth` is a meaningless placeholder (`1`) — every
  // consumer must check `depthExpr` first. A depth expression that itself
  // doesn't resolve (an `unsupported` shape) still refuses with BF101 (the
  // depth must be *expressible*, even if not known until render time). See
  // the `.flat` arm in `convertNode`.
  //
  // Runtime coercion contract for a dynamic depth (JS `ToIntegerOrInfinity`,
  // pinned by the `flat_dynamic` golden-vector cases): truncate toward
  // zero; a NaN-producing value coerces to `0`; negative coerces to `0`
  // (JS: negative depth never recurses, same as `0` — a shallow copy);
  // `Infinity` / a huge finite value flattens fully. This is intentionally
  // NOT the same runtime helper as the literal-depth path: the literal path
  // pre-normalises `Infinity` to a `-1` *sentinel* meaning "flatten fully"
  // (see `FlatDepth`'s doc), and a genuinely dynamic value of `-1` means
  // the OPPOSITE (JS: no flatten) — reusing one helper for both would
  // silently invert that case. Each adapter therefore routes a dynamic
  // depth through a SEPARATE runtime helper (Go: `bf_flat_dynamic` /
  // `FlatDynamicDepth`, distinct from the literal path's `bf_flat` / `Flat`)
  // that performs the coercion above from scratch, never reusing the
  // literal path's `-1`-means-infinite convention.
  | {
      kind: 'array-method'
      method: 'flat'
      object: ParsedExpr
      args: []
      flatDepth: FlatDepth
      depthExpr?: ParsedExpr
    }
  // `operator` names the JS operator the node applies when the node is an
  // operator expression no template lowers and that has no `binary` /
  // `unary` form of its own (`typeof x`), so a check can tell it apart from
  // other unsupported syntax structurally (`unloweredOperator`).
  // `callable` marks an arrow function or function expression the template cannot lower: it is a function,
  // whatever the refusal reason says.
  | { kind: 'unsupported'; raw: string; reason: string; operator?: 'typeof'; callable?: true }

/**
 * Runtime registry of every `ParsedExpr` kind — the denominator for
 * coverage bookkeeping (`spec/subset-conformance.md`): a conformance
 * fixture's exercised-kind set is computed against this list, and the
 * ledger-floor meta-test requires each entry to be exercised or
 * explicitly excluded.
 */
export const PARSED_EXPR_KINDS = [
  'identifier',
  'literal',
  'call',
  'member',
  'index-access',
  'binary',
  'unary',
  'conditional',
  'logical',
  'template-literal',
  'arrow',
  'regex',
  'array-literal',
  'object-literal',
  'array-method',
  'unsupported',
] as const satisfies ReadonlyArray<ParsedExpr['kind']>

// Exhaustiveness pin: adding a `ParsedExpr` kind without listing it in
// `PARSED_EXPR_KINDS` fails to compile here (the same drift defence the
// exhaustive adapter switches provide for behaviour).
type MissingFromKindRegistry = Exclude<ParsedExpr['kind'], (typeof PARSED_EXPR_KINDS)[number]>
const _kindRegistryIsExhaustive: MissingFromKindRegistry extends never ? true : never = true
void _kindRegistryIsExhaustive

/**
 * Runtime registry of the catalogued `array-method` names — the positive
 * counterpart to `UNSUPPORTED_METHODS`'s negative gate, and the denominator
 * the coverage ledger's array-method floor test (`coverage-map.test.ts`)
 * requires a covering fixture for. This is the catalogue half of the
 * change-time coupling rule (`spec/subset-conformance.md` / `CLAUDE.md`):
 * the exhaustiveness pin below makes adding a method to the `array-method`
 * union without listing it here a compile error, and the floor test then
 * makes shipping a listed method with no fixture a test failure.
 */
export const ARRAY_METHOD_NAMES = [
  'join',
  'includes',
  'indexOf',
  'lastIndexOf',
  'at',
  'concat',
  'slice',
  'reverse',
  'toReversed',
  'toLowerCase',
  'toUpperCase',
  'trim',
  'trimStart',
  'trimEnd',
  'toFixed',
  'split',
  'startsWith',
  'endsWith',
  'replace',
  'replaceAll',
  'repeat',
  'padStart',
  'padEnd',
  'flat',
] as const satisfies ReadonlyArray<Extract<ParsedExpr, { kind: 'array-method' }>['method']>

// Exhaustiveness pin: adding a method to the `array-method` union (either
// variant) without listing it in `ARRAY_METHOD_NAMES` fails to compile here
// (same drift defence as `PARSED_EXPR_KINDS`).
type MissingFromArrayMethodRegistry = Exclude<
  Extract<ParsedExpr, { kind: 'array-method' }>['method'],
  (typeof ARRAY_METHOD_NAMES)[number]
>
const _arrayMethodRegistryIsExhaustive: MissingFromArrayMethodRegistry extends never ? true : never = true
void _arrayMethodRegistryIsExhaustive

/**
 * One entry of an `object-literal` `ParsedExpr`, in SOURCE ORDER — a `prop`
 * (`{ a: 1 }` / shorthand `{ a }`) or a `spread` (`{ ...t }`, #2696 Step 2).
 * Kept as one discriminated-union list rather than separate prop/spread
 * arrays because JS's override semantics are POSITIONAL — `{ ...t, a: 1 }`
 * and `{ a: 1, ...t }` merge in opposite directions — and only a single
 * ordered list can carry that. Every direct consumer of `properties`
 * (emitters, `freeVarsInBody`, `inlineBinding`, the rewrite walkers,
 * `objectLiteralTo*` adapter helpers, …) is exhaustive over `kind`, so a
 * TS compile error surfaces any site this Step 2 change didn't already
 * update.
 */
export type ObjectLiteralProperty =
  | {
      kind: 'prop'
      // The resolved (non-computed) property name — for `{ a: 1 }` and
      // shorthand `{ a }` it is `a`; for `{ 'a-b': 1 }` it is `a-b`.
      // Computed keys (`{ [k]: 1 }`) are not represented; such literals
      // fall through to `unsupported` at parse time.
      key: string
      // The syntactic kind of the key, since `key` normalises all three to a
      // string and so loses the distinction. A consumer that must treat a
      // numeric key (`{ 1: 'a' }`) differently from a same-text string key
      // (`{ '1': 'a' }`) reads this; most consumers ignore it. `identifier`
      // for shorthand.
      keyKind?: 'identifier' | 'string' | 'numeric'
      // Shorthand `{ a }` (the value is the identifier `a`) vs explicit
      // `{ a: <value> }`. The `value` already carries the resolved tree
      // either way; this flag records the spelling at parse time.
      shorthand: boolean
      value: ParsedExpr
    }
  | {
      kind: 'spread'
      // The spread SOURCE expression (`t` in `{ ...t }`) — carried, not
      // pre-flattened, so a consumer that can't merge structurally
      // (`checkSupport`, the walkers) can still recurse into it uniformly
      // with every other value-position `ParsedExpr`.
      expr: ParsedExpr
    }

/**
 * One comparison key inside a sort comparator. A simple
 * `(a, b) => a.f - b.f` produces a single key; a multi-key
 * `||`-chained comparator (`a.x - b.x || a.y - b.y`) produces one key
 * per `||` operand, applied in priority order as tie-breakers.
 */
export type SortKey = {
  // What value to compare on each item:
  //   { kind: 'self' }         → primitive array, compare items directly
  //   { kind: 'field', field } → struct-field accessor
  key: { kind: 'self' } | { kind: 'field'; field: string }
  // How to compare:
  //   'numeric' → `a - b` subtraction semantics
  //   'string'  → `localeCompare` semantics
  //   'auto'    → relational (`>`/`<`) ternary: compare numerically
  //               when both keys parse as numbers, else lexically.
  //               Both template runtimes apply the same rule so their
  //               output stays byte-equal; this diverges from JS
  //               `<`/`>` only for numeric *strings* (rare in SSR
  //               data — JS would compare those lexically).
  type: 'numeric' | 'string' | 'auto'
  direction: 'asc' | 'desc'
}

/**
 * Structured form of a JS `(a, b) => …` sort comparator. Recovered from
 * the generic `arrow` callback body by {@link sortComparatorFromArrow} as
 * the LEGACY fallback for a comparator the runtime evaluator can't model
 * (`localeCompare` string sorts — `serializeParsedExpr` refuses them).
 * Consumed by the adapters' `bf_sort` / `bf->sort` emit. The shape is
 * intentionally finite — see {@link sortComparatorFromArrow} for the
 * accepted catalogue.
 */
export type SortComparator = {
  // Comparison keys in priority order. A simple comparator has one
  // key; a `||`-chained multi-key comparator has one per operand.
  // Always length >= 1.
  keys: SortKey[]
}

/**
 * Runtime registries of the sort-comparator catalogue's finite dimensions —
 * the denominators for the coverage ledger's sort floor
 * (`packages/adapter-tests/src/__tests__/coverage-map.test.ts`). This closes
 * the comparator half of the change-time coupling rule
 * (`spec/subset-conformance.md`) mechanically: the exhaustiveness pins below
 * make widening {@link SortKey} without listing the new member here a compile
 * error, and the floor test then makes shipping a listed member with no
 * covering fixture a test failure — same drift defence `PARSED_EXPR_KINDS`
 * and `ARRAY_METHOD_NAMES` provide for their halves.
 */
export const SORT_KEY_TYPES = ['numeric', 'string', 'auto'] as const satisfies ReadonlyArray<SortKey['type']>
type MissingFromSortKeyTypes = Exclude<SortKey['type'], (typeof SORT_KEY_TYPES)[number]>
const _sortKeyTypeRegistryIsExhaustive: MissingFromSortKeyTypes extends never ? true : never = true
void _sortKeyTypeRegistryIsExhaustive

export const SORT_KEY_TARGETS = ['self', 'field'] as const satisfies ReadonlyArray<SortKey['key']['kind']>
type MissingFromSortKeyTargets = Exclude<SortKey['key']['kind'], (typeof SORT_KEY_TARGETS)[number]>
const _sortKeyTargetRegistryIsExhaustive: MissingFromSortKeyTargets extends never ? true : never = true
void _sortKeyTargetRegistryIsExhaustive

export const SORT_KEY_DIRECTIONS = ['asc', 'desc'] as const satisfies ReadonlyArray<SortKey['direction']>
type MissingFromSortKeyDirections = Exclude<SortKey['direction'], (typeof SORT_KEY_DIRECTIONS)[number]>
const _sortKeyDirectionRegistryIsExhaustive: MissingFromSortKeyDirections extends never ? true : never = true
void _sortKeyDirectionRegistryIsExhaustive

/**
 * Flatten depth for `.flat(depth?)` (#1448 Tier C). A finite non-negative
 * integer flattens that many levels (`.flat()` defaults to `1`; a `0` or
 * negative JS depth means "no flatten" → a shallow copy, normalised to
 * `0` here); `'infinity'` is the `.flat(Infinity)` full-depth form. The
 * depth must be a literal — a non-literal argument can't be resolved at
 * template time and refuses with BF101.
 */
export type FlatDepth = number | 'infinity'

export type TemplatePart =
  | { type: 'string'; value: string }
  | { type: 'expression'; expr: ParsedExpr }

// =============================================================================
// Parsed Statement Types (for block body arrow functions)
// =============================================================================

export type ParsedStatement =
  | { kind: 'var-decl'; name: string; init: ParsedExpr }
  | { kind: 'return'; value: ParsedExpr }
  | {
      kind: 'if';
      condition: ParsedExpr;
      consequent: ParsedStatement[];
      alternate?: ParsedStatement[];  // else / else if chain
    }

// =============================================================================
// Support Level Classification
// =============================================================================

export type SupportLevel =
  | 'L1' // Simple identifiers and signals: count(), name
  | 'L2' // Member access and .length: user.name, items().length
  | 'L3' // Comparison operators: count() > 0, filter() === 'all'
  | 'L4' // Logical operators: a && b, !isLoading()
  | 'L5' // Higher-order functions with simple predicates: items().filter(x => !x.done).length
  | 'L5_UNSUPPORTED' // Higher-order functions with complex predicates

export interface SupportResult {
  supported: boolean
  level?: SupportLevel
  reason?: string
  /**
   * The `reason` already spells out the fix (the pre-compute / `@client`
   * hint, or a tailored message like the `forEach` diagnostic), so adapters
   * surface it as-is instead of appending their own remediation block.
   * Low-level reasons (operators, comparators, predicates) leave this unset.
   */
  selfContained?: boolean
}

// JS Array / String prototype methods that the template-language
// adapters (Mojo, Go) don't yet lower. The parser routes any
// `<recv>.<method>(...)` call against one of these names to the
// `call` arm of `isSupported`, which records BF101 — surfacing a
// loud refusal at compile time instead of silently emitting a
// `${obj}->{method}(...)` hash lookup that breaks at render time.
//
// A method gets removed from this set when its lowering lands —
// the same flow the higher-order family used in #1443 (parser
// intercepts the call shape before it falls through to this gate,
// see the `higher-order` and `array-method` carve-outs in
// `convertNode`'s call branch).
//
// The Hono / CSR adapters never consult `isSupported` (they
// evaluate JS at runtime via hono/jsx) so this set only constrains
// the template-language adapters.
const UNSUPPORTED_METHODS = new Set([
  // Higher-order array methods. `filter`, `every`, `some`, `find`,
  // `findIndex`, `findLast`, `findLastIndex`, `reduce`, `reduceRight`
  // and `flatMap` *with an arrow-callback argument* are recognized by
  // `asCallbackMethodCall` and lower via the runtime evaluator
  // (`serializeParsedExpr`) in the `call` arm ABOVE this gate — an
  // off-subset callback body refuses there with a "complex callback"
  // reason, not here. They stay listed in this set so the shapes that
  // recognition can't catch — a BARE method reference (`arr.filter`
  // uncalled) or a function-reference callback (no arrow) — still refuse
  // loudly. (`reduce` / `reduceRight` are NOT folded into a structured
  // `array-method` / `ReduceOp` form: #2018 P5 leaves them as a generic
  // `call` whose reducer body + initial value serialize to the
  // evaluator.) `map` is intercepted as an IRLoop when its callback
  // returns JSX, and as a `CALLBACK_METHODS` evaluator lowering
  // (`map_eval`, #2073) when it returns a value. `forEach` carries a
  // tailored reason (see `UNSUPPORTED_METHOD_REASONS`).
  // `flat` is no longer here — `.flat(depth?)` lowers via the
  // `array-method` IR (structured `FlatDepth`) + `bf_flat` (Go) /
  // `bf->flat` (Mojo). `flatMap` stays listed as a fallback: the
  // field-projection form (`i => i` / `i => i.field`) lowers via a
  // structured `FlatMapOp`. The convertNode arm intercepts EVERY
  // `.flatMap(...)` call before this gate — matching shapes lower, and the
  // off-catalogue / wrong-arity forms get a tailored `unsupported` reason
  // there — so only a bare method *reference* (`arr.flatMap` uncalled)
  // falls through to this gate. The JSX-returning `.flatMap` lowers as an
  // `IRLoop` upstream. See #1448.
  'filter', 'map', 'reduce', 'reduceRight', 'every', 'some',
  'forEach', 'flatMap',
  // `fill` has no template lowering on any DSL adapter (it mutates the
  // receiver in place and returns it — no ParsedExpr / evaluator form).
  // Before it was listed here `isSupported` reported it "supported" and
  // the adapters emitted a raw `.fill(...)` method call with no build
  // diagnostic — the same silent footgun the string methods below
  // documented before they were gated: it only surfaced as a crash at
  // template-render time. Listing it makes the build fail loudly with
  // BF101, pointing users at the `/* @client */` escape (a JS-runtime
  // adapter still runs it verbatim, since those skip `isSupported`).
  // See spec/callback-fidelity.md.
  'fill',
  // #1448 Tier A — Array methods. Each method PR adds the lowering
  // (typically a new `array-method` variant or runtime helper) and
  // removes its row here. See packages/adapter-tests/fixtures/methods/.
  // `includes` is no longer here — both the array-receiver and
  // string-receiver shapes lower via the `array-method` IR + a
  // receiver-type-dispatching runtime helper (`bf_includes` on Go,
  // `$bf->includes(...)` on Mojo).
  // `indexOf` / `lastIndexOf` likewise lower via the `array-method`
  // IR + `bf_index_of` / `bf_last_index_of` (Go) and
  // `bf->index_of` / `bf->last_index_of` (Mojo).
  // `at` lowers via the `array-method` IR + the pre-existing
  // `bf_at` (Go) and a new `bf->at` (Mojo); both support negative
  // indices (`.at(-1)` returns the last element).
  // `concat` lowers via the `array-method` IR + `bf_concat` (Go) /
  // `bf->concat` (Mojo).
  // `slice` lowers via the `array-method` IR + `bf_slice` (Go) /
  // `bf->slice` (Mojo); accepts 1- or 2-arg form (`start` only or
  // `start + end`).
  // `reverse` / `toReversed` lower via the `array-method` IR +
  // `bf_reverse` (Go) / `bf->reverse` (Mojo). The Mojo helper is
  // shared by both shapes; in SSR template context the receiver is
  // never observed so JS's mutation-vs-new-array distinction has
  // no template-level meaning. Both lowerings always return a new
  // array — safest interpretation.
  // #1448 Tier A — String methods.
  // `toLowerCase` / `toUpperCase` lower via the `array-method` IR +
  // `bf_lower` / `bf_upper` (Go) and Perl's native `lc` / `uc` (Mojo).
  // `trim` lowers via the `array-method` IR + `bf_trim` (Go) and a
  // Perl regex strip (Mojo).
  //
  // #1448 follow-up — String methods that have NO lowering yet. These
  // were previously absent from this gate, so `isSupported` reported
  // them "supported" and the adapters emitted a raw method call
  // (`{{.Name.StartsWith "a"}}` on Go, `$name->{startsWith}('a')` on
  // Mojo) with no build diagnostic — a silent footgun that only
  // surfaced as a crash at template-render time. Listing them here
  // makes the build fail loudly with BF101 (the same treatment the
  // unsupported array methods above get), pointing users at the
  // `/* @client */` escape hatch. Each name drops off as its lowering
  // lands. See #1448 "Unsupported string methods" Tier B / Tier C.
  // `split` is no longer here — `String.prototype.split(sep)` lowers
  // via the `array-method` IR + `bf_split` (Go) / `bf->split` (Mojo),
  // returning an array that composes with `.join()` / `.map()` / etc.
  // See #1448 Tier B.
  // `startsWith` / `endsWith` are no longer here — both lower via the
  // `array-method` IR + `bf_starts_with` / `bf_ends_with` (Go) and
  // `bf->starts_with` / `bf->ends_with` (Mojo). See #1448 Tier B.
  // `replace` / `replaceAll` are no longer here — the string-pattern
  // form of each lowers via the `array-method` IR + `bf_replace` /
  // `bf_replace_all` (Go) / `bf->replace` / `bf->replace_all` (Mojo);
  // the regex-pattern form of EITHER is refused at the parse arm below
  // (it would need the per-adapter regex-flavour decision).
  // `repeat` is no longer here — `String.prototype.repeat(n)` lowers via
  // the `array-method` IR + `bf_repeat` (Go) / `bf->repeat` (Mojo).
  // See #1448 Tier B.
  // `padStart` / `padEnd` are no longer here — both lower via the
  // `array-method` IR + `bf_pad_start` / `bf_pad_end` (Go) and
  // `bf->pad_start` / `bf->pad_end` (Mojo). See #1448 Tier B.
  'charAt', 'charCodeAt', 'codePointAt', 'normalize',
  'substring', 'substr', 'match', 'matchAll', 'search',
])

// Per-method override reasons for the BF101 refusal. A method here is still
// refused via `UNSUPPORTED_METHODS` above; this only swaps the generic hint
// for a tailored one. Add a row here rather than a branch in the support gate
// when a method needs special wording.
const UNSUPPORTED_METHOD_REASONS: Record<string, string> = {
  // `forEach` returns `undefined`, so the generic pre-compute / @client hint
  // is misleading (renders nothing either way) — steer to `.map(...)` /
  // `createEffect`. Rationale pinned in foreach-client-only.test.ts.
  forEach:
    `'.forEach()' returns undefined and has no template-position meaning. ` +
    `Use it for side effects inside an event handler or createEffect callback ` +
    `(client JS), or use '.map(...)' if you meant to render each item.`,
}

// Methods that lower at their single-argument form but whose EXTRA
// argument is meaningful and NOT yet lowered: the `fromIndex` of
// `.includes` / `.indexOf` / `.lastIndexOf` (the 2-arg form) and the
// additional arrays of a variadic `.concat(a, b, …)`. The relaxed
// per-method arms in `convertNode` accept every method's zero-arg
// defaults (`.join()` / `.slice()` / `.concat()` / `.at()`) and
// JS-ignored trailing arguments; this guard catches only the remaining
// meaningful-extra forms, refusing them with BF101 because silently
// dropping the argument would make the SSR output differ from the
// client. See #1448.
const LOWERED_ARRAY_METHODS = new Set([
  'includes',
  'indexOf',
  'lastIndexOf',
  'concat',
])

// =============================================================================
// Expression Parser
// =============================================================================

/**
 * Extract the single-expression body of an arrow-function source
 * (`() => EXPR` → `EXPR`), using the TypeScript parser rather than a regex so
 * any parameter shape (destructure / defaults / parens) or nested arrow is
 * handled robustly.
 *
 * Returns `null` for a block-bodied arrow (`() => { … }`) or a source that
 * isn't a bare arrow function — callers (e.g. the SSR memo-seeding path) treat
 * those as "not a single lowerable expression". This is the AST-backed
 * replacement for ad-hoc `^\(...\)\s*=>` stripping.
 */
export function extractArrowBodyExpression(source: string): string | null {
  const sf = ts.createSourceFile(
    '__arrow__.ts',
    source,
    ts.ScriptTarget.Latest,
    /* setParentNodes */ true,
  )
  const stmt = sf.statements[0]
  if (!stmt || !ts.isExpressionStatement(stmt) || sf.statements.length !== 1) return null
  let expr: ts.Expression = stmt.expression
  while (ts.isParenthesizedExpression(expr)) expr = expr.expression
  if (!ts.isArrowFunction(expr)) return null
  if (ts.isBlock(expr.body)) return null
  return expr.body.getText(sf).trim()
}

/**
 * One member of a context-provider object-literal value
 * (`<Ctx.Provider value={{ open: () => …, onOpenChange: … }}>`), classified
 * for SSR lowering:
 *
 * - `getter` — a ZERO-parameter arrow with an expression body. At SSR time
 *   the provider value is fixed for the render, so the getter is equivalent
 *   to its body's value snapshot (`open: () => props.open ?? false` reads as
 *   `props.open ?? false`). Arrows with parameters are NOT getters — their
 *   body references the parameter, which has no SSR value.
 * - `function` — any other function shape (parameterised / block-bodied
 *   arrow, function expression, or a `??` / `||` chain with a function
 *   operand). These are behavior, not data: SSR never invokes them, so
 *   adapters lower them to their nil value (`undef` / `nil`).
 * - `expression` — everything else; lowers through the adapter's normal
 *   expression pipeline (so signal getters, props, memo calls keep their
 *   existing SSR seeding semantics).
 */
export type ProviderObjectMember =
  | { name: string; kind: 'getter'; body: string }
  | { name: string; kind: 'function' }
  | { name: string; kind: 'expression'; expr: string }

/**
 * Whether an expression node is function-shaped: an arrow / function
 * expression, or a `??` / `||` fallback chain with one as an operand
 * (`props.onX ?? (() => {})` is function-typed whichever side wins).
 */
function isFunctionShapedNode(e: ts.Expression): boolean {
  let v: ts.Expression = e
  while (ts.isParenthesizedExpression(v)) v = v.expression
  if (ts.isArrowFunction(v) || ts.isFunctionExpression(v)) return true
  if (
    ts.isBinaryExpression(v) &&
    (v.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken ||
      v.operatorToken.kind === ts.SyntaxKind.BarBarToken)
  ) {
    return isFunctionShapedNode(v.left) || isFunctionShapedNode(v.right)
  }
  return false
}

/**
 * Whether `source` is a function-shaped expression — behavior, not data, so
 * SSR never has a value for it (the same classification
 * `parseProviderObjectLiteral` gives a provider member's `function` kind).
 * Covers the block-bodied arrows `parseExpression` leaves `unsupported`
 * (`(el) => { el.focus() }`). Parses `source`, so callers reach for it off
 * the hot path only (e.g. before refusing a value they could not lower).
 */
export function isFunctionShapedExpression(source: string): boolean {
  const sf = ts.createSourceFile(
    '__fn__.tsx',
    `(${source})`,
    ts.ScriptTarget.Latest,
    /* setParentNodes */ true,
    ts.ScriptKind.TSX,
  )
  const stmt = sf.statements[0]
  if (sf.statements.length !== 1 || !stmt || !ts.isExpressionStatement(stmt)) return false
  return isFunctionShapedNode(stmt.expression)
}

/**
 * Structurally parse a `<Ctx.Provider value={{ … }}>` object literal into
 * per-member SSR lowering classifications (see `ProviderObjectMember`).
 *
 * Returns `null` when the source is not a plain object literal, or when it
 * contains a shape with no per-member story (spread entry, computed key,
 * get/set accessor) — callers fall back to their existing whole-expression
 * path (typically a BF101 refusal). Shorthand members (`{ search }`) yield
 * an `expression` member with the identifier as the expression; method
 * members (`{ open() {…} }`) classify as `function` like block-bodied
 * arrows.
 */
export function parseProviderObjectLiteral(source: string): ProviderObjectMember[] | null {
  const sf = ts.createSourceFile(
    '__provider__.ts',
    `const __x = (${source});`,
    ts.ScriptTarget.Latest,
    /* setParentNodes */ true,
  )
  const stmt = sf.statements[0]
  if (!stmt || !ts.isVariableStatement(stmt)) return null
  let init = stmt.declarationList.declarations[0]?.initializer
  while (init && ts.isParenthesizedExpression(init)) init = init.expression
  if (!init || !ts.isObjectLiteralExpression(init)) return null

  const members: ProviderObjectMember[] = []
  for (const prop of init.properties) {
    if (ts.isShorthandPropertyAssignment(prop)) {
      members.push({ name: prop.name.text, kind: 'expression', expr: prop.name.text })
      continue
    }
    if (ts.isMethodDeclaration(prop)) {
      // `{ open() {…} }` — function-shaped behavior, same as a
      // block-bodied arrow member.
      const name = ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name)
        ? prop.name.text
        : null
      if (name === null) return null // computed key
      members.push({ name, kind: 'function' })
      continue
    }
    if (!ts.isPropertyAssignment(prop)) return null // spread / accessor
    const name = ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name)
      ? prop.name.text
      : null
    if (name === null) return null // computed key
    let v: ts.Expression = prop.initializer
    while (ts.isParenthesizedExpression(v)) v = v.expression
    if (ts.isArrowFunction(v) && v.parameters.length === 0 && !ts.isBlock(v.body)) {
      members.push({ name, kind: 'getter', body: v.body.getText(sf).trim() })
      continue
    }
    if (isFunctionShapedNode(v)) {
      members.push({ name, kind: 'function' })
      continue
    }
    members.push({ name, kind: 'expression', expr: v.getText(sf).trim() })
  }
  return members
}

/**
 * A single entry of a JSX `style={{ … }}` object, lowered for SSR. The key is
 * already CSS-cased (`backgroundColor` → `background-color`); the value is
 * either a static string literal or a raw JS expression for the adapter to
 * lower (`color` → its template interpolation).
 */
/** camelCase → kebab-case for CSS property names (`backgroundColor` →
 *  `background-color`, `WebkitTransform` → `-webkit-transform`). The `ms`
 *  vendor prefix is lowercase in React style keys (`msTransform`) yet the CSS
 *  property carries a leading dash (`-ms-transform`), so special-case it the
 *  same way React's `hyphenateStyleName` does. */
export function cssKebabCase(name: string): string {
  return name.replace(/[A-Z]/g, m => '-' + m.toLowerCase()).replace(/^ms-/, '-ms-')
}

/**
 * Whether a dynamic CSS style VALUE is "unsafe" — the CSS-injection guard
 * Hono's real JSX runtime (`hono/jsx/utils.ts`'s `hasUnsafeStyleValue`,
 * the ORACLE this compiler's adapters must match, #2261) applies before
 * emitting a `style={{...}}` object-literal property. A value flagged
 * unsafe is DROPPED — the whole `key:value` pair is omitted from the CSS
 * string — rather than escaped; this is a hand-rolled structural scan for
 * characters that could break out of a CSS declaration (unbalanced
 * quotes/brackets, `{`/`}`, a bare `;`, an unterminated CSS comment
 * or backslash-escape), NOT real CSSOM property validation. Ported
 * character-for-character (character-CODE comparisons, not codepoints —
 * every tested character is ASCII, so scanning consistently by UTF-16
 * code unit, byte, or codepoint all agree) so every adapter's own port
 * (Go/Ruby/Python/Rust/PHP/Perl) stays byte-isomorphic with this
 * reference and with Hono.
 */
export function hasUnsafeStyleValue(value: string): boolean {
  let quote = 0
  const blockStack: number[] = []
  for (let i = 0, len = value.length; i < len; i++) {
    const c = value.charCodeAt(i)
    if (c === 92) {
      // backslash — an escape sequence; an escape at the very end (nothing
      // to escape) is unsafe, else skip the escaped character.
      if (i === len - 1) return true
      i++
    } else if (quote !== 0) {
      if (c === 10 || c === 12 || c === 13) return true // \n \f \r inside a quoted string
      if (c === quote) quote = 0
    } else if (c === 47 && value.charCodeAt(i + 1) === 42) {
      // "/*" comment start — must close before the value ends.
      const end = value.indexOf('*/', i + 2)
      if (end === -1) return true
      i = end + 1
    } else if (c === 34 || c === 39) {
      quote = c // " or '
    } else if (c === 40) {
      blockStack.push(41) // ( expects a matching )
    } else if (c === 91) {
      blockStack.push(93) // [ expects a matching ]
    } else if (c === 123 || c === 125) {
      return true // { or } — always unsafe
    } else if (c === 41 || c === 93) {
      if (blockStack[blockStack.length - 1] !== c) return true // mismatched close
      blockStack.pop()
    } else if (c === 59 && blockStack.length === 0) {
      return true // ; outside any bracket
    }
  }
  return quote !== 0 || blockStack.length !== 0 // unterminated quote/bracket
}

/**
 * Parse a JavaScript expression string into a ParsedExpr tree.
 */
export function parseExpression(expr: string): ParsedExpr {
  const trimmed = expr.trim()
  if (!trimmed) {
    return { kind: 'unsupported', raw: expr, reason: 'Empty expression' }
  }

  // Create a minimal source file containing just the expression
  const sourceFile = ts.createSourceFile(
    'expression.ts',
    trimmed,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  )

  // Get the first statement which should be an expression statement
  if (sourceFile.statements.length === 0) {
    return { kind: 'unsupported', raw: expr, reason: 'No statements found' }
  }

  const firstStmt = sourceFile.statements[0]
  if (!ts.isExpressionStatement(firstStmt)) {
    return { kind: 'unsupported', raw: expr, reason: 'Not an expression statement' }
  }

  return convertNode(firstStmt.expression, expr)
}

/**
 * Convert an already-parsed TypeScript node directly into a {@link ParsedExpr},
 * for a consumer that already holds a `ts.Node` (e.g. a `.sort()` callback at
 * the loop-hoist site) and wants the structured conversion without re-parsing
 * source via `ts.createSourceFile`. An `unsupported` result still carries the
 * node's text in `raw` for debugging (a synthetic node with no source file
 * falls back to '').
 */
export function tsNodeToParsedExpr(node: ts.Node): ParsedExpr {
  let raw = ''
  try {
    raw = node.getText()
  } catch {
    /* synthetic node without a source file */
  }
  // A bare object literal has no caller parentheses to keep: it is grouped as
  // a nested one is (`objectLiteralRaw`).
  return convertNode(node, raw, ts.isObjectLiteralExpression(node))
}

/**
 * Higher-order array methods whose callback body the runtime evaluator drives
 * (#2018). Recognised generically as a `call` whose callee is `<recv>.<method>`
 * and whose first argument is an `arrow`; the adapter serializes the arrow body
 * to the evaluator. A JSX-returning `.map` / `.flatMap` is an IRLoop upstream
 * and never reaches this recognition; the value-returning `.map(cb)` form
 * (e.g. `tags.map(t => \`#${t}\`).join(' ')`) lowers via `map_eval` (#2073).
 */
export const CALLBACK_METHODS: ReadonlySet<string> = new Set([
  'filter', 'map', 'every', 'some', 'find', 'findIndex', 'findLast', 'findLastIndex',
  'sort', 'toSorted', 'reduce', 'reduceRight', 'flatMap',
])

/**
 * Who binds a callback's params. `'template'`: the adapter lowers the call to
 * an evaluator helper (`map_eval`, `sort_eval`, …) or a native form. In
 * `'evaluator'`: the call sits inside such a callback's body, and the runtime
 * evaluator runs it itself, binding a nested `.map` / `.filter` callback's
 * `(item, index)` (`eval-reference.ts`, #2094).
 */
export type CallbackScope = 'template' | 'evaluator'

/**
 * How many leading callback params the DSL runtimes bind, per
 * {@link CALLBACK_METHODS} member and {@link CallbackScope}: a comparator's
 * `(a, b)`, a reducer's `(acc, item)`, a nested `.map` / `.filter`'s
 * `(item, index)`, every other callback's element. The params after them (the
 * element index, the array itself) have no binding.
 */
function evaluatorBoundParamCount(method: string, scope: CallbackScope): number {
  if (method === 'sort' || method === 'toSorted' || method === 'reduce' || method === 'reduceRight') return 2
  return scope === 'evaluator' && (method === 'map' || method === 'filter') ? 2 : 1
}

/**
 * The first callback param past {@link evaluatorBoundParamCount} that the
 * callback body reads (`items.map((x, i) => i)` → `'i'`), or `null` when the
 * body reads none of them. A DSL adapter would otherwise resolve such a name
 * from the enclosing SSR scope, or leave it undefined, instead of the index /
 * array the JS reference binds. A body this walk cannot analyze counts as
 * reading the first extra param, so the check fails safe.
 */
export function unboundCallbackParamRead(
  method: string,
  arrow: Extract<ParsedExpr, { kind: 'arrow' }>,
  scope: CallbackScope = 'template',
): string | null {
  const extra = arrow.params.slice(evaluatorBoundParamCount(method, scope))
  if (extra.length === 0) return null
  const free = freeIdentifiers(arrow.body)
  if (free === null) return extra[0]!
  return extra.find(name => free.has(name)) ?? null
}

/** The refusal reason for {@link unboundCallbackParamRead}'s finding. */
export function unboundCallbackParamReason(method: string, name: string): string {
  return `'.${method}()' callback reads '${name}', its index or array parameter, which a template evaluator does not bind. Pre-compute the value, or add /* @client */ for client-only (no SSR).`
}

/**
 * A recognised higher-order callback method call: `<object>.<method>(<arrow>,
 * …rest)` where `method ∈` {@link CALLBACK_METHODS} and the first argument is a
 * generic `arrow`. Returns the receiver, the callback arrow, and any trailing
 * args (e.g. the `.reduce` init), or `null` if the shape doesn't match. The
 * single recognition point shared by the support gate and the adapter dispatch.
 */
export function asCallbackMethodCall(expr: ParsedExpr): {
  method: string
  object: ParsedExpr
  arrow: Extract<ParsedExpr, { kind: 'arrow' }>
  args: ParsedExpr[]
} | null {
  if (expr.kind !== 'call') return null
  if (expr.callee.kind !== 'member' || expr.callee.computed) return null
  if (!CALLBACK_METHODS.has(expr.callee.property)) return null
  const arrow = expr.args[0]
  if (!arrow || arrow.kind !== 'arrow') return null
  return { method: expr.callee.property, object: expr.callee.object, arrow, args: expr.args.slice(1) }
}

/**
 * Resolve a non-computed object-literal property key to its string name.
 * Identifier / string / numeric names resolve to their text; a computed
 * (`[expr]`) or otherwise non-plain key returns null so the caller treats
 * the whole literal as `unsupported`.
 */
function objectLiteralKeyName(
  name: ts.PropertyName,
): { key: string; keyKind: 'identifier' | 'string' | 'numeric' } | null {
  if (ts.isIdentifier(name)) return { key: name.text, keyKind: 'identifier' }
  if (ts.isStringLiteral(name)) return { key: name.text, keyKind: 'string' }
  if (ts.isNumericLiteral(name)) return { key: name.text, keyKind: 'numeric' }
  return null
}

/**
 * The `raw` a converted node keeps: the caller's string for the top-level
 * node, else `node`'s own source text (`outerRaw` for a synthetic node with
 * no source file).
 */
function nodeRaw(node: ts.Node, outerRaw: string, nested: boolean): string {
  return nested ? ownSourceText(node, outerRaw) : outerRaw
}

/**
 * Keep the original grouped source for adapter diagnostics. The JS printer
 * reads the current properties because a rewrite can change their values.
 *
 *   - Top level (`nested` false): the caller's string, which already holds
 *     the parentheses the literal was parsed in.
 *   - Nested and written in parentheses: the text of those parentheses, so a
 *     pair the source supplied is reused, never doubled.
 *   - Nested and written bare (an argument, an element, a property value, a
 *     returned value): its own text in parentheses.
 */
function objectLiteralRaw(node: ts.ObjectLiteralExpression, raw: string, nested: boolean): string {
  if (!nested) return raw
  const parent = node.parent as ts.Node | undefined
  return parent && ts.isParenthesizedExpression(parent) ? ownSourceText(parent, raw) : `(${raw})`
}

/** `node`'s own source text, or `fallback` for a synthetic node with no source file. */
function ownSourceText(node: ts.Node, fallback: string): string {
  try {
    return node.getText()
  } catch {
    return fallback
  }
}

/** The `literal` for `true`, `false` and `null`, or `null` for any other node. */
function keywordLiteral(node: ts.Node): ParsedExpr | null {
  switch (node.kind) {
    case ts.SyntaxKind.TrueKeyword: return { kind: 'literal', value: true, literalType: 'boolean' }
    case ts.SyntaxKind.FalseKeyword: return { kind: 'literal', value: false, literalType: 'boolean' }
    case ts.SyntaxKind.NullKeyword: return { kind: 'literal', value: null, literalType: 'null' }
    default: return null
  }
}

function isOptionalMember(expr: ParsedExpr): expr is Extract<ParsedExpr, { kind: 'member' }> & { optional: true } {
  return expr.kind === 'member' && expr.optional
}

// Parentheses end short-circuiting before a plain access. ParsedExpr has no grouping node.
function breaksOptionalChain(node: ts.Node): boolean {
  if (!ts.isPropertyAccessExpression(node) && !ts.isElementAccessExpression(node) && !ts.isCallExpression(node)) return false
  if (node.questionDotToken || !ts.isParenthesizedExpression(node.expression)) return false
  let receiver = node.expression.expression
  while (ts.isParenthesizedExpression(receiver)) receiver = receiver.expression
  return ts.isOptionalChain(receiver)
}

/**
 * Convert a TypeScript AST node to ParsedExpr.
 *
 * `raw` is the text an `unsupported` / `object-literal` node keeps. The
 * caller's `raw` is kept for the top-level node (and through its own
 * parentheses), byte-identical to the expression string it parsed; a nested
 * node keeps its OWN source text (#3965), so printing a tree that holds one
 * (`xs.map(x => ({ a: x }))`) does not splice the whole expression back in.
 */
function convertNode(node: ts.Node, outerRaw: string, nested = false): ParsedExpr {
  const raw = nodeRaw(node, outerRaw, nested)
  if (breaksOptionalChain(node)) return { kind: 'unsupported', raw, reason: 'Parenthesized optional chain cannot be represented' }
  // Identifier: count, name, items
  if (ts.isIdentifier(node)) {
    return { kind: 'identifier', name: node.text }
  }

  // String literal: 'all', "completed"
  if (ts.isStringLiteral(node)) {
    return { kind: 'literal', value: node.text, literalType: 'string' }
  }

  // Numeric literal: 0, 5, 3.14. Keep `ts.NumericLiteral.text` in `raw` (TS's
  // normalised token — `1_000`/`0x10`/`1e3` → `1000`/`16`/`1000`) so an adapter
  // emits the exact string its own literal lowering already produces; `value`
  // is the parsed number for structural reasoning.
  if (ts.isNumericLiteral(node)) {
    const value = parseFloat(node.text)
    return { kind: 'literal', value, literalType: 'number', raw: node.text }
  }

  // Boolean literals and null
  const keyword = keywordLiteral(node)
  if (keyword) return keyword

  // Call expression: count(), items(), filter()
  if (ts.isCallExpression(node)) {
    const args = node.arguments.map(arg => convertNode(arg, raw, true))
    return continueOptionalChain(node, raw, callee => convertMemberCall(node, raw, callee, args))
  }

  // Array literal: [a, b, c]
  if (ts.isArrayLiteralExpression(node)) {
    const elements = node.elements.map(el => convertNode(el, raw, true))
    return { kind: 'array-literal', elements }
  }

  // Object literal: { a: 1, b: x, shorthand, ...spread }. Every property
  // must be a non-computed `key: value`, a shorthand `{ key }`, or a
  // spread `{ ...expr }` (#2696 Step 2). Anything else (computed key,
  // method, getter/setter) falls through to the generic `unsupported`
  // fallback below, exactly as before this kind existed.
  if (ts.isObjectLiteralExpression(node)) {
    const properties: ObjectLiteralProperty[] = []
    for (const prop of node.properties) {
      if (ts.isPropertyAssignment(prop)) {
        const k = objectLiteralKeyName(prop.name)
        if (k === null) return { kind: 'unsupported', raw, reason: `Unsupported syntax: ${ts.SyntaxKind[node.kind]}` }
        properties.push({ kind: 'prop', key: k.key, keyKind: k.keyKind, shorthand: false, value: convertNode(prop.initializer, raw, true) })
      } else if (ts.isShorthandPropertyAssignment(prop)) {
        const key = prop.name.text
        properties.push({ kind: 'prop', key, keyKind: 'identifier', shorthand: true, value: { kind: 'identifier', name: key } })
      } else if (ts.isSpreadAssignment(prop)) {
        properties.push({ kind: 'spread', expr: convertNode(prop.expression, raw, true) })
      } else {
        // Computed key, method, getter/setter — not a plain map.
        return { kind: 'unsupported', raw, reason: `Unsupported syntax: ${ts.SyntaxKind[node.kind]}` }
      }
    }
    return { kind: 'object-literal', properties, raw: objectLiteralRaw(node, raw, nested) }
  }

  // Property access: user.name, items().length
  if (ts.isPropertyAccessExpression(node)) {
    return continueOptionalChain(node, raw, object => ({
      kind: 'member', object, property: node.name.text, computed: false, optional: !!node.questionDotToken,
    }))
  }

  // Element access: items[0], obj['key']
  if (ts.isElementAccessExpression(node)) {
    return continueOptionalChain(node, raw, object => convertElementAccess(node, raw, object))
  }

  // Binary expression: a === b, count > 0, a + b
  if (ts.isBinaryExpression(node)) return convertBinaryExpression(node, raw)

  // Prefix unary expression: !value, -count
  if (ts.isPrefixUnaryExpression(node)) {
    const argument = convertNode(node.operand, raw, true)
    const op = operatorTokenText(node.operator)
    return { kind: 'unary', op, argument }
  }

  // Conditional expression: cond ? a : b
  if (ts.isConditionalExpression(node)) {
    const test = convertNode(node.condition, raw, true)
    const consequent = convertNode(node.whenTrue, raw, true)
    const alternate = convertNode(node.whenFalse, raw, true)
    return { kind: 'conditional', test, consequent, alternate }
  }

  // Parenthesized expression: (a + b)
  if (ts.isParenthesizedExpression(node)) {
    return convertNode(node.expression, raw, nested)
  }

  // Template literal: `Hello ${name}`
  if (ts.isTemplateExpression(node)) {
    const parts: TemplatePart[] = []
    // Head part
    if (node.head.text) {
      parts.push({ type: 'string', value: node.head.text })
    }
    // Spans (expression + literal pairs)
    for (const span of node.templateSpans) {
      parts.push({ type: 'expression', expr: convertNode(span.expression, raw, true) })
      if (span.literal.text) {
        parts.push({ type: 'string', value: span.literal.text })
      }
    }
    return { kind: 'template-literal', parts }
  }

  // No-substitution template literal: `hello`
  if (ts.isNoSubstitutionTemplateLiteral(node)) {
    return { kind: 'literal', value: node.text, literalType: 'string' }
  }

  // Regex literal: `/\/+$/`. Carried as exact source text for the Go ctor
  // trailing-slash-strip lowering (`String.replace`).
  if (ts.isRegularExpressionLiteral(node)) {
    return { kind: 'regex', raw: node.getText() }
  }

  // Arrow function / function expression: `x => expr`, `(a, b) => expr`,
  // `({field}) => field`, `function (x) { return … }`. Produces a generic
  // multi-parameter `arrow` (#2018 P5). A single-`return` block body
  // normalises to its returned expression; a single object-binding-pattern
  // param is rewritten to a synthetic identifier param with dotted-access
  // body (destructure support). Higher-order callbacks reach the adapter as
  // a generic `call` whose argument is this kind; the adapter serializes
  // `body` to the runtime evaluator.
  if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) {
    const callKind = arrowCallKind(node)
    // Resolve the body expression: an expression-bodied arrow carries it
    // directly; a block body (arrow `=> { … }` or a function expression)
    // must reduce to exactly one `return <expr>;`. Multi-statement /
    // local-var bodies stay refused.
    let body: ParsedExpr
    if (ts.isArrowFunction(node) && !ts.isBlock(node.body)) {
      body = convertNode(node.body, raw, true)
    } else {
      const block = node.body as ts.Block
      const stmts = block.statements
      // Fast path: a single `return <expr>` keeps the pre-#2040 conversion
      // (convertNode on the returned node), byte-identical for the existing
      // corpus.
      if (stmts.length === 1 && ts.isReturnStatement(stmts[0]) && stmts[0].expression) {
        body = convertNode(stmts[0].expression, raw, true)
      } else {
        // General value-producing block: normalize `let`-inline + value `if` /
        // early `return` into a single expression (#2040). Imperative shapes
        // (raw `for` / `while`, `break`, mutation, side effects) don't parse
        // into ParsedStatement, or fall through without a value — either way we
        // refuse with an actionable reason and adapters surface BF101.
        let sf: ts.SourceFile | undefined
        try {
          sf = block.getSourceFile()
        } catch {
          sf = undefined
        }
        const parsed = sf
          ? parseBlockBody(block, sf, n => n.getText(sf))
          : null
        if (!parsed) {
          return unloweredFunction(raw, IMPERATIVE_BLOCK_REASON)
        }
        const folded = foldBlockToExpr(parsed)
        if (!folded.ok) {
          return unloweredFunction(raw, folded.reason)
        }
        body = folded.expr
      }
    }

    // Single object-binding-pattern param: `({done}) => done` (#1443),
    // `({user: {name}}) => name` (#1530), `({done = false}) => done`
    // (#1531), `({done, ...rest}) => rest.priority` (#1532). We
    // synthesise the equivalent dotted-access form so adapters can
    // reuse their existing higher-order paths instead of needing a
    // residual-object-accessor pipeline (#1384 territory). Nested
    // destructure recurses into the inner pattern and threads a
    // dotted path; leaf defaults fold into the rewrite as
    // `(_t.field ?? <default>)`. Top-level rest is rewritten when
    // every reference is `restName.X` member access; value-use
    // shapes refuse with BF021 (#1532). Array binding patterns,
    // nested rest, and defaults at non-leaf (nested-pattern) slots
    // stay unsupported.
    if (node.parameters.length === 1 && ts.isObjectBindingPattern(node.parameters[0].name)) {
      const bindingPattern = node.parameters[0].name
      const fieldMap = new Map<string, DestructureBinding>()
      // `excludedTopKeys` mirrors the JS rest-binding exclusion set:
      // the source-object keys explicitly consumed at the top level
      // (#1532 review). Used by `validateRestUsage` for the
      // `rest.X is always undefined` collision check — `fieldMap`
      // keys on local rename / leaf names and would miss
      // `({done: d, ...rest}) => rest.done` or `({user: {name}, ...rest}) => rest.user`.
      const excludedTopKeys = new Set<string>()
      const collect = collectDestructureBindings(bindingPattern, [], fieldMap, raw, excludedTopKeys)
      if (!collect.ok) {
        return unloweredFunction(raw, collect.reason)
      }
      const restName = collect.restName
      // Post-validate defaults (#1536 review). The rewrite inlines the
      // default at every reference site (`x` → `_t.x ?? <default>`), so
      // two shapes that JS would handle differently both produce
      // surprises here:
      //   1. Cross-binding refs (`({ a, b = a }) => b`): JS resolves
      //      `a` to the destructured field; our rewrite would resolve
      //      it to the outer scope (no per-default substitution against
      //      `fieldMap`). Refuse so the mismatch can't sneak in.
      //   2. Side-effecting defaults (`({ x = getX() }) => x + x`): JS
      //      evaluates the default at most once per call; our rewrite
      //      duplicates the default at every reference site, so a
      //      function-call-like subnode would fire N times. Restrict
      //      defaults to shapes with no function-call-like subnodes
      //      (`call` / `array-method` / `higher-order` / `arrow-fn`).
      //      `member` access stays allowed even though getters/Proxies
      //      can technically side-effect — see the docstring on
      //      `findImpureDefaultNode` for the rationale.
      // Both refusals route back through the standard `unsupported`
      // path so adapters surface BF101; the workaround is to fold the
      // default inline at the binding site.
      for (const [name, entry] of fieldMap) {
        if (!entry.defaultExpr) continue
        const refs = new Set<string>()
        collectIdentifiers(entry.defaultExpr, refs)
        for (const ref of refs) {
          if (fieldMap.has(ref)) {
            return unloweredFunction(
              raw,
              `Default value for '${name}' references destructured binding '${ref}'; cross-binding default references are not supported. Workaround: inline the default at the use site.`,
            )
          }
        }
        const impure = findImpureDefaultNode(entry.defaultExpr)
        if (impure) {
          return unloweredFunction(
            raw,
            `Default value for '${name}' contains a '${impure}' expression; defaults must have no function-call-like subnodes because the rewrite inlines the default at every reference site. Workaround: bind the result to a closure variable and reference that, or fold the default inline at the use site.`,
          )
        }
      }
      // Post-validate rest usage (#1532). Mode A — `restName.X` member
      // access — rewrites to `_t.X` because the residual object only
      // omits the explicitly-bound keys, and `_t.X` for any `X` not in
      // `fieldMap` returns the same value as `restName.X` would. Any
      // other use of `restName` (call arg, return value, comparison
      // operand, computed key) can't be lowered to template syntax —
      // refuse with BF021 so the user can fall back to `/* @client */`.
      // Also catches `restName.X` where `X` is a declared field — that
      // shape is always `undefined` per JS spec and is a user bug.
      if (restName !== undefined) {
        const check = validateRestUsage(body, restName, excludedTopKeys)
        if (!check.ok) {
          return unloweredFunction(raw, check.reason)
        }
      }
      const syntheticParam = pickSyntheticParam(fieldMap, body)
      const rewritten = substituteDestructuredFields(body, fieldMap, syntheticParam, restName)
      return finishArrow(node, raw, { kind: 'arrow', params: [syntheticParam], body: rewritten, ...callKind })
    }

    return identifierArrow(node, body, raw)
  }

  return unsupportedSyntax(node, raw)
}

function unsupportedIndex(index: Extract<ParsedExpr, { kind: 'unsupported' | 'object-literal' }>, raw: string): ParsedExpr {
  if (index.kind === 'unsupported') return { ...index, raw }
  return { kind: 'unsupported', raw, reason: 'Unsupported object-literal index' }
}

function finishArrow(node: ts.ArrowFunction | ts.FunctionExpression, raw: string, arrow: ParsedExpr): ParsedExpr {
  if (!ts.isFunctionExpression(node)) return arrow
  if (readsFunctionName(node)) return unloweredFunction(raw, 'A named function that reads its own binding cannot be represented as an arrow')
  if (readsFunctionReceiver(node)) return unloweredFunction(raw, 'A function that reads this, arguments or new.target cannot be represented as an arrow')
  return arrow
}

function identifierArrow(node: ts.ArrowFunction | ts.FunctionExpression, body: ParsedExpr, raw: string): ParsedExpr {
  const params: string[] = []
  for (const param of node.parameters) {
    if (!ts.isIdentifier(param.name)) {
      return unloweredFunction(raw, 'Only identifier (or a single object-destructure) function parameters are supported')
    }
    params.push(param.name.text)
  }
  const defaults = node.parameters.map(p => p.initializer && convertNode(p.initializer, raw, true))
  return finishArrow(node, raw, {
    kind: 'arrow', params, body, ...arrowCallKind(node),
    ...(defaults.some(Boolean) && { defaults }),
    ...(node.parameters.at(-1)?.dotDotDotToken && { rest: true }),
  })
}

/**
 * The `unsupported` node of an arrow function or function expression the
 * template cannot lower (an unlowerable body or parameter). It is still a
 * function: `callable` says so, so no consumer guesses it from the refusal
 * reason or from the name the function is passed under.
 */
function unloweredFunction(raw: string, reason: string): ParsedExpr {
  return { kind: 'unsupported', raw, reason, callable: true }
}

/** A binary expression: `logical` for `&&` `||` `??`, `binary` for the rest, or `unsupported` when an operand has no value form. */
function convertBinaryExpression(node: ts.BinaryExpression, raw: string): ParsedExpr {
  const unrepresentable = unrepresentableOperandReason(node)
  if (unrepresentable !== null) return { kind: 'unsupported', raw, reason: unrepresentable }
  const left = convertNode(node.left, raw, true)
  const right = convertNode(node.right, raw, true)
  switch (node.operatorToken.kind) {
    case ts.SyntaxKind.AmpersandAmpersandToken: return { kind: 'logical', op: '&&', left, right }
    case ts.SyntaxKind.BarBarToken: return { kind: 'logical', op: '||', left, right }
    case ts.SyntaxKind.QuestionQuestionToken: return { kind: 'logical', op: '??', left, right }
    default: return { kind: 'binary', op: operatorTokenText(node.operatorToken.kind), left, right }
  }
}

/**
 * Why a binary expression cannot be a `binary` node, or `null` when it can.
 * The target of a destructuring assignment (`({ x } = props)`, `[a, b] = pair`)
 * is a pattern, not an object or array value, and the left side of a private
 * brand check (`#x in obj`) names a class member, not a value. Printed from
 * expression nodes, either becomes text a JavaScript parser rejects
 * (`({ x }) = props`, `(#x) in obj`), so the whole expression stays its source
 * text and is refused.
 */
function unrepresentableOperandReason(node: ts.BinaryExpression): string | null {
  const operator = node.operatorToken.kind
  if (operator === ts.SyntaxKind.EqualsToken && (ts.isObjectLiteralExpression(node.left) || ts.isArrayLiteralExpression(node.left))) {
    return 'Unsupported syntax: destructuring assignment'
  }
  if (operator === ts.SyntaxKind.InKeyword && ts.isPrivateIdentifier(node.left)) {
    return 'Unsupported syntax: private name brand check'
  }
  return null
}

/**
 * The `unsupported` node for syntax no other form represents. `typeof x` has
 * no template lowering either; it is tagged so `unloweredOperator` reads it
 * from the tree.
 */
function unsupportedSyntax(node: ts.Node, raw: string): ParsedExpr {
  if (ts.isTypeOfExpression(node)) {
    return { kind: 'unsupported', raw, reason: 'Unsupported unary operator: typeof', operator: 'typeof' }
  }
  return { kind: 'unsupported', raw, reason: `Unsupported syntax: ${ts.SyntaxKind[node.kind]}` }
}

/**
 * Recover a {@link SortComparator} from a generic `(a, b) => …` sort callback
 * arrow (#2018 P5). The LEGACY fallback for a comparator the runtime evaluator
 * can't model (`localeCompare` string sorts — `serializeParsedExpr` refuses
 * them); the adapter calls this only when the eval path returns null. Operates
 * on the generic `arrow` ParsedExpr (params + body subtree) — no `ts` re-parse.
 *
 * The accepted catalogue is finite so the walker stays shallow — no constant
 * folding, no symbol resolution. Returns null if the shape doesn't match
 * exactly, in which case the adapter surfaces BF101.
 *
 * A body is split on top-level `||` into one leaf per operand, giving a
 * multi-key comparator (`a.x - b.x || a.y - b.y` → sort by x, then y). Accepted
 * leaf shapes (each paired ascending / descending by operand order):
 *
 *   a.field - b.field                → field, numeric
 *   a - b                            → self,  numeric
 *   a.field.localeCompare(b.field)   → field, string
 *   a.localeCompare(b)               → self,  string
 *   a.field > b.field ? 1 : -1       → field, auto (relational ternary)
 *   a < b ? -1 : a > b ? 1 : 0       → self/field, auto (3-way)
 *   a === b ? 0 : <relational ternary>  → leading-tie 3-way
 *
 * Function-reference comparators and `localeCompare(b, locale, opts)` (the
 * multi-arg form) return null — deferred follow-ups.
 */
export function sortComparatorFromArrow(arrow: ParsedExpr): SortComparator | null {
  if (arrow.kind !== 'arrow' || arrow.params.length !== 2) return null
  const [paramA, paramB] = arrow.params

  // A `||`-chain is a multi-key comparator: each operand is an independent
  // leaf applied as the next tie-breaker. A non-`||` body is single-key.
  const keys: SortKey[] = []
  for (const operand of flattenLogicalOr(arrow.body)) {
    const key = classifyLeafComparator(operand, paramA, paramB)
    if (!key) return null
    keys.push(key)
  }
  if (keys.length === 0) return null
  return { keys }
}

/**
 * Flatten a top-level `||` chain into its operands (`a || b || c` → `[a, b, c]`).
 * A non-`||` expression returns a single-element list.
 */
function flattenLogicalOr(expr: ParsedExpr): ParsedExpr[] {
  if (expr.kind === 'logical' && expr.op === '||') {
    return [...flattenLogicalOr(expr.left), ...flattenLogicalOr(expr.right)]
  }
  return [expr]
}

/**
 * Classify a single comparator leaf (one `||` operand) into a SortKey.
 * Accepts subtraction (numeric), `localeCompare` (string), and
 * relational-ternary (auto) shapes; returns null otherwise.
 */
function classifyLeafComparator(expr: ParsedExpr, paramA: string, paramB: string): SortKey | null {
  // Subtraction: `a.field - b.field` / `a - b` → numeric.
  if (expr.kind === 'binary' && expr.op === '-') {
    return classifyComparatorOperands(expr.left, expr.right, paramA, paramB, 'numeric')
  }

  // localeCompare (zero-arg form): `<lhs>.localeCompare(<rhs>)` → string. The
  // locale/options form (2–3 args) stays refused.
  if (
    expr.kind === 'call' &&
    expr.callee.kind === 'member' &&
    expr.callee.property === 'localeCompare' &&
    expr.args.length === 1
  ) {
    return classifyComparatorOperands(expr.callee.object, expr.args[0], paramA, paramB, 'string')
  }

  // Relational-ternary sign comparator → auto.
  if (expr.kind === 'conditional') {
    return classifyTernaryComparator(expr, paramA, paramB)
  }

  return null
}

/**
 * Classify two operands against the comparator's two param names. Both must
 * resolve to either the param identifier itself (`self`) or a single-level
 * field access on it (`field`), reference different params, and match on key
 * shape + field name. `paramA` first is ascending, reversed is descending.
 */
function classifyComparatorOperands(
  left: ParsedExpr,
  right: ParsedExpr,
  paramA: string,
  paramB: string,
  type: 'numeric' | 'string',
): SortKey | null {
  const leftRef = classifySortOperand(left, paramA, paramB)
  const rightRef = classifySortOperand(right, paramA, paramB)
  if (!leftRef || !rightRef) return null
  if (leftRef.param === rightRef.param) return null
  if (leftRef.key.kind !== rightRef.key.kind) return null
  if (leftRef.key.kind === 'field' && rightRef.key.kind === 'field' && leftRef.key.field !== rightRef.key.field) {
    return null
  }
  const direction = leftRef.param === 'A' ? 'asc' : 'desc'
  return { key: leftRef.key, type, direction }
}

/**
 * Classify a relational-ternary comparator leaf into an `auto` SortKey.
 * Handles the 2-way sign form (`a.f > b.f ? 1 : -1`), the canonical 3-way
 * (`a.f < b.f ? -1 : a.f > b.f ? 1 : 0`), and a leading equality tie
 * (`a.f === b.f ? 0 : <relational ternary>`).
 */
function classifyTernaryComparator(
  node: Extract<ParsedExpr, { kind: 'conditional' }>,
  paramA: string,
  paramB: string,
): SortKey | null {
  const cond = node.test

  // Leading equality tie: `a.f === b.f ? 0 : <ternary>`.
  if (
    cond.kind === 'binary' &&
    (cond.op === '===' || cond.op === '==') &&
    sameKeyOperands(cond.left, cond.right, paramA, paramB) &&
    numericSign(node.consequent) === 0
  ) {
    const elseBranch = node.alternate
    if (elseBranch.kind === 'conditional') {
      return classifyTernaryComparator(elseBranch, paramA, paramB)
    }
    return null
  }

  // Relational condition: `<left> <op> <right>` with op ∈ {<,>,<=,>=}.
  if (cond.kind !== 'binary') return null
  const isGreater = cond.op === '>' || cond.op === '>='
  const isLess = cond.op === '<' || cond.op === '<='
  if (!isGreater && !isLess) return null

  const leftRef = classifySortOperand(cond.left, paramA, paramB)
  const rightRef = classifySortOperand(cond.right, paramA, paramB)
  if (!leftRef || !rightRef) return null
  if (leftRef.param === rightRef.param) return null
  if (leftRef.key.kind !== rightRef.key.kind) return null
  if (leftRef.key.kind === 'field' && rightRef.key.kind === 'field' && leftRef.key.field !== rightRef.key.field) {
    return null
  }

  // whenTrue must be a non-zero sign literal (±1); whenFalse a bounded shape
  // (sign literal or a nested ternary on the same key). Direction is derived
  // solely from this outer comparison.
  const trueSign = numericSign(node.consequent)
  if (trueSign === null || trueSign === 0) return null
  if (!isBoundedTernaryElse(node.alternate, leftRef.key, paramA, paramB)) return null

  // Rewrite so the condition reads as `aKey <op> bKey` (paramA left).
  const greaterForA = leftRef.param === 'A' ? isGreater : !isGreater
  const asc = greaterForA ? trueSign > 0 : trueSign < 0
  return { key: leftRef.key, type: 'auto', direction: asc ? 'asc' : 'desc' }
}

/** True when both operands resolve to the same key on opposite params. */
function sameKeyOperands(left: ParsedExpr, right: ParsedExpr, paramA: string, paramB: string): boolean {
  const l = classifySortOperand(left, paramA, paramB)
  const r = classifySortOperand(right, paramA, paramB)
  if (!l || !r) return false
  if (l.param === r.param) return false
  if (l.key.kind !== r.key.kind) return false
  if (l.key.kind === 'field' && r.key.kind === 'field' && l.key.field !== r.key.field) return false
  return true
}

/**
 * Sign of a numeric literal with optional unary minus: 1, -1, or 0. Returns
 * null for anything that isn't a (signed) numeric literal.
 */
function numericSign(expr: ParsedExpr): number | null {
  if (expr.kind === 'unary' && expr.op === '-') {
    const inner = numericSign(expr.argument)
    return inner === null ? null : -inner
  }
  if (expr.kind === 'literal' && expr.literalType === 'number' && typeof expr.value === 'number') {
    const n = expr.value
    if (Number.isNaN(n)) return null
    if (n === 0) return 0
    return n > 0 ? 1 : -1
  }
  return null
}

/**
 * The `whenFalse` arm of a relational ternary is bounded if it's a sign
 * literal (±1 / 0) or a nested ternary on the same key (the canonical 3-way).
 */
function isBoundedTernaryElse(
  expr: ParsedExpr,
  key: { kind: 'self' } | { kind: 'field'; field: string },
  paramA: string,
  paramB: string,
): boolean {
  if (numericSign(expr) !== null) return true
  if (expr.kind === 'conditional') {
    const nested = classifyTernaryComparator(expr, paramA, paramB)
    return nested !== null && sortKeyEquals(nested.key, key)
  }
  return false
}

function sortKeyEquals(
  a: { kind: 'self' } | { kind: 'field'; field: string },
  b: { kind: 'self' } | { kind: 'field'; field: string },
): boolean {
  if (a.kind !== b.kind) return false
  if (a.kind === 'field' && b.kind === 'field') return a.field === b.field
  return true
}

/**
 * Resolve a sort operand to a `self` / `field` key on param A or B. A bare
 * param identifier is `self`; a single-level non-computed field access on a
 * param is `field`. Anything deeper returns null.
 */
function classifySortOperand(
  expr: ParsedExpr,
  paramA: string,
  paramB: string,
): { key: { kind: 'self' } | { kind: 'field'; field: string }; param: 'A' | 'B' } | null {
  if (expr.kind === 'identifier') {
    if (expr.name === paramA) return { key: { kind: 'self' }, param: 'A' }
    if (expr.name === paramB) return { key: { kind: 'self' }, param: 'B' }
    return null
  }
  if (expr.kind === 'member' && !expr.computed && expr.object.kind === 'identifier') {
    if (expr.object.name === paramA) return { key: { kind: 'field', field: expr.property }, param: 'A' }
    if (expr.object.name === paramB) return { key: { kind: 'field', field: expr.property }, param: 'B' }
  }
  return null
}


/**
 * Per-binding entry stored in `fieldMap`: the dotted path from the
 * synthetic param down to the field, plus an optional default
 * ParsedExpr captured from `({ field = <default> }) => …` (#1531).
 * Defaults are folded into the rewrite as `(<path> ?? <default>)` so
 * adapters reuse the standard logical-`??` lowering instead of
 * needing a residual-undefined accessor pipeline.
 */
type DestructureBinding = {
  path: string[]
  // Present only when the destructure carried `= <expr>`. The
  // ParsedExpr is captured once here and re-emitted verbatim at every
  // substitution site for the bound name. Its identifiers are NOT
  // re-substituted against `fieldMap`, so a default that references
  // another destructured field (`({ a, b = a }) => b`) would resolve
  // `a` against the outer scope rather than `_t.a` — a silent
  // semantic mismatch. The post-collection validation in the
  // `isObjectBindingPattern` arm of `convertNode` explicitly refuses
  // any default whose identifier set intersects `fieldMap.keys()`,
  // so by the time substitution runs every retained default is
  // guaranteed cross-binding-free (#1536 review).
  defaultExpr?: ParsedExpr
}

/**
 * Walk an object-binding pattern and populate `fieldMap` with
 * `localName → { path, defaultExpr? }` entries. Nested patterns extend
 * the path; renamed bindings use the property name (the field on
 * the source object) rather than the local rename. Returns an
 * error result for any shape outside the supported set so the
 * caller can surface an `unsupported` IR node verbatim.
 */
function collectDestructureBindings(
  pattern: ts.ObjectBindingPattern,
  pathPrefix: readonly string[],
  fieldMap: Map<string, DestructureBinding>,
  raw: string,
  excludedTopKeys?: Set<string>,
): { ok: true; restName?: string } | { ok: false; reason: string } {
  let restName: string | undefined
  for (const el of pattern.elements) {
    if (!ts.isBindingElement(el)) {
      return { ok: false, reason: 'Unsupported binding element in destructured filter param' }
    }
    if (el.dotDotDotToken) {
      // Top-level rest pattern (#1532) is supported when every
      // reference to the rest binding is a `restName.X` member access
      // — that's safe to rewrite to `_t.X`, because the residual
      // object only omits explicitly-bound keys, and any `X` not
      // declared in the destructure has the same value via `_t.X` or
      // `restName.X`. Other shapes (value use, computed key) refuse
      // at the post-collection validation step. Nested rest
      // (`pathPrefix.length > 0`) stays refused — we have no
      // "residual object at nested key" accessor for templates.
      if (pathPrefix.length > 0) {
        return { ok: false, reason: 'Rest patterns at nested destructure levels are not supported' }
      }
      if (!ts.isIdentifier(el.name)) {
        return { ok: false, reason: 'Rest patterns must bind to a simple identifier' }
      }
      restName = el.name.text
      continue
    }
    if (ts.isObjectBindingPattern(el.name)) {
      // Nested object pattern: `{ user: { name } }`. The outer slot
      // MUST carry an identifier propertyName — the JS grammar for
      // nested destructure requires `key: <pattern>`, so the
      // shorthand `{ { name } }` doesn't exist. Computed / string
      // / numeric property names stay refused.
      //
      // Default on the NESTED-PATTERN SLOT itself
      // (`({ user: { name } = {} })`) is out of scope — that shape
      // says "if user is undefined, substitute {} before
      // destructuring name", which needs an outer-level `??` paired
      // with the inner walk and multiplies the rewrite paths.
      // Inner-LEAF defaults (`({ user: { name = 'anon' } })`) work
      // fine — they're surfaced by the recursive call below when the
      // inner leaf element is visited, and compose naturally with
      // the threaded property path.
      if (el.initializer) {
        return { ok: false, reason: 'Default values on a nested-pattern slot in destructured filter param are not supported' }
      }
      if (!el.propertyName || !ts.isIdentifier(el.propertyName)) {
        return { ok: false, reason: 'Non-identifier (computed/string/numeric) keys in destructured filter param are not supported' }
      }
      // Track the outer key the nested pattern consumed at this level.
      // It never becomes a local binding (only the nested leaves do),
      // but a top-level rest binding still excludes it (#1532 review):
      // `({ user: { name }, ...rest }) => rest.user` is statically
      // undefined per JS spec, and was previously silently rewritten
      // to `_t.user`. The collision check needs the property name set,
      // not the local-binding `fieldMap` keys.
      if (excludedTopKeys && pathPrefix.length === 0) {
        excludedTopKeys.add(el.propertyName.text)
      }
      const inner = collectDestructureBindings(
        el.name,
        [...pathPrefix, el.propertyName.text],
        fieldMap,
        raw,
        excludedTopKeys,
      )
      if (!inner.ok) return inner
      continue
    }
    if (!ts.isIdentifier(el.name)) {
      // Array binding pattern (`[a, b]`) and other shapes — kept refused
      // per #1530 out-of-scope. Filter predicates rarely receive tuples.
      return { ok: false, reason: 'Array binding patterns in destructured filter param are not supported' }
    }
    // Leaf binding. A non-identifier propertyName (`{ 'x': y }`,
    // `{ 0: y }`) would silently fall back to `localName` and rewrite
    // `y` to `<synthetic>.y` instead of `<synthetic>['x']` — a
    // semantic bug. Refuse explicitly until we extend the path
    // representation to carry computed segments.
    let fieldName: string
    if (el.propertyName) {
      if (!ts.isIdentifier(el.propertyName)) {
        return { ok: false, reason: 'Non-identifier (computed/string/numeric) keys in destructured filter param are not supported' }
      }
      fieldName = el.propertyName.text
    } else {
      fieldName = el.name.text // shorthand: `{done}` ≡ `{done: done}`
    }
    // Leaf default value (`{ done = false }`): parse the initializer
    // through the standard expression pipeline so the rewrite emits
    // `(_t.done ?? false)` instead of a bare accessor (#1531). A
    // default that itself fails to parse surfaces the inner reason
    // rather than the catch-all "Default values… not supported".
    //
    // Semantic gap: JS destructure defaults trigger only on
    // `undefined`, while `??` triggers on `undefined` OR `null`. The
    // gap matters only when a field is explicitly set to `null`; for
    // typed receivers (objects with optional fields) the two are
    // equivalent. Users hitting the `null` case should fold the
    // default inline.
    let defaultExpr: ParsedExpr | undefined
    if (el.initializer) {
      const parsed = convertNode(el.initializer, raw, true)
      // An object-literal default isn't lowered into a destructured filter
      // predicate yet — refuse it exactly as before the kind existed, with
      // the same reason text the `unsupported` fallback produced (A-1).
      if (parsed.kind === 'unsupported' || parsed.kind === 'object-literal') {
        const reason = parsed.kind === 'unsupported' ? parsed.reason : 'Unsupported syntax: ObjectLiteralExpression'
        return { ok: false, reason: `Default value in destructured filter param failed to parse: ${reason}` }
      }
      defaultExpr = parsed
    }
    fieldMap.set(el.name.text, { path: [...pathPrefix, fieldName], defaultExpr })
    // Top-level leaf: record the consumed source-object key, NOT the
    // local binding name. `({done: d, ...rest}) => rest.done` is the
    // canonical miss for `fieldMap.has(...)` collision detection —
    // `fieldMap` keys on local rename `d`, but JS rest excludes the
    // source key `done` (#1532 review).
    if (excludedTopKeys && pathPrefix.length === 0) {
      excludedTopKeys.add(fieldName)
    }
  }
  return { ok: true, restName }
}

/**
 * Walk a default expression and return the first function-call-like
 * subnode's kind, or `null` if no such node exists (#1536 review). The
 * rewrite inlines the default at every reference site, so any node
 * that obviously fires a function (`call`, `array-method`,
 * `higher-order`, `arrow-fn`) breaks JS's "default evaluated at most
 * once per call" semantic when the bound name is referenced more than
 * once in the body.
 *
 * The check is intentionally narrow: it only refuses function-call-like
 * shapes, not all side effects. `member` access is allowed even though
 * a getter / Proxy trap can technically run code on every read — pure
 * struct-field access is the overwhelmingly common shape in template
 * predicates, and refusing it would lock out idioms like
 * `{ x = config.fallback }`. Users who pass objects with side-effecting
 * getters into a filter predicate are outside the spirit of "render a
 * snapshot of state", so we don't try to defend against them. The
 * remaining shapes (literal / identifier / member / unary / binary /
 * logical / conditional / template-literal / array-literal with pure
 * parts) duplicate cleanly under inlining.
 */
function findImpureDefaultNode(expr: ParsedExpr): string | null {
  switch (expr.kind) {
    case 'literal':
    case 'identifier':
    case 'unsupported':
    case 'object-literal':
      return null
    case 'member':
      return findImpureDefaultNode(expr.object)
    case 'index-access':
      return findImpureDefaultNode(expr.object) ?? findImpureDefaultNode(expr.index)
    case 'unary':
      return findImpureDefaultNode(expr.argument)
    case 'binary':
    case 'logical':
      return findImpureDefaultNode(expr.left) ?? findImpureDefaultNode(expr.right)
    case 'conditional':
      return findImpureDefaultNode(expr.test)
        ?? findImpureDefaultNode(expr.consequent)
        ?? findImpureDefaultNode(expr.alternate)
    case 'template-literal':
      for (const part of expr.parts) {
        if (part.type === 'expression') {
          const inner = findImpureDefaultNode(part.expr)
          if (inner) return inner
        }
      }
      return null
    case 'array-literal':
      for (const el of expr.elements) {
        const inner = findImpureDefaultNode(el)
        if (inner) return inner
      }
      return null
    case 'call':
    case 'array-method':
    case 'arrow':
    case 'regex':
      return expr.kind
  }
}

/**
 * Walk the predicate body and classify every reference to the
 * top-level rest binding (#1532). Two outcomes route to BF021 via
 * the caller's `unsupported` return path:
 *
 *  - Value-use of `restName` in any position other than a static
 *    member-access object (`fn(rest)`, `Object.keys(rest)`, bare
 *    `return rest`, `rest in obj`, computed `rest[k]`, etc.).
 *    These shapes need a residual-object value, which Go's template
 *    runtime has no primitive for at predicate scope.
 *
 *  - `restName.X` where `X` is a top-level key the destructure
 *    explicitly consumed (`excludedTopKeys`). Per JS spec the rest
 *    binding excludes those keys, so the read is statically always
 *    `undefined` — flag the user bug rather than silently rewrite
 *    to `_t.X` (which WOULD return the value, masking the mistake).
 *    `excludedTopKeys` carries source-object property names, not
 *    local binding names — so renamed (`{done: d}`) and
 *    nested-pattern (`{user: {name}}`) outer keys are caught
 *    alongside plain shorthand (`{done}`) (#1532 review).
 *
 * Recurses into nested arrow / higher-order bodies (lexical capture
 * still uses the outer `restName`), but short-circuits when an
 * inner callback's param shadows `restName` — the inner reference
 * is then a different binding, and walking it would emit a
 * spurious BF021 (#1532 review). `substituteDestructuredFields`
 * does NOT recurse through arrows, so the validator's "refuse all
 * remaining rest references in arrow bodies" stance keeps the
 * substitution path total.
 */
function validateRestUsage(
  expr: ParsedExpr,
  restName: string,
  excludedTopKeys: Set<string>,
): { ok: true } | { ok: false; reason: string } {
  let valueUse = false
  let collision: string | null = null
  let methodCall: string | null = null

  const walk = (e: ParsedExpr): void => {
    if (valueUse || collision !== null || methodCall !== null) return
    switch (e.kind) {
      case 'identifier':
        if (e.name === restName) valueUse = true
        return
      case 'member':
        // Static `restName.X` is the only shape we can lower.
        // Computed `restName[k]` needs runtime evaluation of `k`
        // against the residual object — refuse as value-use.
        if (e.object.kind === 'identifier' && e.object.name === restName) {
          if (e.computed) {
            valueUse = true
            return
          }
          if (excludedTopKeys.has(e.property)) {
            collision = e.property
          }
          return
        }
        walk(e.object)
        return
      case 'index-access':
        // `restName[k]` reaches the identifier case through `object`: a read of the residual object at a runtime key.
        ;[e.object, e.index].forEach(walk)
        return
      case 'call':
        // `restName.foo(...)` method call — the substitution rewrites
        // `restName.foo` to `_t.foo`, but JS evaluates the call with
        // `this` bound to the member receiver (`restName` vs `_t`),
        // and the residual object also excludes consumed keys. So
        // the lowering would change observable semantics in two
        // independent ways. Refuse with a dedicated message rather
        // than silently rewriting (#1532 review).
        if (
          e.callee.kind === 'member' &&
          !e.callee.computed &&
          e.callee.object.kind === 'identifier' &&
          e.callee.object.name === restName
        ) {
          methodCall = e.callee.property
          return
        }
        walk(e.callee)
        for (const a of e.args) walk(a)
        return
      case 'binary':
      case 'logical':
        walk(e.left)
        walk(e.right)
        return
      case 'unary':
        walk(e.argument)
        return
      case 'conditional':
        walk(e.test)
        walk(e.consequent)
        walk(e.alternate)
        return
      case 'template-literal':
        for (const part of e.parts) {
          if (part.type === 'expression') walk(part.expr)
        }
        return
      case 'arrow':
        // Inner arrow that re-uses `restName` as one of its own
        // parameters shadows the outer rest binding — references inside
        // its body belong to the inner param, not us (#1532 review).
        if (e.params.includes(restName)) return
        walk(e.body)
        return
      case 'array-literal':
        for (const el of e.elements) walk(el)
        return
      case 'array-method':
        walk(e.object)
        for (const a of e.args) walk(a)
        if (e.method === 'flat' && e.depthExpr) walk(e.depthExpr)
        return
      case 'object-literal':
        // Substitution rewrites a read inside a property value or a spread
        // source, so the same guards apply there.
        objectLiteralOperands(e.properties).forEach(walk)
        return
      case 'literal':
      case 'unsupported':
        return
    }
  }

  walk(expr)

  if (collision !== null) {
    // Phrase the diagnostic in terms of the SOURCE key being consumed
    // by the destructure, not a local binding name. `{ done: d, ...rest }`
    // and `{ user: {name}, ...rest }` both consume a top-level key
    // (`done` / `user`) that has no local identifier in user code —
    // suggesting "reference '<key>' directly" would point at an
    // undefined identifier (#1532 review).
    return {
      ok: false,
      reason: `Rest binding '${restName}.${collision}' reads source key '${collision}' which the destructure already consumed, so the value is statically excluded from '${restName}' and is always undefined. Workaround: read '${collision}' from the iterated item directly (via its destructured binding or by adding it to the destructure), or remove '${collision}' from the destructure so the rest binding includes it.`,
    }
  }
  if (methodCall !== null) {
    return {
      ok: false,
      reason: `Method call '${restName}.${methodCall}()' on a rest binding cannot be lowered — rewriting to '_t.${methodCall}()' would change the call's 'this' receiver (residual object → original item) and also bypass the rest binding's key exclusion. Workaround: bind the method's result to a closure variable outside the predicate, or add /* @client */ to evaluate the predicate on the client.`,
    }
  }
  if (valueUse) {
    return {
      ok: false,
      reason: `Rest binding '${restName}' cannot be passed as a value to a template-compiled predicate (only '${restName}.<key>' member access is supported). Workaround: add /* @client */ to evaluate the predicate on the client, or rewrite to reference individual destructured fields.`,
    }
  }
  return { ok: true }
}

/**
 * Pick a synthetic param name for a rewritten destructured filter
 * (`({done}) => done` → `(_t) => _t.done`). The name must NOT collide
 * with anything the body might reference — a `_t` already on the body
 * (e.g. a signal getter) would silently capture into the rewrite.
 *
 * Start with `_t` and add underscores until no collision exists. The
 * candidate set is "every name the destructure introduced" + "every
 * identifier referenced inside the body" (collectIdentifiers). Both
 * are reachable from the local rewrite context, so we avoid all of
 * them up-front rather than risk a runtime bug from a missed name.
 * For nested destructure the map's keys are still just the
 * locally-introduced leaf names — intermediate property names
 * (`user` in `{ user: { name } }`) are consumed in the path and
 * never bound in scope, so they don't need collision avoidance.
 */
function pickSyntheticParam(fieldMap: Map<string, DestructureBinding>, body: ParsedExpr): string {
  const used = new Set<string>(fieldMap.keys())
  collectIdentifiers(body, used)
  // Default expressions (`{ name = otherVar }`) become part of the
  // rewritten body — their free identifiers (`otherVar`) must also
  // be excluded from the synthetic param candidate set to avoid
  // silently shadowing a closure capture (#1531).
  for (const entry of fieldMap.values()) {
    if (entry.defaultExpr) collectIdentifiers(entry.defaultExpr, used)
  }
  let name = '_t'
  while (used.has(name)) name = name + '_'
  return name
}

function collectIdentifiers(expr: ParsedExpr, out: Set<string>): void {
  switch (expr.kind) {
    case 'identifier':
      out.add(expr.name)
      return
    case 'call':
      out.add('_'); // ensure the synthetic-fallback name is reserved on bare callees
      collectIdentifiers(expr.callee, out)
      expr.args.forEach(a => collectIdentifiers(a, out))
      return
    case 'member':
      collectIdentifiers(expr.object, out)
      return
    case 'index-access':
      collectIdentifiers(expr.object, out)
      collectIdentifiers(expr.index, out)
      return
    case 'binary':
    case 'logical':
      collectIdentifiers(expr.left, out)
      collectIdentifiers(expr.right, out)
      return
    case 'unary':
      collectIdentifiers(expr.argument, out)
      return
    case 'conditional':
      collectIdentifiers(expr.test, out)
      collectIdentifiers(expr.consequent, out)
      collectIdentifiers(expr.alternate, out)
      return
    case 'template-literal':
      for (const part of expr.parts) {
        if (part.type === 'expression') collectIdentifiers(part.expr, out)
      }
      return
    case 'arrow':
      collectIdentifiers(expr.body, out)
      return
    case 'array-literal':
      expr.elements.forEach(e => collectIdentifiers(e, out))
      return
    case 'array-method':
      collectIdentifiers(expr.object, out)
      expr.args.forEach(e => collectIdentifiers(e, out))
      if (expr.method === 'flat' && expr.depthExpr) collectIdentifiers(expr.depthExpr, out)
      return
    case 'literal':
    case 'regex':
    case 'unsupported':
    // Mirror `unsupported`: an object literal was not carried before this
    // kind existed, so it collects no identifiers (byte-identical A-1).
    case 'object-literal':
      return
  }
}

/** The expressions an object literal evaluates: each property value and each spread source. */
function objectLiteralOperands(properties: ObjectLiteralProperty[]): ParsedExpr[] {
  return properties.map(property => property.kind === 'spread' ? property.expr : property.value)
}

function rewriteObjectProperties(properties: ObjectLiteralProperty[], walk: (expr: ParsedExpr) => ParsedExpr): ObjectLiteralProperty[] {
  return properties.map(property => {
    if (property.kind === 'spread') return { ...property, expr: walk(property.expr) }
    const value = walk(property.value)
    // A rewritten value ends the shorthand, except for `__proto__`, whose flag also records that
    // the property is an own data property (see `objectPropertyText`).
    const shorthand = property.shorthand && (property.key === '__proto__' || value.kind === 'identifier' && value.name === property.key)
    return { ...property, value, shorthand }
  })
}

/**
 * Rewrite a parsed body that referenced destructured names (`done`)
 * into the equivalent dotted-access form against a synthetic param
 * (`_t.done`). Identifiers not in `fieldMap` are left alone — they're
 * either closure captures (signals, props) or already-synthetic names.
 *
 * When `restName` is set, `restName.X` member access is rewritten to
 * `syntheticParam.X` (#1532). The caller has already validated that
 * every reference to `restName` in the body is a static
 * `restName.X` shape and `X` does not collide with `fieldMap`, so
 * this walk just rewires the object position.
 */
function substituteDestructuredFields(
  expr: ParsedExpr,
  fieldMap: Map<string, DestructureBinding>,
  syntheticParam: string,
  restName?: string,
): ParsedExpr {
  const walk = (e: ParsedExpr): ParsedExpr => {
    switch (e.kind) {
      case 'identifier': {
        const entry = fieldMap.get(e.name)
        if (entry === undefined) return e
        // Build `<syntheticParam>.<path[0]>.<path[1]>…` as a left-leaning
        // chain of `member` nodes. Single-level destructure produces a
        // one-hop chain identical to the pre-#1530 shape.
        let node: ParsedExpr = { kind: 'identifier', name: syntheticParam }
        for (const segment of entry.path) {
          node = { kind: 'member', object: node, property: segment, computed: false, optional: false }
        }
        // Default value (#1531): wrap the accessor in `?? <default>` so
        // a missing field falls back to the user-supplied literal /
        // expression. Adapters already lower `??` through the standard
        // logical-operator path, so no per-target work is needed.
        if (entry.defaultExpr) {
          return { kind: 'logical', op: '??', left: node, right: entry.defaultExpr }
        }
        return node
      }
      case 'call':
        return { kind: 'call', callee: walk(e.callee), args: e.args.map(walk), optional: e.optional }
      case 'member':
        if (
          restName !== undefined &&
          e.object.kind === 'identifier' &&
          e.object.name === restName &&
          !e.computed
        ) {
          return {
            kind: 'member',
            object: { kind: 'identifier', name: syntheticParam },
            property: e.property,
            computed: false,
            optional: e.optional,
          }
        }
        return { kind: 'member', object: walk(e.object), property: e.property, computed: e.computed, optional: e.optional }
      case 'index-access':
        return { kind: 'index-access', object: walk(e.object), index: walk(e.index), optional: e.optional }
      case 'binary':
        return { kind: 'binary', op: e.op, left: walk(e.left), right: walk(e.right) }
      case 'logical':
        return { kind: 'logical', op: e.op, left: walk(e.left), right: walk(e.right) }
      case 'unary':
        return { kind: 'unary', op: e.op, argument: walk(e.argument) }
      case 'conditional':
        return { kind: 'conditional', test: walk(e.test), consequent: walk(e.consequent), alternate: walk(e.alternate) }
      case 'template-literal':
        return {
          kind: 'template-literal',
          parts: e.parts.map(p =>
            p.type === 'expression' ? { type: 'expression', expr: walk(p.expr) } : p,
          ),
        }
      case 'arrow':
        // A nested arrow inside the predicate body shadows the outer
        // param (a higher-order callback like `.sort(cmp)` / `.filter(p)`
        // reaches here as the arrow argument of a generic `call`). Leave
        // it alone — its comparator/predicate references its own params,
        // never the enclosing destructure. Skipping the rewrite is the
        // conservative choice; worst case the adapter emits BF101.
        return e
      case 'array-literal':
        return { kind: 'array-literal', elements: e.elements.map(walk) }
      case 'array-method':
        if (e.method === 'flat') {
          // `flatDepth` is a normalised literal — no destructure refs to
          // substitute. `depthExpr` (a dynamic depth) DOES need the same
          // substitution as any other value position.
          return {
            kind: 'array-method',
            method: 'flat',
            object: walk(e.object),
            args: [],
            flatDepth: e.flatDepth,
            ...(e.depthExpr ? { depthExpr: walk(e.depthExpr) } : {}),
          }
        }
        return { kind: 'array-method', method: e.method, object: walk(e.object), args: e.args.map(walk) }
      case 'literal':
      case 'regex':
      case 'unsupported':
        return e
      case 'object-literal':
        return { ...e, properties: rewriteObjectProperties(e.properties, walk) }
    }
  }
  return walk(expr)
}

/** Binary and prefix operator tokens always have a fixed spelling in the TypeScript grammar. */
function operatorTokenText(kind: ts.BinaryOperator | ts.PrefixUnaryOperator): string {
  const text = ts.tokenToString(kind)
  if (text === undefined) throw new Error(`Missing operator spelling for ${ts.SyntaxKind[kind]}`)
  return text
}

// =============================================================================
// Support Checking
// =============================================================================

/** The `binary` operators a template lowers: comparison and arithmetic. */
const TEMPLATE_BINARY_OPERATORS: ReadonlySet<string> = new Set(['===', '==', '!==', '!=', '>', '<', '>=', '<=', '+', '-', '*', '/', '%'])

/** The `unary` operators a template lowers: negation and numeric `-` / `+`. */
const TEMPLATE_UNARY_OPERATORS: ReadonlySet<string> = new Set(['!', '-', '+'])

/**
 * The operator `expr` applies, when it is one no template lowers: a
 * `binary` operator outside comparison and arithmetic (`**`, a bitwise or
 * shift operator, `in`, `instanceof`, assignment or comma), a `unary`
 * one other than `!`, `-` and `+` (`~`, `++`, `--`), or `typeof`. `null` for any other
 * node, children not looked at. The support check refuses the same
 * operators (`checkSupport`), so a value position the check classifies
 * opaque for one of them has no server value at all.
 */
export function unloweredOperator(expr: ParsedExpr): string | null {
  if (expr.kind === 'binary') return TEMPLATE_BINARY_OPERATORS.has(expr.op) ? null : expr.op
  if (expr.kind === 'unary') return TEMPLATE_UNARY_OPERATORS.has(expr.op) ? null : expr.op
  if (expr.kind === 'unsupported') return expr.operator ?? null
  return null
}

/**
 * Check if a parsed expression is supported for SSR template conversion at
 * a RENDERED position — a standalone template expression (`{expr}`, an
 * attribute value, a condition test, …) whose value is what actually
 * reaches the page. See {@link isSupportedValue} for the sibling VALUE-
 * position entry point, and `checkSupport`'s `pos` parameter for why the two
 * never converge partway through a tree.
 *
 * `opts.loweringMatchers` (#2843), when given, lets a call recognised by a
 * registered lowering plugin (`queryHref`, or any userland plugin) admit
 * its params regardless of nesting position — a ternary branch, a
 * template-literal interpolation, a binary operand, … — matching the
 * top-level attribute path, which already consulted the same registry
 * before this gate ever ran. Omit it (every existing caller does) for
 * byte-identical prior behaviour.
 */
export function isSupported(
  expr: ParsedExpr,
  opts?: { loweringMatchers?: readonly LoweringMatcher[] },
): SupportResult {
  return checkSupport(expr, 'rendered', opts?.loweringMatchers ?? [])
}

/**
 * Check if a parsed expression is supported at a VALUE position — a
 * signal/memo initializer (`computeSsrSeedPlan`'s classify step: an
 * assignment, never a render). The one behavioural difference from
 * {@link isSupported}: an `object-literal` anywhere in the tree is admitted
 * when every property value is itself supported, instead of being refused
 * outright. See {@link isSupported}'s doc for `opts.loweringMatchers`.
 */
export function isSupportedValue(
  expr: ParsedExpr,
  opts?: { loweringMatchers?: readonly LoweringMatcher[] },
): SupportResult {
  return checkSupport(expr, 'value', opts?.loweringMatchers ?? [])
}

/**
 * {@link checkSupport} for a higher-order callback method call (`<recv>.<m>(arrow,
 * …rest)`): the receiver, the callback's params (an index or array param it
 * reads has no binding in the {@link CallbackScope} it runs in), its body, and
 * the trailing args. The body runs in the evaluator, so a callback nested in
 * it is checked in `'evaluator'` scope.
 */
function checkCallbackMethodSupport(
  cb: NonNullable<ReturnType<typeof asCallbackMethodCall>>,
  pos: ExprPos,
  matchers: readonly LoweringMatcher[],
  scope: CallbackScope,
): SupportResult {
  const objSupport = checkSupport(cb.object, pos, matchers, scope)
  if (!objSupport.supported) return objSupport
  const unbound = unboundCallbackParamRead(cb.method, cb.arrow, scope)
  if (unbound !== null) {
    return {
      supported: false,
      level: 'L5_UNSUPPORTED',
      selfContained: true,
      reason: unboundCallbackParamReason(cb.method, unbound),
    }
  }
  const bodySupport = checkSupport(cb.arrow.body, pos, matchers, 'evaluator')
  if (!bodySupport.supported) {
    return {
      supported: false,
      level: 'L5_UNSUPPORTED',
      reason: `Higher-order method '.${cb.method}()' with complex callback. ${bodySupport.reason || 'Simplify the callback.'}`,
    }
  }
  for (const rest of cb.args) {
    const restSupport = checkSupport(rest, pos, matchers, scope)
    if (!restSupport.supported) return restSupport
  }
  return { supported: true, level: 'L5' }
}

/**
 * Where in the expression tree a node sits, for the ONE shape whose support
 * depends on it: `object-literal` (refused at `rendered`, admitted at `value`
 * when every property value is itself supported — see the `object-literal`
 * case). `pos` is set ONLY by the two entry points ({@link isSupported} /
 * {@link isSupportedValue}) and propagates UNCHANGED through every recursive
 * call, with no per-shape forcing — forcing a container's contents to
 * `value` would let an object literal survive a `.map()`/`array-method`/
 * array-literal reachable from a RENDERED entry point and reach a string/
 * equality position (`{[{a:1}]}`, `[{a:1}].join(',')`, `.includes({a:1})`)
 * that no adapter renders identically to JS — a new silent-divergence class,
 * not a capability. Pure inheritance keeps `isSupported`'s behaviour
 * byte-identical to before `pos` existed; only a `value`-ENTERED tree (a
 * signal/memo initializer) ever admits a populated object literal.
 */
type ExprPos = 'rendered' | 'value'

function checkSupport(
  expr: ParsedExpr,
  pos: ExprPos,
  matchers: readonly LoweringMatcher[],
  scope: CallbackScope = 'template',
): SupportResult {
  switch (expr.kind) {
    case 'unsupported':
      return { supported: false, reason: expr.reason }

    case 'object-literal': {
      // See `ExprPos`'s doc: refused at `rendered` (byte-identical reason to
      // the pre-`pos` behaviour, Roadmap A-1); admitted at `value` when
      // every property value is itself supported. Property values inherit
      // `pos`, which is already `value` here — written as `pos`, not the
      // literal `'value'`, for consistency with every other recursive call.
      if (pos !== 'value') {
        return { supported: false, reason: 'Unsupported syntax: ObjectLiteralExpression' }
      }
      for (const prop of expr.properties) {
        // A spread entry's SOURCE must itself be supported at `value`
        // position — the same criterion as an explicit property's value,
        // since the spread source is read (not rendered) at merge time.
        const propSupport = checkSupport(prop.kind === 'spread' ? prop.expr : prop.value, pos, matchers, scope)
        if (!propSupport.supported) return propSupport
      }
      return { supported: true, level: 'L2' }
    }

    case 'identifier':
      return { supported: true, level: 'L1' }

    case 'literal':
      return { supported: true, level: 'L1' }

    case 'arrow':
    case 'regex':
      // Arrow functions / regex literals are only supported as the
      // argument of a recognised higher-order callback call (handled in
      // the `call` arm below); they're unsupported standalone.
      return { supported: false, reason: 'Standalone arrow functions / regex literals are not supported' }

    case 'array-literal': {
      // Array literal is lowerable iff every element is; elements inherit
      // `pos` (see `ExprPos`'s doc). Adapters that don't have an
      // array-literal form in their template language (Go templates) still
      // need to refuse it — they do so in their own `arrayLiteral` emitter
      // method, not here, because we can't see which adapter is consuming
      // the IR at this point.
      for (const el of expr.elements) {
        const elSupport = checkSupport(el, pos, matchers, scope)
        if (!elSupport.supported) return elSupport
      }
      return { supported: true, level: 'L2' }
    }

    case 'array-method': {
      // A regex-pattern `.replace` / `.replaceAll` is carried structurally
      // (a `regex` first arg) but is the deferred form (#1448) — no
      // template language lowers it. Refuse with the dedicated reason
      // rather than the generic standalone-regex message, preserving the
      // diagnostic the parser used to emit directly.
      if ((expr.method === 'replace' || expr.method === 'replaceAll') && expr.args[0]?.kind === 'regex') {
        return {
          supported: false,
          reason:
            `String.prototype.${expr.method} supports only a string pattern + string replacement (the regex form is deferred); use a string pattern or wrap the expression in /* @client */`,
        }
      }
      // Receiver/args inherit `pos` (see `ExprPos`'s doc).
      const objSupport = checkSupport(expr.object, pos, matchers, scope)
      if (!objSupport.supported) return objSupport
      for (const arg of expr.args) {
        const argSupport = checkSupport(arg, pos, matchers, scope)
        if (!argSupport.supported) return argSupport
      }
      // A dynamic `.flat(depth)` carries its depth expression outside
      // `args` (see the `depthExpr` doc) — check it too, same inherited
      // `pos`. The parser already gated this at parse time (only a
      // SUPPORTED depth expression becomes `depthExpr`), so this re-check
      // is defensive: it keeps `isSupported`/`isSupportedValue` total for
      // any `array-method`/`flat` node regardless of how it was constructed
      // (e.g. by a rewrite walker).
      if (expr.method === 'flat' && expr.depthExpr) {
        const depthSupport = checkSupport(expr.depthExpr, pos, matchers, scope)
        if (!depthSupport.supported) return depthSupport
      }
      return { supported: true, level: 'L2' }
    }


    case 'call': {
      // #2843: a call a registered lowering plugin recognises (`queryHref`,
      // or any userland plugin) is admitted regardless of where it sits in
      // the tree — the neutral node's OWN children (`loweringNodeChildren`)
      // are re-checked at the current `pos` instead of the call's raw
      // `args`, so e.g. `queryHref`'s params object literal (refused at
      // `rendered` position by the `object-literal` case above) doesn't
      // reach that refusal at all: the plugin already took responsibility
      // for it. Tried before `asCallbackMethodCall` and the generic per-arg
      // loop below, matching the precedence the top-level attribute path
      // already gives the registry.
      for (const matcher of matchers) {
        const node = matcher(expr.callee, expr.args)
        if (!node) continue
        for (const child of loweringNodeChildren(node)) {
          const childSupport = checkSupport(child, pos, matchers, scope)
          if (!childSupport.supported) return childSupport
        }
        return { supported: true, level: 'L2' }
      }
      // Higher-order callback methods (`.filter`/`.sort`/`.reduce`/… with an
      // arrow argument) lower via the runtime evaluator (#2018). Supported iff
      // the receiver and the callback BODY are supported. Recognised before the
      // `UNSUPPORTED_METHODS` gate so the eval-lowered shapes aren't refused
      // (a BARE method reference — `arr.filter` uncalled, no arrow arg — still
      // falls through to the gate). A nested callback inside the body is NOT
      // refused here: the evaluator refuses it (`serializeParsedExpr` → null)
      // and each adapter then either lowers it faithfully (Mojo's inline
      // `grep`, Go's `len (bf_filter_eval …)`) or surfaces BF101 at its
      // predicate fallback's exact degrade points (#2038) — a blanket refusal
      // here would break the faithful shapes (#1443 PR4).
      //
      // Receiver, callback body, and trailing args inherit `pos` (see
      // `ExprPos`'s doc) — a RENDERED `.map(t => ({...}))` stays refused
      // (the body value is what ends up rendered), while a VALUE-entered
      // one (a signal/memo initializer) admits it.
      const cb = asCallbackMethodCall(expr)
      if (cb) return checkCallbackMethodSupport(cb, pos, matchers, scope)

      // Check if callee is supported. Not container contents — inherits
      // the CURRENT `pos` (see `ExprPos`'s doc).
      const calleeSupport = checkSupport(expr.callee, pos, matchers, scope)
      if (!calleeSupport.supported) {
        return calleeSupport
      }

      // Check for higher-order array methods: items().filter(...)
      // This handles the case where the pattern wasn't recognized as higher-order
      if (expr.callee.kind === 'member') {
        const methodName = expr.callee.property
        // No template lowering → BF101. `UNSUPPORTED_METHOD_REASONS` supplies
        // a tailored reason for some methods (e.g. `forEach`); the rest get the
        // generic hint. Both already carry next steps, hence `selfContained`.
        if (UNSUPPORTED_METHODS.has(methodName)) {
          return {
            supported: false,
            level: 'L5_UNSUPPORTED',
            selfContained: true,
            reason:
              UNSUPPORTED_METHOD_REASONS[methodName] ??
              `'${methodName}()' can't render on the server. Pre-compute the value, or add /* @client */ for client-only (no SSR).`,
          }
        }
      }

      // Signal calls like count() with no args are L1
      if (expr.callee.kind === 'identifier' && expr.args.length === 0) {
        return { supported: true, level: 'L1' }
      }

      // Other function calls - check args. Not container contents of a
      // recognised callback/array-method (that path returned above) —
      // inherits the CURRENT `pos` (see `ExprPos`'s doc).
      for (const arg of expr.args) {
        const argSupport = checkSupport(arg, pos, matchers, scope)
        if (!argSupport.supported) {
          return argSupport
        }
      }
      return { supported: true, level: 'L2' }
    }

    case 'member': {
      // Not container contents — inherits the CURRENT `pos`.
      const objSupport = checkSupport(expr.object, pos, matchers, scope)
      if (!objSupport.supported) {
        return objSupport
      }
      // .length is L2
      if (expr.property === 'length') {
        return { supported: true, level: 'L2' }
      }
      return { supported: true, level: 'L2' }
    }

    case 'index-access': {
      // `arr[index]` — supported when both the receiver and the index
      // expression are themselves supported (the index is typically a
      // loop variable or arithmetic over one). #1897 (data-table). Neither
      // is container contents — both inherit the CURRENT `pos`.
      const objSupport = checkSupport(expr.object, pos, matchers, scope)
      if (!objSupport.supported) return objSupport
      const indexSupport = checkSupport(expr.index, pos, matchers, scope)
      if (!indexSupport.supported) return indexSupport
      return { supported: true, level: 'L2' }
    }

    case 'binary': {
      // Operands inherit the CURRENT `pos` (see `ExprPos`'s doc) — a binary
      // operand isn't container contents.
      const leftSupport = checkSupport(expr.left, pos, matchers, scope)
      if (!leftSupport.supported) return leftSupport
      const rightSupport = checkSupport(expr.right, pos, matchers, scope)
      if (!rightSupport.supported) return rightSupport

      // Comparison and arithmetic operators are L3
      if (TEMPLATE_BINARY_OPERATORS.has(expr.op)) {
        return { supported: true, level: 'L3' }
      }

      return { supported: false, reason: `Unsupported binary operator: ${expr.op}` }
    }

    case 'unary': {
      // Inherits the CURRENT `pos` — not container contents.
      const argSupport = checkSupport(expr.argument, pos, matchers, scope)
      if (!argSupport.supported) return argSupport

      if (!TEMPLATE_UNARY_OPERATORS.has(expr.op)) {
        return { supported: false, reason: `Unsupported unary operator: ${expr.op}` }
      }
      // Negation is L4, numeric negation L3
      return { supported: true, level: expr.op === '!' ? 'L4' : 'L3' }
    }

    case 'logical': {
      // Operands inherit the CURRENT `pos` — not container contents.
      const leftSupport = checkSupport(expr.left, pos, matchers, scope)
      if (!leftSupport.supported) return leftSupport

      // `x ?? {}` — admit an EMPTY object-literal fallback as the right
      // operand of `??` only. A standalone object literal stays refused
      // (the `object-literal` case above), and a non-empty one here still
      // falls through to the general `checkSupport(expr.right)` refusal
      // below. This is deliberately narrow, scoped to the one shape that
      // needs it (chart's `<Ctx.Provider value={{ config: props.config ??
      // {} }}>`):
      //   - `??` only, not `&&` / `||` — a `{}` operand there plays a
      //     different (always-truthy) role that each adapter's
      //     boolean/filter dispatcher already handles by treating an
      //     object-literal leaf as an unconditional-truthy sentinel; that
      //     path doesn't need a real emitted value the way `??`'s value
      //     position does.
      //   - EMPTY object literal only (`properties.length === 0`) — the
      //     one caller of this shape never needs populated fallback keys,
      //     and restricting to empty means every adapter's `objectLiteral`
      //     value-emitter only has to special-case the zero-property case
      //     (emit its language's empty dict/hashref literal) rather than
      //     also lowering arbitrary member values through the general
      //     expression pipeline for SSR/CSR parity.
      if (expr.op === '??' && expr.right.kind === 'object-literal' && expr.right.properties.length === 0) {
        return { supported: true, level: 'L4' }
      }

      const rightSupport = checkSupport(expr.right, pos, matchers, scope)
      if (!rightSupport.supported) return rightSupport

      return { supported: true, level: 'L4' }
    }

    case 'conditional': {
      // Branches inherit the CURRENT `pos` (see `ExprPos`'s doc): whichever
      // branch is taken becomes the ternary's own value, so at a RENDERED
      // position both branches are themselves rendered — `cond ? {a:1} :
      // {b:2}` stays refused there, not admitted just for being a
      // sub-expression.
      const testSupport = checkSupport(expr.test, pos, matchers, scope)
      if (!testSupport.supported) return testSupport
      const consSupport = checkSupport(expr.consequent, pos, matchers, scope)
      if (!consSupport.supported) return consSupport
      const altSupport = checkSupport(expr.alternate, pos, matchers, scope)
      if (!altSupport.supported) return altSupport

      return { supported: true, level: 'L4' }
    }

    case 'template-literal': {
      // Interpolated parts inherit the CURRENT `pos` — not container
      // contents (a template literal always stringifies its holes, so an
      // object-literal hole has no sensible rendering either way).
      for (const part of expr.parts) {
        if (part.type === 'expression') {
          const partSupport = checkSupport(part.expr, pos, matchers, scope)
          if (!partSupport.supported) return partSupport
        }
      }
      return { supported: true, level: 'L2' }
    }

    default:
      return { supported: false, reason: 'Unknown expression kind' }
  }
}

/**
 * Check if expression contains any higher-order callback method call
 * (`.filter`/`.sort`/`.reduce`/… with an arrow argument — see
 * {@link asCallbackMethodCall}) anywhere in the tree.
 */
export function containsHigherOrder(expr: ParsedExpr): boolean {
  if (asCallbackMethodCall(expr) !== null) return true
  switch (expr.kind) {
    case 'call':
      return expr.args.some(containsHigherOrder) || containsHigherOrder(expr.callee)
    case 'member':
      return containsHigherOrder(expr.object)
    case 'index-access':
      return containsHigherOrder(expr.object) || containsHigherOrder(expr.index)
    case 'binary':
      return containsHigherOrder(expr.left) || containsHigherOrder(expr.right)
    case 'unary':
      return containsHigherOrder(expr.argument)
    case 'logical':
      return containsHigherOrder(expr.left) || containsHigherOrder(expr.right)
    case 'conditional':
      return containsHigherOrder(expr.test) || containsHigherOrder(expr.consequent) || containsHigherOrder(expr.alternate)
    case 'arrow':
      return containsHigherOrder(expr.body)
    case 'array-literal':
      return expr.elements.some(containsHigherOrder)
    case 'array-method':
      return (
        containsHigherOrder(expr.object) ||
        expr.args.some(containsHigherOrder) ||
        (expr.method === 'flat' && expr.depthExpr !== undefined && containsHigherOrder(expr.depthExpr))
      )
    default:
      return false
  }
}

// =============================================================================
// Debug Helper
// =============================================================================

// =============================================================================
// Block Body Parser (for arrow functions with block body)
// =============================================================================

/**
 * Parse a block body into ParsedStatement array.
 * Used for filter predicates with block bodies like:
 * ```
 * filter(t => {
 *   const f = filter()
 *   if (f === 'active') return !t.done
 *   return true
 * })
 * ```
 */
export function parseBlockBody(
  block: ts.Block,
  sourceFile: ts.SourceFile,
  getJS: (node: ts.Node) => string
): ParsedStatement[] | null {
  const statements: ParsedStatement[] = []

  for (const stmt of block.statements) {
    const parsed = parseStatement(stmt, sourceFile, getJS)
    if (parsed === null) {
      // Unsupported statement type
      return null
    }
    statements.push(parsed)
  }

  return statements
}

/**
 * Like {@link parseBlockBody} but tolerant: a statement `parseStatement` can't
 * represent is **skipped** rather than failing the whole block. Used to carry a
 * block-body memo's structure on the IR for adapters that only pattern-match a
 * recognised prefix of statements (e.g. a `const k = getter(); if (!k) return
 * CONST` guard) and ignore the rest — including a trailing client-directive
 * (`@client`) return that the strict parser would reject. Mirrors the tolerant
 * `continue`-on-unrecognised walks those adapters previously ran over a
 * re-parsed source string, so it never carries a *more* permissive result.
 */
export function parseBlockBodyTolerant(
  block: ts.Block,
  sourceFile: ts.SourceFile,
  getJS: (node: ts.Node) => string
): ParsedStatement[] {
  const statements: ParsedStatement[] = []
  for (const stmt of block.statements) {
    const parsed = parseStatement(stmt, sourceFile, getJS)
    if (parsed !== null) statements.push(parsed)
  }
  return statements
}

/**
 * Parse a single statement into ParsedStatement.
 */
function parseStatement(
  stmt: ts.Statement,
  sourceFile: ts.SourceFile,
  getJS: (node: ts.Node) => string
): ParsedStatement | null {
  // Variable declaration: const f = filter()
  if (ts.isVariableStatement(stmt)) {
    const decl = stmt.declarationList.declarations[0]
    if (!decl || !ts.isIdentifier(decl.name) || !decl.initializer) {
      return null
    }
    const name = decl.name.text
    const initText = getJS(decl.initializer)
    const init = parseExpression(initText)
    if (init.kind === 'unsupported') {
      return null
    }
    return { kind: 'var-decl', name, init }
  }

  // Return statement: return !t.done
  if (ts.isReturnStatement(stmt)) {
    if (!stmt.expression) {
      // return; (no value) -> return undefined, treat as return true
      return { kind: 'return', value: { kind: 'literal', value: true, literalType: 'boolean' } }
    }
    // A bare object-literal return (`return { a: 1 }`) re-parses as a *block*
    // statement if its braces lead the source, yielding `unsupported`. Unwrap
    // any parens, and when the returned expression is an object literal, wrap
    // the text in parens to force expression context so it parses as an
    // `object-literal` ParsedExpr (consumed by the Go object-memo lowering).
    let retExpr: ts.Expression = stmt.expression
    while (ts.isParenthesizedExpression(retExpr)) retExpr = retExpr.expression
    const valueText = getJS(retExpr)
    const value = parseExpression(
      ts.isObjectLiteralExpression(retExpr) ? `(${valueText})` : valueText,
    )
    if (value.kind === 'unsupported') {
      return null
    }
    return { kind: 'return', value }
  }

  // If statement: if (f === 'active') return !t.done
  if (ts.isIfStatement(stmt)) {
    const conditionText = getJS(stmt.expression)
    const condition = parseExpression(conditionText)
    if (condition.kind === 'unsupported' || condition.kind === 'object-literal') {
      return null
    }

    // Parse consequent (then branch)
    const consequent = parseIfBranch(stmt.thenStatement, sourceFile, getJS)
    if (consequent === null) {
      return null
    }

    // Parse alternate (else branch) if present
    let alternate: ParsedStatement[] | undefined
    if (stmt.elseStatement) {
      // else if -> recurse as if statement
      if (ts.isIfStatement(stmt.elseStatement)) {
        const elseIf = parseStatement(stmt.elseStatement, sourceFile, getJS)
        if (elseIf === null) {
          return null
        }
        alternate = [elseIf]
      } else {
        // else { ... }
        const elseBranch = parseIfBranch(stmt.elseStatement, sourceFile, getJS)
        if (elseBranch === null) {
          return null
        }
        alternate = elseBranch
      }
    }

    return { kind: 'if', condition, consequent, alternate }
  }

  // Unsupported statement (for, while, switch, etc.)
  return null
}

// =============================================================================
// Block → Expression Normalization (#2040)
// =============================================================================

/**
 * The actionable refusal reason for a block body that is not purely-functionally
 * expressible. Carried on the `unsupported` ParsedExpr so adapters surface it as
 * the BF101 message. A loop that mutates a local to accumulate a value is a fold
 * (already expressible via `.reduce`); a loop that does anything else, a `break`,
 * a re-assignment, or a side-effecting/I-O call is genuinely imperative and has
 * no value-position lowering.
 */
export const IMPERATIVE_BLOCK_REASON =
  'Block body cannot be normalized to a value expression. Only pure ' +
  '`const` bindings, value-producing `if` / early `return`, and a final ' +
  '`return` are supported. Imperative shapes (raw `for` / `while` loops, ' +
  '`break`, local re-assignment, side-effecting or I/O calls) are not. ' +
  'Rewrite an accumulation loop as `.reduce(...)`, or move the imperative ' +
  'body to a `/* @client */` value so it runs natively on the client.'

/**
 * Whether a statement sequence always reaches a `return` on every control-flow
 * path (so anything textually after it is dead). A bare `return` terminates; an
 * `if` terminates only when it has an `else` and both branches terminate. Used
 * by {@link foldBlockToExpr} to decide whether the statements following an `if`
 * belong to the fall-through (else) path.
 */
function statementsTerminate(stmts: ParsedStatement[]): boolean {
  for (const s of stmts) {
    if (s.kind === 'return') return true
    if (
      s.kind === 'if' &&
      s.alternate !== undefined &&
      statementsTerminate(s.consequent) &&
      statementsTerminate(s.alternate)
    ) {
      return true
    }
  }
  return false
}

/**
 * Refusal reason when inlining a `const` binding would capture a free variable
 * of its initializer under a nested callback parameter of the same name. The
 * let-inline substitution is not a hygienic (alpha-renaming) substitution, so
 * rather than silently miscompile the callback we refuse and adapters surface
 * BF101.
 */
export const CAPTURE_BLOCK_REASON =
  'Block body cannot be normalized: inlining a `const` binding would capture ' +
  'one of its free variables under a nested callback parameter of the same ' +
  'name (e.g. `const x = a; … list.map(a => a + x)`). Rename the inner ' +
  'parameter, or move the body to a `/* @client */` value so it runs natively ' +
  'on the client.'

/**
 * Refusal reason when a `const` initializer may have side effects (it contains
 * a function/method call) and the binding is NOT used exactly once on a single
 * runtime path. Let-inline substitutes the initializer at each use site, which
 * would drop the effect (zero uses) or duplicate it (multiple uses / a use
 * inside a callback that runs per element) — exactly the side-effecting shape
 * the fold must refuse rather than miscompile.
 */
export const IMPURE_INLINE_BLOCK_REASON =
  'Block body cannot be normalized: a `const` whose initializer may have side ' +
  'effects (a function or method call) is not used exactly once on every path, ' +
  'so inlining it would drop the effect on some path or duplicate it on ' +
  'another. Bind a pure value, use the binding exactly once unconditionally, ' +
  'or move the body to a `/* @client */` value so it runs natively on the client.'

/**
 * Options for {@link foldBlockToExpr}.
 */
export interface FoldBlockOptions {
  /**
   * Names of zero-argument calls that are idempotent reads with no observable
   * side effect — chiefly reactive getters (signal / memo accessors), which
   * return the same value each time within a render. Inlining such a read at
   * multiple sites is evaluation-count-neutral, so the fold may treat
   * `getter()` as pure. The caller (e.g. `jsx-to-ir`) supplies the set from its
   * analyzer-collected signal/memo names; callers without that context (the
   * plain `convertNode` callback path) omit it and every call stays "possibly
   * impure". A non-empty arg list or a member-call (`a.b()`) is never treated as
   * pure by this set.
   */
  pureCallNames?: ReadonlySet<string>
}

/**
 * Whether an expression is provably free of side effects, so it is safe to
 * inline at any number of use sites. Conservative: a function / method call is
 * possibly impure, EXCEPT a zero-arg call to a name in `pureCallNames` (an
 * idempotent reactive getter read). Member access is treated as pure, matching
 * `substituteDestructuredFields` and the rest of the compiler's expression
 * handling.
 */
function isPureInit(e: ParsedExpr, pureCallNames?: ReadonlySet<string>): boolean {
  const pure = (x: ParsedExpr) => isPureInit(x, pureCallNames)
  switch (e.kind) {
    case 'identifier':
    case 'literal':
    case 'regex':
      return true
    case 'member':
      return pure(e.object)
    case 'index-access':
      return pure(e.object) && pure(e.index)
    case 'binary':
    case 'logical':
      return pure(e.left) && pure(e.right)
    case 'unary':
      return pure(e.argument)
    case 'conditional':
      return pure(e.test) && pure(e.consequent) && pure(e.alternate)
    case 'template-literal':
      return e.parts.every(p => p.type !== 'expression' || pure(p.expr))
    case 'array-literal':
      return e.elements.every(pure)
    case 'object-literal':
      return e.properties.every(p => pure(p.kind === 'spread' ? p.expr : p.value))
    case 'call':
      // A zero-arg reactive getter read (`filter()`, `count()`) is idempotent;
      // any other call may be effectful or non-deterministic.
      return (
        e.callee.kind === 'identifier' &&
        e.args.length === 0 &&
        pureCallNames !== undefined &&
        pureCallNames.has(e.callee.name)
      )
    // A method call may be effectful; an arrow value can capture impurity;
    // `unsupported` is opaque. Treat all as possibly impure.
    case 'array-method':
    case 'arrow':
    case 'unsupported':
      return false
  }
}

/**
 * The `{ min, max }` number of times `name` is evaluated on a single runtime
 * path through `expr` — the minimum-cost path and the maximum-cost path. Used to
 * decide whether inlining a possibly-impure init is evaluation-count-preserving:
 * sound only when it is evaluated **exactly once on every path** (`min === 1 &&
 * max === 1`), so the substituted call neither drops nor duplicates its effect.
 *
 * Path semantics:
 *   - `conditional` evaluates the test then exactly one arm → test + the min/max
 *     of the two arms (a binding used in only one arm has `min` 0: it is skipped
 *     on the other path).
 *   - `logical` (`&&` / `||` / `??`) evaluates the left, then the right only on
 *     some paths (short-circuit) → the right contributes to `max` but not `min`.
 *   - a nested `arrow` body may run any number of times (a callback invoked per
 *     element / comparison, or never) → a use inside has `min` 0 and `max`
 *     `Infinity`, forcing an impure binding referenced from a callback to be
 *     refused.
 */
function usesPerPath(name: string, expr: ParsedExpr): { min: number; max: number } {
  const add = (a: { min: number; max: number }, b: { min: number; max: number }) => ({
    min: a.min + b.min,
    max: a.max + b.max,
  })
  const sum = (xs: ParsedExpr[]) => xs.reduce((acc, x) => add(acc, walk(x)), { min: 0, max: 0 })
  const walk = (e: ParsedExpr): { min: number; max: number } => {
    switch (e.kind) {
      case 'identifier':
        return e.name === name ? { min: 1, max: 1 } : { min: 0, max: 0 }
      case 'literal':
      case 'regex':
      case 'unsupported':
        return { min: 0, max: 0 }
      case 'member':
        return walk(e.object)
      case 'index-access':
        return add(walk(e.object), walk(e.index))
      case 'binary':
        return add(walk(e.left), walk(e.right))
      case 'logical': {
        // The right operand is only evaluated on some paths (short-circuit), so
        // it contributes to the max but never to the guaranteed min.
        const l = walk(e.left)
        const r = walk(e.right)
        return { min: l.min, max: l.max + r.max }
      }
      case 'unary':
        return walk(e.argument)
      case 'conditional': {
        const t = walk(e.test)
        const c = walk(e.consequent)
        const a = walk(e.alternate)
        return { min: t.min + Math.min(c.min, a.min), max: t.max + Math.max(c.max, a.max) }
      }
      case 'template-literal':
        return sum(e.parts.flatMap(p => (p.type === 'expression' ? [p.expr] : [])))
      case 'call':
        return add(walk(e.callee), sum(e.args))
      case 'array-literal':
        return sum(e.elements)
      case 'array-method':
        if (e.method === 'flat') {
          return add(walk(e.object), e.depthExpr ? walk(e.depthExpr) : { min: 0, max: 0 })
        }
        return add(walk(e.object), sum(e.args))
      case 'object-literal':
        return sum(e.properties.map(p => (p.kind === 'spread' ? p.expr : p.value)))
      case 'arrow':
        // A callback body may run any number of times (per element, or never).
        return walk(e.body).max > 0 ? { min: 0, max: Number.POSITIVE_INFINITY } : { min: 0, max: 0 }
    }
  }
  return walk(expr)
}

/** `{ callKind }` for an async or generator function, else nothing (see the `arrow` kind). */
function arrowCallKind(node: ts.ArrowFunction | ts.FunctionExpression): { callKind?: 'async' | 'generator' } {
  if (ts.isFunctionExpression(node) && node.asteriskToken) return { callKind: 'generator' }
  if (node.modifiers?.some(m => m.kind === ts.SyntaxKind.AsyncKeyword)) return { callKind: 'async' }
  return {}
}

/**
 * The value a call of `value` with no arguments evaluates to, when that is
 * just its body: a zero-param, synchronous, non-generator arrow whose body
 * is a pure value expression. Null otherwise (an async call returns a
 * Promise, a generator an iterator, and a body that mutates state, like
 * `++nextId`, must run where it is declared).
 */
export function zeroArgCallBody(value: ParsedExpr): ParsedExpr | null {
  if (value.kind !== 'arrow' || value.params.length !== 0 || value.callKind) return null
  return isSupportedValue(value.body).supported ? value.body : null
}

/** `name()` with no arguments, where `name` is not shadowed by an enclosing param. */
function isBareCallOf(e: Extract<ParsedExpr, { kind: 'call' }>, name: string, enclosing: ReadonlySet<string>): boolean {
  return e.args.length === 0 && e.callee.kind === 'identifier' && e.callee.name === name && !enclosing.has(name)
}

/**
 * Inline `name → value` everywhere it appears free in `expr` (the let-inline
 * step). Returns `null` if the substitution would capture a free variable of
 * `value` under a nested callback parameter of the same name — that shape is
 * unsound to inline non-hygienically, so the caller refuses with
 * {@link CAPTURE_BLOCK_REASON}. A nested arrow parameter that shadows `name`
 * leaves that inner reference untouched (it is the parameter, not the binding).
 * Mirrors the structural walk of `substituteDestructuredFields`; every
 * `ParsedExpr` kind is handled so a new kind surfaces as a compile error here.
 *
 * Exported for `computeSsrSeedPlan` (`ssr-seed-plan.ts`), which reuses this
 * SAME let-inline step to resolve a signal/memo initializer through
 * component-scope `const` locals sitting between it and the prop it reads
 * (`const mid = props.label; createSignal(mid ?? 'Default')`) — the
 * structural (never string-splicing) analogue of what `foldBlockToExpr`
 * already does for a block-bodied memo's own internal `const`s, and of what
 * the CSR client-JS emitter's `csrSubstitute` does over TS source text for
 * the compiled JS domain (#2685 review).
 */
export function inlineBinding(
  expr: ParsedExpr,
  name: string,
  value: ParsedExpr,
): ParsedExpr | null {
  // Free variables of `value` that an enclosing callback parameter could capture.
  const valueFree = new Set<string>()
  collectIdentifiers(value, valueFree)
  let captured = false
  // A zero-param arrow (`const isWide = () => props.mode === 'wide'`) called
  // with no arguments inlines as its body, so `isWide()` reads what the call
  // returns (#3562; `zeroArgCallBody` says which arrows qualify). Calling it
  // evaluates the body in the same scope the substitution resolves it in;
  // the capture check covers the body's free variables, which are `value`'s.
  const callBody = zeroArgCallBody(value)
  // Inlining here: does any enclosing param capture a free var of `value`?
  const capturesValueFree = (enclosing: ReadonlySet<string>): boolean => {
    for (const p of enclosing) {
      if (valueFree.has(p)) {
        captured = true
        return true
      }
    }
    return false
  }

  const walkCall = (e: Extract<ParsedExpr, { kind: 'call' }>, enclosing: ReadonlySet<string>): ParsedExpr => {
    if (callBody && isBareCallOf(e, name, enclosing)) return capturesValueFree(enclosing) ? e : callBody
    return { kind: 'call', callee: walk(e.callee, enclosing), args: e.args.map(a => walk(a, enclosing)), optional: e.optional }
  }

  const walk = (e: ParsedExpr, enclosing: ReadonlySet<string>): ParsedExpr => {
    switch (e.kind) {
      case 'identifier': {
        if (e.name !== name) return e
        // Shadowed by an enclosing callback param → this is the parameter, not
        // the binding; leave it.
        if (enclosing.has(e.name)) return e
        return capturesValueFree(enclosing) ? e : value
      }
      case 'call':
        return walkCall(e, enclosing)
      case 'member':
        return { kind: 'member', object: walk(e.object, enclosing), property: e.property, computed: e.computed, optional: e.optional }
      case 'index-access':
        return { kind: 'index-access', object: walk(e.object, enclosing), index: walk(e.index, enclosing), optional: e.optional }
      case 'binary':
        return { kind: 'binary', op: e.op, left: walk(e.left, enclosing), right: walk(e.right, enclosing) }
      case 'logical':
        return { kind: 'logical', op: e.op, left: walk(e.left, enclosing), right: walk(e.right, enclosing) }
      case 'unary':
        return { kind: 'unary', op: e.op, argument: walk(e.argument, enclosing) }
      case 'conditional':
        return { kind: 'conditional', test: walk(e.test, enclosing), consequent: walk(e.consequent, enclosing), alternate: walk(e.alternate, enclosing) }
      case 'template-literal':
        return {
          kind: 'template-literal',
          parts: e.parts.map(p =>
            p.type === 'expression' ? { type: 'expression', expr: walk(p.expr, enclosing) } : p,
          ),
        }
      case 'arrow': {
        const innerEnclosing = e.params.length === 0 ? enclosing : new Set([...enclosing, ...e.params])
        const rewrite = (child: ParsedExpr) => walk(child, innerEnclosing)
        // A capture confined to a default must not refuse an otherwise valid inline.
        return rewriteArrow(e, rewrite, init => {
          const previous = captured
          captured = false
          const result = rewrite(init)
          const safe = !captured
          captured = previous
          return safe ? result : init
        })
      }
      case 'array-literal':
        return { kind: 'array-literal', elements: e.elements.map(el => walk(el, enclosing)) }
      case 'array-method':
        if (e.method === 'flat') {
          return {
            kind: 'array-method',
            method: 'flat',
            object: walk(e.object, enclosing),
            args: [],
            flatDepth: e.flatDepth,
            ...(e.depthExpr ? { depthExpr: walk(e.depthExpr, enclosing) } : {}),
          }
        }
        return { kind: 'array-method', method: e.method, object: walk(e.object, enclosing), args: e.args.map(a => walk(a, enclosing)) }
      case 'object-literal':
        return {
          kind: 'object-literal',
          properties: e.properties.map(p =>
            p.kind === 'spread' ? { ...p, expr: walk(p.expr, enclosing) } : { ...p, value: walk(p.value, enclosing) },
          ),
          raw: e.raw,
        }
      case 'literal':
      case 'regex':
      case 'unsupported':
        return e
    }
  }

  const result = walk(expr, new Set())
  return captured ? null : result
}

/** Rewrite the executable parts of a function under its parameter bindings. */
export function rewriteArrow(
  arrow: Extract<ParsedExpr, { kind: 'arrow' }>,
  rewrite: (expr: ParsedExpr) => ParsedExpr,
  rewriteDefault = rewrite,
): Extract<ParsedExpr, { kind: 'arrow' }> {
  const body = rewrite(arrow.body)
  const defaults = arrow.defaults?.map(init => init && rewriteDefault(init))
  const sameDefaults = !defaults || defaults.every((init, i) => init === arrow.defaults?.[i])
  if (body === arrow.body && sameDefaults) return arrow
  return { ...arrow, body, ...(defaults && { defaults }) }
}

/**
 * `expr` rebuilt top-down: `replace` sees each node with the param names the
 * arrows enclosing it bind, and returns the node's replacement (not walked
 * further) or `null` to keep the node and walk its children. Every
 * `ParsedExpr` kind is handled, so a new kind surfaces as a compile error
 * here.
 */
export function mapParsedExpr(
  expr: ParsedExpr,
  replace: (e: ParsedExpr, enclosing: ReadonlySet<string>) => ParsedExpr | null,
  enclosing: ReadonlySet<string> = new Set(),
  defaults: 'rewrite' | 'preserve' = 'rewrite',
): ParsedExpr {
  const replaced = replace(expr, enclosing)
  if (replaced) return replaced
  const walk = (e: ParsedExpr): ParsedExpr => mapParsedExpr(e, replace, enclosing, defaults)
  switch (expr.kind) {
    case 'call':
      return { kind: 'call', callee: walk(expr.callee), args: expr.args.map(walk), optional: expr.optional }
    case 'member':
      return { ...expr, object: walk(expr.object) }
    case 'index-access':
      return { kind: 'index-access', object: walk(expr.object), index: walk(expr.index), optional: expr.optional }
    case 'binary':
      return { kind: 'binary', op: expr.op, left: walk(expr.left), right: walk(expr.right) }
    case 'logical':
      return { kind: 'logical', op: expr.op, left: walk(expr.left), right: walk(expr.right) }
    case 'unary':
      return { kind: 'unary', op: expr.op, argument: walk(expr.argument) }
    case 'conditional':
      return { kind: 'conditional', test: walk(expr.test), consequent: walk(expr.consequent), alternate: walk(expr.alternate) }
    case 'template-literal':
      return { kind: 'template-literal', parts: expr.parts.map(p => (p.type === 'expression' ? { type: 'expression', expr: walk(p.expr) } : p)) }
    case 'arrow': {
      const inner = expr.params.length === 0 ? enclosing : new Set([...enclosing, ...expr.params])
      const rewrite = (child: ParsedExpr) => mapParsedExpr(child, replace, inner, defaults)
      return rewriteArrow(expr, rewrite, defaults === 'preserve' ? init => init : rewrite)
    }
    case 'array-literal':
      return { kind: 'array-literal', elements: expr.elements.map(walk) }
    case 'array-method':
      if (expr.method === 'flat') {
        return { ...expr, object: walk(expr.object), ...(expr.depthExpr ? { depthExpr: walk(expr.depthExpr) } : {}) }
      }
      return { ...expr, object: walk(expr.object), args: expr.args.map(walk) }
    case 'object-literal':
      return {
        kind: 'object-literal',
        raw: expr.raw,
        properties: expr.properties.map(p => (p.kind === 'spread' ? { ...p, expr: walk(p.expr) } : { ...p, value: walk(p.value) })),
      }
    case 'identifier':
    case 'literal':
    case 'regex':
    case 'unsupported':
      return expr
  }
}

/**
 * Fold a value-producing block body — a {@link ParsedStatement} sequence of
 * `const` bindings, value-producing `if` / early `return`, and a terminal
 * `return` — into a single {@link ParsedExpr}, so block-bodied memos / derived /
 * callbacks flow through the same expression surface as expression-bodied ones
 * (#2040, carved from #2018 stage 5). This generalizes the per-idiom block-memo
 * recognizers (#1897 / #1945 / #2015) the same way the evaluator replaced the
 * `bf_sort` / `bf_reduce` catalogue: one normalization, no growing pattern list.
 *
 * Transformations:
 *   - `const x = <init>; …` → inline `x`'s init into the rest (let-inline).
 *   - `if (c) <then> [else <else>] …` → `c ? fold(then-path) : fold(else-path)`,
 *     where a branch that does not itself terminate continues into the
 *     statements following the `if` (the early-return idiom).
 *   - `return <v>` → `<v>`.
 *
 * The rest is folded first, leaving each binding as a free identifier, so its
 * use count can be measured before inlining. Inlining is refused (→ `ok: false`)
 * when it would be unsound:
 *   - a possibly-impure init (one containing a call) used zero or more than once
 *     on a path would drop or duplicate the side effect (a pure init is always
 *     safe to inline any number of times);
 *   - a substitution would capture a free variable of the init under a nested
 *     callback parameter of the same name (substitution is not hygienic).
 *
 * Returns `{ ok: false }` for a sequence that cannot produce a value on some
 * path (falls through with no `return`) — the genuinely-imperative residue that
 * {@link IMPERATIVE_BLOCK_REASON} describes. The input is assumed to be the
 * STRICT parse ({@link parseBlockBody}, not the tolerant variant): every source
 * statement is represented, so a `false` here reflects the real shape rather
 * than a silently-dropped statement.
 */
export function foldBlockToExpr(
  stmts: ParsedStatement[],
  opts?: FoldBlockOptions,
): { ok: true; expr: ParsedExpr } | { ok: false; reason: string } {
  if (stmts.length === 0) {
    return { ok: false, reason: IMPERATIVE_BLOCK_REASON }
  }
  const [head, ...rest] = stmts
  switch (head.kind) {
    case 'var-decl': {
      // Fold the remaining statements first, leaving `head.name` free so its use
      // count can drive the soundness check. Any earlier-binding references in
      // the rest are inlined by the enclosing `var-decl` frames; references to
      // `head.name` inside `head.init` cannot occur (a `const` can't read itself).
      const restFold = foldBlockToExpr(rest, opts)
      if (!restFold.ok) return restFold
      const uses = usesPerPath(head.name, restFold.expr)
      // A possibly-impure init is only safe to inline when it is evaluated
      // exactly once on EVERY path — same as the original block, which runs the
      // `const` initializer unconditionally once. `min !== 1` catches an effect
      // dropped on some path (unused, or used in only one ternary arm / a
      // short-circuited operand / a callback); `max !== 1` catches duplication.
      // A pure init is safe at any count (drop / duplicate is unobservable);
      // idempotent reactive getter reads in `pureCallNames` count as pure.
      if (!isPureInit(head.init, opts?.pureCallNames) && !(uses.min === 1 && uses.max === 1)) {
        return { ok: false, reason: IMPURE_INLINE_BLOCK_REASON }
      }
      const inlined = inlineBinding(restFold.expr, head.name, head.init)
      if (inlined === null) {
        return { ok: false, reason: CAPTURE_BLOCK_REASON }
      }
      return { ok: true, expr: inlined }
    }
    case 'return':
      return { ok: true, expr: head.value }
    case 'if': {
      // A branch that doesn't return falls through to the statements after the
      // `if` (early-return idiom). A branch that returns makes `rest` dead for
      // that path, so it is not appended. `rest` is intentionally duplicated
      // into both fall-through paths; because each path is a separate ternary
      // arm, a binding used once per arm is still evaluated at most once per
      // runtime path.
      const thenPath = statementsTerminate(head.consequent)
        ? head.consequent
        : [...head.consequent, ...rest]
      const elseBase = head.alternate ?? []
      const elsePath = statementsTerminate(elseBase)
        ? elseBase
        : [...elseBase, ...rest]
      const consequent = foldBlockToExpr(thenPath, opts)
      if (!consequent.ok) return consequent
      const alternate = foldBlockToExpr(elsePath, opts)
      if (!alternate.ok) return alternate
      return {
        ok: true,
        expr: {
          kind: 'conditional',
          test: head.condition,
          consequent: consequent.expr,
          alternate: alternate.expr,
        },
      }
    }
  }
}

/**
 * Rewrite a ternary whose arms are used in BOOLEAN context — e.g. the result of
 * folding a block-bodied filter predicate (`if (c) return A; return B` →
 * `c ? A : B`) — into an equivalent `&&` / `||` expression, so it flows through
 * the ordinary boolean-expression lowering instead of needing a dedicated
 * block-condition renderer per adapter (#2040). Boolean-literal arms collapse:
 *
 *   c ? true  : false  →  c
 *   c ? true  : f      →  c || f
 *   c ? t     : false  →  c && t
 *   c ? false : f      →  !c && f
 *   c ? t     : true   →  !c || t
 *   c ? t     : f      →  (c && t) || (!c && f)
 *
 * Arms are flattened recursively (an `else if` chain is a nested ternary); the
 * test is left as-is. Only valid where the consumer interprets the value as a
 * boolean (a filter predicate). Non-conditional input is returned unchanged.
 */
export function predicateTernaryToLogical(expr: ParsedExpr): ParsedExpr {
  if (expr.kind !== 'conditional') return expr
  const cond = expr.test
  const t = predicateTernaryToLogical(expr.consequent)
  const f = predicateTernaryToLogical(expr.alternate)
  const isTrue = (x: ParsedExpr) => x.kind === 'literal' && x.literalType === 'boolean' && x.value === true
  const isFalse = (x: ParsedExpr) => x.kind === 'literal' && x.literalType === 'boolean' && x.value === false
  const not = (x: ParsedExpr): ParsedExpr => ({ kind: 'unary', op: '!', argument: x })
  const and = (a: ParsedExpr, b: ParsedExpr): ParsedExpr => ({ kind: 'logical', op: '&&', left: a, right: b })
  const or = (a: ParsedExpr, b: ParsedExpr): ParsedExpr => ({ kind: 'logical', op: '||', left: a, right: b })
  if (isTrue(t) && isFalse(f)) return cond
  if (isTrue(t)) return or(cond, f)
  if (isFalse(f)) return and(cond, t)
  if (isFalse(t)) return and(not(cond), f)
  if (isTrue(f)) return or(not(cond), t)
  return or(and(cond, t), and(not(cond), f))
}

/**
 * Parse an if branch (then or else) into ParsedStatement array.
 */
function parseIfBranch(
  branch: ts.Statement,
  sourceFile: ts.SourceFile,
  getJS: (node: ts.Node) => string
): ParsedStatement[] | null {
  // Block: { ... }
  if (ts.isBlock(branch)) {
    return parseBlockBody(branch, sourceFile, getJS)
  }

  // Single statement (no braces): return !t.done
  const parsed = parseStatement(branch, sourceFile, getJS)
  if (parsed === null) {
    return null
  }
  return [parsed]
}

/** The receiver of a member / index read or a call, parenthesized when it binds looser. */
function receiverText(object: ParsedExpr, dotted: boolean): string {
  return groupLeadingBrace(parenthesize(printJs(object), receiverNeedsParens(object, dotted)))
}

/** Call arguments or array elements, comma-joined. */
function argsText(items: readonly ParsedExpr[]): string {
  return items.map(assignmentText).join(', ')
}

/**
 * A member read. A computed one (`arr[0]`, `obj['a-b']`) keeps its brackets:
 * numeric indices round-trip verbatim; string keys are quoted so `obj['key']`
 * doesn't degrade to `obj[key]` (a bare-identifier lookup with different
 * semantics).
 */
function memberText(expr: Extract<ParsedExpr, { kind: 'member' }>): string {
  if (!expr.computed) return `${receiverText(expr.object, true)}${expr.optional ? '?.' : '.'}${expr.property}`
  const key = /^-?\d+$/.test(expr.property) ? expr.property : JSON.stringify(expr.property)
  return `${receiverText(expr.object, false)}${expr.optional ? '?.' : ''}[${key}]`
}

// Escape cooked text so parsing restores its value and only expression parts interpolate.
function escapeTemplateText(value: string): string {
  return value.replace(/[\\`\x00-\x08\x0b-\x1f]|\$\{/g, match => {
    const code = match.charCodeAt(0)
    if (code < 32) return '\\x' + code.toString(16).padStart(2, '0')
    return '\\' + match
  })
}

function binaryText(expr: Extract<ParsedExpr, { kind: 'binary' | 'logical' }>): string {
  const left = parenthesize(printJs(expr.left), binaryOperandNeedsParens(expr, expr.left, 'left'))
  const right = parenthesize(printJs(expr.right), binaryOperandNeedsParens(expr, expr.right, 'right'))
  if (expr.op === ',') return `${left}, ${right}`
  return `${left} ${expr.op} ${right}`
}

function unaryText(expr: Extract<ParsedExpr, { kind: 'unary' }>): string {
  return `${expr.op}${parenthesize(printJs(expr.argument), unaryArgumentNeedsParens(expr.op, expr.argument))}`
}

function conditionalText(expr: Extract<ParsedExpr, { kind: 'conditional' }>): string {
  const test = parenthesize(printJs(expr.test), conditionalTestNeedsParens(expr.test))
  const consequent = parenthesize(printJs(expr.consequent), assignmentOperandNeedsParens(expr.consequent))
  const alternate = parenthesize(printJs(expr.alternate), assignmentOperandNeedsParens(expr.alternate))
  return `${test} ? ${consequent} : ${alternate}`
}

function arrowText(expr: Extract<ParsedExpr, { kind: 'arrow' }>): string {
  const list = expr.params.map((name, index) => {
    const init = expr.defaults?.[index]
    if (init) return `${name} = ${assignmentText(init)}`
    return expr.rest && index === expr.params.length - 1 ? `...${name}` : name
  })
  const body = printJs(expr.body)
  if (expr.callKind === 'generator') return `(function* (${list.join(', ')}) { return ${body} })`
  const params = list.length === 1 && !expr.defaults && !expr.rest ? list[0] : `(${list.join(', ')})`
  return `${expr.callKind === 'async' ? 'async ' : ''}${params} => ${groupLeadingBrace(parenthesize(body, arrowBodyNeedsParens(expr.body)))}`
}

function arrayMethodText(expr: Extract<ParsedExpr, { kind: 'array-method' }>): string {
  const object = receiverText(expr.object, true)
  if (expr.method !== 'flat') return `${object}.${expr.method}(${argsText(expr.args)})`
  // Preserve the normalised / dynamic depth: `'infinity'` → `Infinity`, `1`
  // is left implicit (`.flat()`), a dynamic depth prints its own expression,
  // so a `.flat(2)` / `.flat(Infinity)` / `.flat(depthProp)` source does not
  // print as `.flat()`.
  if (expr.depthExpr) return `${object}.flat(${printJs(expr.depthExpr)})`
  const d = expr.flatDepth
  const depthSrc = d === 'infinity' ? 'Infinity' : String(d)
  return `${object}.flat(${d === 1 ? '' : depthSrc})`
}

function objectPropertyText(property: ObjectLiteralProperty): string {
  if (property.kind === 'spread') return `...${assignmentText(property.expr)}`
  const { key, keyKind, value } = property
  const kind = keyKind ?? (isIdentifierName(key) ? 'identifier' : 'string')
  const sameName = kind === 'identifier' && value.kind === 'identifier' && value.name === key
  // `{ __proto__: v }` sets the prototype, `{ __proto__ }` and `{ ['__proto__']: v }` define an own
  // property: the spelling is the meaning, so it is kept by the `shorthand` flag, never derived.
  if (key === '__proto__') {
    if (property.shorthand) return sameName ? key : `["__proto__"]: ${assignmentText(value)}`
    return `${kind === 'string' ? JSON.stringify(key) : key}: ${assignmentText(value)}`
  }
  if (sameName) return key
  return `${kind === 'string' ? JSON.stringify(key) : key}: ${assignmentText(value)}`
}

/** Print JS source for downstream conversion. */
export function stringifyParsedExpr(expr: ParsedExpr): string {
  // Printed first, a leading `{` would open a block statement.
  return groupLeadingBrace(printJs(expr))
}

/** The public name `exprToString` still exports: the same printer as {@link stringifyParsedExpr}, so the two cannot print differently. */
export function exprToString(expr: ParsedExpr): string {
  return stringifyParsedExpr(expr)
}

/** {@link stringifyParsedExpr} for a sub-expression, which never starts a statement. */
function printJs(expr: ParsedExpr): string {
  switch (expr.kind) {
    case 'identifier':
      return expr.name
    case 'literal':
      if (expr.literalType === 'string') return JSON.stringify(expr.value)
      if (expr.literalType === 'null') return 'null'
      return String(expr.value)
    case 'call':
      return `${receiverText(expr.callee, false)}${expr.optional ? '?.' : ''}(${argsText(expr.args)})`
    case 'member':
      return memberText(expr)
    case 'index-access':
      return `${receiverText(expr.object, false)}${expr.optional ? '?.' : ''}[${printJs(expr.index)}]`
    case 'binary':
    case 'logical':
      return binaryText(expr)
    case 'unary':
      return unaryText(expr)
    case 'conditional':
      return conditionalText(expr)
    case 'template-literal':
      return '`' + expr.parts.map(p =>
        p.type === 'string' ? escapeTemplateText(p.value) : `\${${printJs(p.expr)}}`
      ).join('') + '`'
    case 'arrow':
      // Round-trip to valid JS for the CSR / Hono path and downstream
      // re-parsers. A higher-order callback (`.sort`/`.filter`/…) reaches here
      // as the arrow argument of a generic `call`.
      return arrowText(expr)
    case 'regex':
      return expr.raw
    case 'array-literal':
      return `[${argsText(expr.elements)}]`
    case 'array-method':
      return arrayMethodText(expr)
    case 'unsupported':
      return expr.raw
    case 'object-literal':
      return expr.properties.length ? `{ ${expr.properties.map(objectPropertyText).join(', ')} }` : '{}'
  }
}

/** An expression in an assignment-level position: an argument, an element, a property value. */
function assignmentText(item: ParsedExpr): string {
  return parenthesize(printJs(item), assignmentOperandNeedsParens(item))
}

/**
 * Rewrite every zero-arg `call` node whose callee is a bare identifier in
 * `names` into that identifier — `tag()` → `tag` — leaving everything else
 * untouched. Returns a new tree; the input is never mutated.
 *
 * Rationale: in an SSR seed/constructor context a signal/memo getter call
 * reads the already-computed SEEDED value, so `tag()` reduces to "the value
 * bound to `tag`". Materialising the call lets the runtime evaluator (which
 * refuses any non-builtin call, {@link toEvalNode}'s `evalBuiltinCalleeName`
 * gate) evaluate a predicate that reads sibling memos — e.g. a `.filter`
 * predicate `(p) => !tag() || p.tags.includes(tag())` — with the getter's
 * value supplied through the evaluator's `base_env` instead of an
 * unsupported call node. `names` is caller-supplied (typically the sibling
 * signals/memos seeded alongside the derived memo being lowered), so a call
 * to an unrelated function is left as a `call` node and still refused by the
 * evaluator's builtin gate if it reaches `serializeParsedExpr`.
 */
export function materializeGetterCalls(expr: ParsedExpr, names: ReadonlySet<string>): ParsedExpr {
  const rw = (e: ParsedExpr): ParsedExpr => materializeGetterCalls(e, names)
  switch (expr.kind) {
    case 'call':
      if (
        expr.args.length === 0 &&
        expr.callee.kind === 'identifier' &&
        names.has(expr.callee.name)
      ) {
        return { kind: 'identifier', name: expr.callee.name }
      }
      return { kind: 'call', callee: rw(expr.callee), args: expr.args.map(rw), optional: expr.optional }
    case 'binary':
      return { kind: 'binary', op: expr.op, left: rw(expr.left), right: rw(expr.right) }
    case 'logical':
      return { kind: 'logical', op: expr.op, left: rw(expr.left), right: rw(expr.right) }
    case 'unary':
      return { kind: 'unary', op: expr.op, argument: rw(expr.argument) }
    case 'conditional':
      return {
        kind: 'conditional',
        test: rw(expr.test),
        consequent: rw(expr.consequent),
        alternate: rw(expr.alternate),
      }
    case 'member':
      return { kind: 'member', object: rw(expr.object), property: expr.property, computed: expr.computed, optional: expr.optional }
    case 'index-access':
      return { kind: 'index-access', object: rw(expr.object), index: rw(expr.index), optional: expr.optional }
    case 'template-literal':
      return {
        kind: 'template-literal',
        parts: expr.parts.map(p => (p.type === 'string' ? p : { type: 'expression', expr: rw(p.expr) })),
      }
    case 'array-literal':
      return { kind: 'array-literal', elements: expr.elements.map(rw) }
    case 'array-method':
      // `flat`'s `args` is always `[]` (the depth is carried structurally in
      // `flatDepth` / `depthExpr`, not `args`) — still rewrite `object` (and
      // `depthExpr`, when dynamic), just skip the `args.map` that every
      // other method needs.
      if (expr.method === 'flat') {
        return { ...expr, object: rw(expr.object), ...(expr.depthExpr ? { depthExpr: rw(expr.depthExpr) } : {}) }
      }
      return { ...expr, object: rw(expr.object), args: expr.args.map(rw) }
    case 'object-literal':
      return {
        kind: 'object-literal',
        raw: expr.raw,
        properties: expr.properties.map(p => (p.kind === 'spread' ? { ...p, expr: rw(p.expr) } : { ...p, value: rw(p.value) })),
      }
    case 'arrow': {
      const visible = new Set(names)
      for (const param of expr.params) visible.delete(param)
      return rewriteArrow(expr, child => materializeGetterCalls(child, visible))
    }
    // Leaves / opaque shapes — nothing to rewrite.
    case 'identifier':
    case 'literal':
    case 'regex':
    case 'unsupported':
      return expr
  }
}

/**
 * Serialize a pure-expression `ParsedExpr` (a higher-order callback body) into
 * the minimal JSON the runtime evaluator consumes — the format pinned by the
 * `eval-vectors` golden cases and read by Go `eval.go` `EvalNode` / Perl
 * `Evaluator.pm` `evaluate`. Only the evaluator-recognized fields are emitted
 * per kind (a literal carries just `value`; `literalType` / `raw` are dropped —
 * the evaluator never reads them; `member.computed` is kept when set so a
 * computed member stays distinguishable), keeping the embedded body blob small
 * and stable.
 *
 * Returns `null` when the tree contains a shape outside the evaluator's surface
 * — a folded `higher-order` / `array-method`, an `arrow-fn`, an `unsupported`
 * node, an operator the evaluator doesn't implement, or a `call` whose callee
 * isn't an allowlisted builtin (`Math.*` / `String` / `Number` / `Boolean`) — so
 * the caller refuses the body (BF101 / `@client`) instead of emitting a blob the
 * evaluator would read as nil. The evaluator's support criterion is
 * purely-functional expressibility; this is its compile-time gate. (#2018)
 */
export function serializeParsedExpr(expr: ParsedExpr): string | null {
  const node = toEvalNode(expr)
  return node === null ? null : JSON.stringify(node)
}

/**
 * The free variables a higher-order callback body references — every bare
 * identifier in a value position, minus the callback's own `params`. The
 * adapter materializes each into the evaluator's `base_env` (mapping the JS name
 * to its SSR value). Walks exactly the value positions {@link serializeParsedExpr}
 * serializes (so it sees object-literal *values* and template-expression parts,
 * and skips member property names / object keys, which are not references).
 * Returns a sorted, de-duplicated list for stable emit. (#2018)
 */
export function freeVarsInBody(body: ParsedExpr, params: ReadonlySet<string>): string[] {
  const found = new Set<string>()
  // `bound` starts as the outer callback's own `params` and grows when the
  // walk descends into a nested `map`/`filter` callback arrow (#2094) — a
  // NESTED arrow's own params shadow the outer ones for its body only,
  // mirroring {@link freeIdentifiers}'s lexical scoping. Before #2094 a
  // serializable body never contained a nested arrow, so this parameter
  // didn't need to change per call; it does now.
  const visit = (e: ParsedExpr, bound: ReadonlySet<string>): void => {
    switch (e.kind) {
      case 'identifier':
        if (!bound.has(e.name)) found.add(e.name)
        return
      case 'binary':
      case 'logical':
        visit(e.left, bound)
        visit(e.right, bound)
        return
      case 'unary':
        visit(e.argument, bound)
        return
      case 'conditional':
        visit(e.test, bound)
        visit(e.consequent, bound)
        visit(e.alternate, bound)
        return
      case 'member':
        visit(e.object, bound)
        return
      case 'index-access':
        visit(e.object, bound)
        visit(e.index, bound)
        return
      case 'call':
        // A builtin callee (`String`/`Number`/`Boolean`, or `Math.<fn>`) is
        // resolved syntactically by the evaluator — its identifier is NOT a
        // captured free var. Visiting it would add `Math` / `String` to the
        // env, making the adapter emit an undefined `$Math` / `.Math` base_env
        // entry (Copilot review #2031). Skip the callee identifier in that
        // case; the arguments are still real references and are visited
        // (a nested `.map(cb)` / `.filter(cb)` callback call's `args[0]` is
        // the callback `arrow`, visited below with its own params bound).
        if (evalBuiltinCalleeName(e.callee) === null) visit(e.callee, bound)
        e.args.forEach((a) => visit(a, bound))
        return
      case 'template-literal':
        for (const p of e.parts) if (p.type === 'expression') visit(p.expr, bound)
        return
      case 'array-literal':
        e.elements.forEach((el) => visit(el, bound))
        return
      case 'object-literal':
        // Object *values* are references; keys are not. (Shorthand `{ x }`
        // carries the ref on its `value` identifier, which is visited here.)
        // A spread's source expression is likewise a reference.
        for (const p of e.properties) visit(p.kind === 'spread' ? p.expr : p.value, bound)
        return
      case 'array-method':
        // `.includes(x)` / `.join(sep?)` are serializable ({@link
        // toEvalNode}); their `object` (the receiver) and `args` (needle /
        // separator) are the value positions serialized, so visit both when
        // the tree reaches here with either method. A nested `.map`/`.filter`
        // reaches this walk as a `call` (above), not an `array-method` — see
        // {@link asCallbackMethodCall}. Every other `array-method` is
        // non-serializable and doesn't occur in a serializable body.
        if (e.method === 'includes' || e.method === 'join') {
          visit(e.object, bound)
          e.args.forEach((a) => visit(a, bound))
        }
        return
      // A nested callback arrow (the `.map`/`.filter` callback argument,
      // #2094): its own params shadow the outer bound set for its body only.
      case 'arrow': {
        const inner = e.params.length === 0 ? bound : new Set([...bound, ...e.params])
        visit(e.body, inner)
        return
      }
      // Non-serializable kinds don't occur in a serializable body
      // (serializeParsedExpr returns null for them); nothing to collect.
      case 'literal':
      case 'regex':
      case 'unsupported':
        return
    }
  }
  visit(body, params)
  return [...found].sort()
}

/**
 * `expr` with each free reference to a name in `renames` replaced by its
 * mapped name. An `arrow` param of the same name shadows the rename inside
 * its body; string literals, member property names and object-literal keys
 * are never touched, because they are not `identifier` nodes. Used to point a
 * `.filter()` predicate's captured enclosing names at loop-scoped aliases
 * before an adapter emits it, so target-language name mangling still applies
 * (#3402).
 */
export function renameFreeIdentifiers(expr: ParsedExpr, renames: ReadonlyMap<string, string>): ParsedExpr {
  if (renames.size === 0) return expr
  const walk = (value: unknown, active: ReadonlyMap<string, string>): unknown => {
    if (Array.isArray(value)) return value.map(v => walk(v, active))
    if (value === null || typeof value !== 'object') return value
    const node = value as { kind?: unknown } & Record<string, unknown>
    if (node.kind === 'identifier' && typeof node.name === 'string') {
      const renamed = active.get(node.name)
      return renamed === undefined ? node : { ...node, name: renamed }
    }
    let inner = active
    if (node.kind === 'arrow' && Array.isArray(node.params)) {
      const shadowed = new Map(active)
      for (const p of node.params as string[]) shadowed.delete(p)
      inner = shadowed
    }
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(node)) out[k] = walk(v, inner)
    return out
  }
  return walk(expr, renames) as ParsedExpr
}

/**
 * Every value-position identifier in `expr` NOT bound by an enclosing arrow's
 * own parameters — with proper lexical scoping: an arrow's params bind only
 * within that arrow's body, and nested arrows accumulate onto the enclosing
 * bound set. Unlike {@link freeVarsInBody} (which assumes a single flat param
 * set and never recurses into nested `arrow` nodes, since a serializable
 * evaluator body never contains one), this walks the full source-level tree —
 * including arrows — so a caller can ask "is this name free ANYWHERE in the
 * expression, honoring each arrow's own scope" rather than only within one
 * callback body.
 *
 * Walks the same value positions as {@link serializeParsedExpr} /
 * {@link freeVarsInBody}: call callee (skipped when it resolves to an
 * evaluator builtin — see {@link evalBuiltinCalleeName} — so `Math.floor(x)`
 * doesn't report `Math` as free) + args, binary/logical/unary operands,
 * conditional branches, a member's OBJECT only (the property name is not a
 * reference), an index-access's object + index, template-literal expression
 * parts, array-literal elements, array-method object + args, and an
 * object-literal's property VALUES (not keys). An `arrow` recurses into its
 * body with its own params added to the bound set.
 *
 * Returns `null` when the tree contains an `unsupported` node (or any other
 * shape this walk can't analyze) — the caller must fail safe rather than
 * assume nothing is free.
 */
export function freeIdentifiers(expr: ParsedExpr): Set<string> | null {
  const free = new Set<string>()

  function visit(e: ParsedExpr, bound: ReadonlySet<string>): boolean {
    switch (e.kind) {
      case 'literal':
      case 'regex':
        return true
      case 'identifier':
        // `undefined` parses as an `identifier` node (unlike `null`, which
        // is a `literal`) but is never a scope reference — every adapter
        // emitter already lowers it to `nil`/`none`/etc. Reporting it as
        // free wrongly opaques an otherwise-derivable expression (#2260:
        // `props.pressed !== undefined` in `computeSsrSeedPlan`'s
        // `classify()`, whose `baseScope` has no `undefined` entry).
        if (e.name !== 'undefined' && !bound.has(e.name)) free.add(e.name)
        return true
      case 'call': {
        const isBuiltinCallee = evalBuiltinCalleeName(e.callee) !== null
        if (!isBuiltinCallee && !visit(e.callee, bound)) return false
        for (const a of e.args) if (!visit(a, bound)) return false
        return true
      }
      case 'member':
        return visit(e.object, bound)
      case 'index-access':
        return visit(e.object, bound) && visit(e.index, bound)
      case 'binary':
      case 'logical':
        return visit(e.left, bound) && visit(e.right, bound)
      case 'unary':
        return visit(e.argument, bound)
      case 'conditional':
        return visit(e.test, bound) && visit(e.consequent, bound) && visit(e.alternate, bound)
      case 'template-literal':
        for (const p of e.parts) {
          if (p.type === 'expression' && !visit(p.expr, bound)) return false
        }
        return true
      case 'array-literal':
        for (const el of e.elements) if (!visit(el, bound)) return false
        return true
      case 'array-method':
        if (!visit(e.object, bound)) return false
        for (const a of e.args) if (!visit(a, bound)) return false
        if (e.method === 'flat' && e.depthExpr && !visit(e.depthExpr, bound)) return false
        return true
      case 'object-literal':
        for (const p of e.properties) if (!visit(p.kind === 'spread' ? p.expr : p.value, bound)) return false
        return true
      case 'arrow': {
        const inner = new Set(bound)
        for (const p of e.params) inner.add(p)
        return visit(e.body, inner)
      }
      case 'unsupported':
        return false
    }
  }

  return visit(expr, new Set()) ? free : null
}

// Operators the evaluator implements (Go `eval.go` evalBinary / evalUnary, Perl
// `Evaluator.pm` _binary / _unary). An op outside these sets — loose `==`,
// `instanceof`, `**`, bitwise/shift, or assignment — is
// refused so the body falls back to BF101 rather than serializing an op the
// evaluator would silently mis-handle.
const EVAL_BINARY_OPS: ReadonlySet<string> = new Set([
  '+', '-', '*', '/', '%', '<', '<=', '>', '>=', '===', '!==',
])
const EVAL_UNARY_OPS: ReadonlySet<string> = new Set(['!', '-', '+'])

// The only call shapes the evaluator executes (Go `eval.go` evalBuiltinName /
// evalCallBuiltin, Perl `Evaluator.pm` _call_builtin): a bare `String` / `Number`
// / `Boolean`, or a NON-computed `Math.<fn>` for a fixed `<fn>` set. Any other
// callee — a bare function (`foo(x)`), a method (`x.bar(...)`), or a *computed*
// builtin (`Math['max']`, which the evaluator rejects) — evaluates to nil at
// runtime, so the gate refuses it at compile time instead (BF101 / `@client`).
const EVAL_BUILTIN_IDENTS: ReadonlySet<string> = new Set(['String', 'Number', 'Boolean'])
const EVAL_MATH_METHODS: ReadonlySet<string> = new Set([
  'max', 'min', 'abs', 'floor', 'ceil', 'round',
])

/** The allowlisted builtin name a call callee resolves to (`Math.max` / `String`), or null. */
function evalBuiltinCalleeName(callee: ParsedExpr): string | null {
  if (callee.kind === 'identifier') {
    return EVAL_BUILTIN_IDENTS.has(callee.name) ? callee.name : null
  }
  if (
    callee.kind === 'member' &&
    !callee.computed &&
    callee.object.kind === 'identifier' &&
    callee.object.name === 'Math' &&
    EVAL_MATH_METHODS.has(callee.property)
  ) {
    return `Math.${callee.property}`
  }
  return null
}

/**
 * Whether `expr` calls something a DSL predicate emitter has no lowering for:
 * a call that is neither an evaluator builtin (`String(x)`, `Math.abs(x)`), a
 * zero-arg signal getter (`limit()`), nor a higher-order callback method. A
 * filter emitter lowers such a call to a read of its callee
 * (`x.localeCompare('m')` → `x.localeCompare`, `isOk(x)` → `isOk`), so the
 * native predicate fallback must not take it (#3477).
 */
export function hasOpaqueCall(expr: ParsedExpr): boolean {
  let found = false
  const visit = (node: unknown): void => {
    if (found || node === null || typeof node !== 'object') return
    if (Array.isArray(node)) {
      node.forEach(visit)
      return
    }
    const e = node as ParsedExpr
    if (e.kind === 'call') {
      const cb = asCallbackMethodCall(e)
      if (cb) {
        visit(cb.object)
        visit(cb.arrow.body)
        cb.args.forEach(visit)
        return
      }
      const getter = e.callee.kind === 'identifier' && e.args.length === 0
      if (!getter && evalBuiltinCalleeName(e.callee) === null) {
        found = true
        return
      }
      e.args.forEach(visit)
      return
    }
    if (e.kind === 'arrow') return visit(e.body)
    for (const value of Object.values(e)) visit(value)
  }
  visit(expr)
  return found
}

/**
 * Whether a callback nested anywhere in `expr` reads a param past the one a
 * native form binds (`row.filter((x, i) => i > 0)`): Ruby blocks and Perl
 * `grep` bind the element only, while the runtime evaluator also binds a
 * nested `.map` / `.filter` index (`CallbackScope`). A predicate that does
 * must not take a native form.
 */
export function readsNestedCallbackIndex(expr: ParsedExpr): boolean {
  let found = false
  const visit = (node: unknown): void => {
    if (found || node === null || typeof node !== 'object') return
    if (Array.isArray(node)) {
      node.forEach(visit)
      return
    }
    const cb = (node as ParsedExpr).kind === 'call' ? asCallbackMethodCall(node as ParsedExpr) : null
    if (cb && unboundCallbackParamRead(cb.method, cb.arrow) !== null) {
      found = true
      return
    }
    const e = node as ParsedExpr
    if (e.kind === 'arrow') return visit(e.body)
    for (const value of Object.values(node)) visit(value)
  }
  visit(expr)
  return found
}

/** Build the evaluator's minimal node object, or null for an out-of-surface kind. */
/**
 * A literal's evaluator node. JSON has no `NaN` / `Infinity` (the
 * nil-reading rewrite's `x ?? NaN`, #3824 step 4): such a literal travels as
 * the builtin `Number('NaN')`.
 */
function literalEvalNode(value: string | number | boolean | null): Record<string, unknown> {
  if (typeof value === 'number' && !Number.isFinite(value)) {
    return { kind: 'call', callee: { kind: 'identifier', name: 'Number' }, args: [{ kind: 'literal', value: String(value) }] }
  }
  return { kind: 'literal', value }
}

function toEvalNode(e: ParsedExpr): Record<string, unknown> | null {
  switch (e.kind) {
    case 'literal':
      return literalEvalNode(e.value)
    case 'identifier':
      return { kind: 'identifier', name: e.name }
    case 'binary': {
      if (!EVAL_BINARY_OPS.has(e.op)) return null
      const left = toEvalNode(e.left)
      const right = toEvalNode(e.right)
      return left && right ? { kind: 'binary', op: e.op, left, right } : null
    }
    case 'logical': {
      // `op` is the fixed `&&` | `||` | `??` union — all evaluator-supported.
      const left = toEvalNode(e.left)
      const right = toEvalNode(e.right)
      return left && right ? { kind: 'logical', op: e.op, left, right } : null
    }
    case 'unary': {
      if (!EVAL_UNARY_OPS.has(e.op)) return null
      const argument = toEvalNode(e.argument)
      return argument ? { kind: 'unary', op: e.op, argument } : null
    }
    case 'conditional': {
      const test = toEvalNode(e.test)
      const consequent = toEvalNode(e.consequent)
      const alternate = toEvalNode(e.alternate)
      return test && consequent && alternate
        ? { kind: 'conditional', test, consequent, alternate }
        : null
    }
    case 'member': {
      const object = toEvalNode(e.object)
      if (!object) return null
      // Carry `computed` only when set (absent reads as `false`): the evaluator
      // reads it to reject a computed builtin (`Math['max']`), so preserving it
      // keeps a computed member distinguishable from a plain `.prop` access. (A
      // computed builtin *call* is already refused by the callee gate above.)
      const node: Record<string, unknown> = { kind: 'member', object, property: e.property }
      if (e.computed) node.computed = true
      return node
    }
    case 'index-access': {
      const object = toEvalNode(e.object)
      const index = toEvalNode(e.index)
      return object && index ? { kind: 'index-access', object, index } : null
    }
    case 'call': {
      // A nested `.map(cb)` / `.filter(cb)` callback call (#2094) — the
      // SAME recognition `callbackMethod()` dispatch uses. Only these two
      // widen into the evaluator's surface: they are order-preserving,
      // per-element, and produce a bounded result, so the pure gate can
      // still reason about them structurally. `sort` / `reduce` /
      // `reduceRight` / `flat` / `flatMap` / `every` / `some` / `find*`
      // nested INSIDE an eval body stay refused — `asCallbackMethodCall`
      // recognizes them too, but they fall through to the generic
      // non-builtin-callee refusal below because `cb.method` doesn't match
      // either case here.
      const cb = asCallbackMethodCall(e)
      if (cb && (cb.method === 'map' || cb.method === 'filter')) {
        const object = toEvalNode(cb.object)
        if (!object) return null
        const body = toEvalNode(cb.arrow.body)
        if (!body) return null
        // `cb.arrow.params` is always plain identifier names (the `ParsedExpr`
        // `arrow` variant only carries destructure-rewritten / plain params —
        // an array-binding-pattern param stays `unsupported` upstream and
        // never reaches here). 1- and 2-param arrows are both supported for
        // `map`/`filter` (element, and index when declared); the Go/eval-cases
        // reference pins the 2-param contract.
        //
        // Re-serialized in the SAME `call` / `member` / `arrow` shape
        // `asCallbackMethodCall` recognizes — NOT a bespoke wrapper — because
        // the `eval-vectors.json` golden corpus carries the genuine
        // `ParsedExpr` `parseExpression` produces (unfiltered by
        // `toEvalNode`; see `eval-generate.ts`), which is exactly this
        // shape. Using the same shape here means the compiled-template
        // embedded body and the golden-vector corpus reach the evaluator in
        // one encoding, so a single `EvalNode`/`evaluate` recognition path
        // (Go `eval.go`, `eval-reference.ts`) covers both.
        return {
          kind: 'call',
          callee: { kind: 'member', object, property: cb.method, computed: false },
          args: [{ kind: 'arrow', params: cb.arrow.params, body }],
        }
      }
      // The evaluator executes only the builtin allowlist; a non-builtin callee
      // would evaluate to nil at runtime, so refuse it here (the purity gate).
      if (evalBuiltinCalleeName(e.callee) === null) return null
      const callee = toEvalNode(e.callee)
      if (!callee) return null
      const args: Record<string, unknown>[] = []
      for (const a of e.args) {
        const c = toEvalNode(a)
        if (!c) return null
        args.push(c)
      }
      return { kind: 'call', callee, args }
    }
    case 'template-literal': {
      const parts: Record<string, unknown>[] = []
      for (const p of e.parts) {
        if (p.type === 'string') {
          parts.push({ type: 'string', value: p.value })
        } else {
          const expr = toEvalNode(p.expr)
          if (!expr) return null
          parts.push({ type: 'expression', expr })
        }
      }
      return { kind: 'template-literal', parts }
    }
    case 'array-literal': {
      const elements: Record<string, unknown>[] = []
      for (const el of e.elements) {
        const c = toEvalNode(el)
        if (!c) return null
        elements.push(c)
      }
      return { kind: 'array-literal', elements }
    }
    case 'object-literal': {
      // Each entry carries its own `kind` tag (`prop` | `spread`) — the SAME
      // discriminant `ObjectLiteralProperty` uses — so every backend
      // evaluator (Go `eval.go`, Perl `Evaluator.pm`, Python, Ruby, PHP,
      // Rust) decodes this exactly like the raw `ParsedExpr` shape the
      // `eval-vectors.json` golden corpus carries (#2696 Step 2): a `prop`
      // sets one key; a `spread` evaluates its `expr` and shallow-merges the
      // result's own keys (later entries win; a null/undefined/non-object
      // spread source is a no-op).
      const properties: Record<string, unknown>[] = []
      for (const p of e.properties) {
        if (p.kind === 'spread') {
          const spreadExpr = toEvalNode(p.expr)
          if (!spreadExpr) return null
          properties.push({ kind: 'spread', expr: spreadExpr })
          continue
        }
        const value = toEvalNode(p.value)
        if (!value) return null
        properties.push({ kind: 'prop', key: p.key, value })
      }
      return { kind: 'object-literal', properties }
    }
    case 'array-method': {
      // `.includes(x)` is one `array-method` the evaluator executes
      // (Go `eval.go` / Perl `Evaluator.pm`, includes support): the
      // receiver-type dispatch (array SameValueZero membership vs string
      // substring) happens at evaluator runtime, same as the SSR template
      // lowering's `bf_includes` / `$bf->includes`.
      if (e.method === 'includes' && e.args.length === 1) {
        const object = toEvalNode(e.object)
        const arg = toEvalNode(e.args[0])
        return object && arg ? { kind: 'array-method', method: 'includes', object, args: [arg] } : null
      }
      // `.join(sep?)` (#2094) — 0 or 1 serializable separator arg. Lets a
      // nested `.map`/`.filter` chain feed straight into `.join(' ')` inside
      // an eval body (the #1938 blog-showcase shape:
      // `p.tags.map(t => '#' + t)` is joined by the OUTER `.join`, which is
      // already the caller-visible template expression, not inside the eval
      // body — this arm is for a `.join` that itself appears NESTED inside
      // an eval body, e.g. a `.map(p => p.tags.join(','))` projection).
      if (e.method === 'join' && e.args.length <= 1) {
        const object = toEvalNode(e.object)
        if (!object) return null
        if (e.args.length === 0) return { kind: 'array-method', method: 'join', object, args: [] }
        const sep = toEvalNode(e.args[0])
        return sep ? { kind: 'array-method', method: 'join', object, args: [sep] } : null
      }
      // Every other `array-method` (`slice`, `flat`, `flatMap` [handled as
      // its own `call` shape when it has an arrow, so not reached here],
      // …) is outside the evaluator's surface and refuses.
      return null
    }
    // Outside the evaluator's pure-expression surface — refuse so the caller
    // falls back to BF101 / `@client`. A nested `arrow` (a callback inside the
    // body) is refused here, keeping the evaluator non-recursive.
    case 'arrow':
    case 'regex':
    case 'unsupported':
      return null
  }
}

/**
 * Extract the textual identifier path from a parsed expression's
 * callee — `{kind:'identifier', name:'String'}` → `"String"`,
 * `{kind:'member', object:{kind:'identifier', name:'JSON'},
 * property:'stringify'}` → `"JSON.stringify"`. Returns `null` for
 * any other callee shape (call result, computed member, etc.) so
 * adapter `templatePrimitives` registries can match identifier
 * paths exclusively (#1187 R1).
 */
export function identifierPath(callee: ParsedExpr): string | null {
  if (callee.kind === 'identifier') return callee.name
  if (callee.kind === 'member' && !callee.computed) {
    const head = identifierPath(callee.object)
    return head ? `${head}.${callee.property}` : null
  }
  return null
}

// In an unbroken chain, a lowered receiver guard short-circuits every later hop.
// Parentheses end the chain and let a source conditional serve as the receiver.
function continueOptionalChain(
  node: ts.PropertyAccessExpression | ts.ElementAccessExpression | ts.CallExpression,
  raw: string,
  apply: (receiver: ParsedExpr) => ParsedExpr,
): ParsedExpr {
  const receiver = convertNode(node.expression, raw, true)
  if (!ts.isOptionalChain(node) || ts.isParenthesizedExpression(node.expression)) return apply(receiver)
  function continueGuard(expr: ParsedExpr): ParsedExpr {
    return expr.kind === 'conditional'
      ? { ...expr, alternate: continueGuard(expr.alternate) }
      : apply(expr)
  }
  return continueGuard(receiver)
}

function convertElementAccess(node: ts.ElementAccessExpression, raw: string, object: ParsedExpr): ParsedExpr {
  const argNode = node.argumentExpression
  // `argumentExpression` is non-optional in the TS types but CAN be
  // undefined on an AST recovered from incomplete source (`arr[`). Guard
  // so a half-typed expression surfaces a recoverable BF101 instead of
  // throwing inside `ts.isNumericLiteral(undefined)`.
  if (!argNode) {
    return { kind: 'unsupported', raw, reason: 'Element access with no index expression' }
  }
  // For simple number/string access, store as property
  if (ts.isNumericLiteral(argNode)) {
    return { kind: 'member', object, property: argNode.text, computed: true, optional: !!node.questionDotToken }
  }
  // A no-substitution template literal key (`` obj[`key`] ``) is the
  // same static key as `obj['key']` — fold both so every adapter sees
  // one shape (#3763).
  if (ts.isStringLiteralLike(argNode)) {
    return { kind: 'member', object, property: argNode.text, computed: true, optional: !!node.questionDotToken }
  }
  // Variable / expression index (`selected()[index]`, `rows[i + 1]`):
  // carry the index as its own ParsedExpr so the adapter can lower it
  // (the literal forms above fold into a static property path; this
  // one can't). #1897 (data-table).
  const index = convertNode(argNode, raw, true)
  if (index.kind === 'unsupported' || index.kind === 'object-literal') return unsupportedIndex(index, raw)
  return { kind: 'index-access', object, index, optional: !!node.questionDotToken }
}

function convertMemberCall(node: ts.CallExpression, raw: string, callee: ParsedExpr, args: ParsedExpr[]): ParsedExpr {
  // `recv?.method(args)` is `undefined` when `recv` is nullish (#3435).
  // The lowerings below (an `array-method` node above all) model a plain
  // call, so the optional hop becomes an explicit guard every adapter
  // already lowers: `recv === null || recv === undefined ? undefined :
  // recv.method(args)`. Strict comparisons: several backends compare a
  // loose `== null` as falsy-equal, which would swallow a present `0`.
  if (isOptionalMember(callee)) {
    return {
      kind: 'conditional',
      test: {
        kind: 'logical',
        op: '||',
        left: { kind: 'binary', op: '===', left: callee.object, right: { kind: 'literal', value: null, literalType: 'null' } },
        right: { kind: 'binary', op: '===', left: callee.object, right: { kind: 'identifier', name: 'undefined' } },
      },
      consequent: { kind: 'identifier', name: 'undefined' },
      alternate: convertCallExpression(node, raw, { ...callee, optional: false }, args),
    }
  }
  return convertCallExpression(node, raw, callee, args)
}

/** A call expression `node` with its converted `callee` and `args` (see `convertNode`). */
function convertCallExpression(node: ts.CallExpression, raw: string, callee: ParsedExpr, args: ParsedExpr[]): ParsedExpr {

  // Higher-order callback methods (`.filter`/`.find`/`.every`/`.some`/
  // `.sort`/`.reduce`/`.flatMap`/…) are NOT folded here (#2018 P5): they
  // flow through as a generic `call` whose argument is a generic `arrow`,
  // and the adapter recognises the callback shape at dispatch and serializes
  // the arrow body to the runtime evaluator. The one exception is the
  // non-arrow `.filter(Boolean)` callable: synthesise the equivalent
  // identity arrow `_ => _` so it flows through the same callback lowering
  // (the adapter keeps a dedicated truthiness fallback for the identity body).
  if (
    callee.kind === 'member' &&
    !callee.computed &&
    callee.property === 'filter' &&
    args.length === 1 &&
    args[0].kind === 'identifier' &&
    args[0].name === 'Boolean'
  ) {
    return {
      kind: 'call',
      optional: false,
      callee,
      args: [{ kind: 'arrow', params: ['_'], body: { kind: 'identifier', name: '_' } }],
    }
  }

  // Non-higher-order array methods (#1443). Lifting these into an
  // `array-method` IR node — instead of detecting at each adapter's
  // `call()` emitter — keeps the abstraction at the IR layer where
  // it belongs: an array supports `.join`, and the per-target
  // lowering is the adapter's choice. Adding `.concat` / `.slice` /
  // etc. later means widening the IR discriminator, not adding more
  // branches to every adapter's call dispatch.
  if (callee.kind === 'member' && !callee.computed) {
    // `.join()` / `.join(sep)` — JS defaults the separator to `,` when
    // omitted and ignores any extra arguments. Accept every arity; the
    // adapters supply the default separator and read only `args[0]`.
    if (callee.property === 'join') {
      return { kind: 'array-method', method: 'join', object: callee.object, args }
    }
    // `.includes(x)` — shared between `Array.prototype.includes` and
    // `String.prototype.includes`. The parser can't tell the receiver
    // type without TS inference, so both shapes lower through the
    // same IR node and each adapter dispatches at the runtime level
    // (`bf_includes` on Go uses `reflect.Kind()`; `$bf->includes`
    // on Mojo uses `ref()`). See #1448 Tier A.
    if (callee.property === 'includes' && args.length === 1) {
      return { kind: 'array-method', method: 'includes', object: callee.object, args }
    }
    // `.indexOf(x)` / `.lastIndexOf(x)` — value-equality search,
    // both adapters dispatch through a runtime helper that walks
    // the slice (forward / backward) and compares with `DeepEqual`
    // (Go) / `eq` (Perl). The existing `bf_find_index` (Go)
    // operates on struct-field equality and stays — see the
    // higher-order `.find` lowering. See #1448 Tier A.
    if ((callee.property === 'indexOf' || callee.property === 'lastIndexOf') && args.length === 1) {
      return { kind: 'array-method', method: callee.property, object: callee.object, args }
    }
    // `.at(i)` — negative-index support (`.at(-1)` is the last
    // element). Go has `bf_at` registered already (see runtime
    // FuncMap); Mojo's `bf->at` wraps the same arithmetic.
    // See #1448 Tier A.
    // `.at(i)` — JS ignores any argument past the first, and `.at()`
    // with no argument is `.at(0)` (the first element). Accept every
    // arity; the adapters read `args[0]` (defaulting the index to 0).
    if (callee.property === 'at') {
      return { kind: 'array-method', method: 'at', object: callee.object, args }
    }
    // `.concat()` / `.concat(other)` — `.concat()` returns a shallow
    // copy (indistinguishable from the receiver in an SSR snapshot),
    // and `.concat(other)` merges the two arrays. Go uses `bf_concat`
    // (reflect-based append into `[]any`); Mojo uses `bf->concat`
    // (Perl list builder). The VARIADIC form (`.concat(a, b, …)`) is
    // not lowered yet — it's refused by the guard below rather than
    // silently dropping the extra arrays.
    if (callee.property === 'concat' && args.length <= 1) {
      return { kind: 'array-method', method: 'concat', object: callee.object, args }
    }
    // `.slice()` / `.slice(start)` / `.slice(start, end)` — route
    // through `bf_slice` (Go) / `bf->slice` (Mojo). A missing `start`
    // defaults to 0 (full copy), a missing / undef `end` means "to
    // length", and JS ignores any third+ argument. Accept every arity;
    // the adapters read only `args[0]` / `args[1]`.
    if (callee.property === 'slice') {
      return { kind: 'array-method', method: 'slice', object: callee.object, args }
    }
    // `.reverse()` and `.toReversed()` — both zero-arg shapes
    // share the runtime lowering. SSR templates render a snapshot
    // of state, so JS's mutate-and-return-receiver (`reverse`)
    // vs return-new-array (`toReversed`) distinction has no
    // template-level meaning; both produce a new reversed array.
    // JS takes no argument and ignores any that are passed.
    if (callee.property === 'reverse' || callee.property === 'toReversed') {
      return { kind: 'array-method', method: callee.property, object: callee.object, args }
    }
    // `.flat(depth?)` — flatten nested arrays `depth` levels deep
    // (default 1). The depth is validated to a literal and normalised
    // into a structured `FlatDepth` here: `Infinity` becomes the
    // full-depth form, a 0 / negative JS depth normalises to 0 ("no
    // flatten" → shallow copy), and a fractional literal truncates
    // toward zero (JS ToIntegerOrInfinity). A NON-literal depth can't be
    // resolved at template time, so it refuses with BF101 rather than
    // emitting a broken helper call. Go uses `bf_flat`; Mojo uses
    // `bf->flat`. See #1448 Tier C.
    if (callee.property === 'flat') {
      const depthNode = node.arguments[0]
      let flatDepth: FlatDepth
      let depthExpr: ParsedExpr | undefined
      if (depthNode === undefined) {
        flatDepth = 1
      } else if (ts.isIdentifier(depthNode) && depthNode.text === 'Infinity') {
        flatDepth = 'infinity'
      } else {
        let n: number | undefined
        if (ts.isNumericLiteral(depthNode)) {
          n = Number(depthNode.text)
        } else if (
          ts.isPrefixUnaryExpression(depthNode) &&
          depthNode.operator === ts.SyntaxKind.MinusToken &&
          ts.isNumericLiteral(depthNode.operand)
        ) {
          n = -Number(depthNode.operand.text)
        }
        if (n === undefined || Number.isNaN(n)) {
          // Not a literal — try a DYNAMIC depth: an expression that
          // itself resolves to a supported `ParsedExpr` (a numeric prop,
          // signal read, arithmetic, …) can be lowered through a runtime
          // helper that coerces it at render time (JS
          // `ToIntegerOrInfinity`; see the `depthExpr` doc on the
          // `array-method`/`flat` type). Still refuse with BF101 when
          // the depth expression itself is outside the supported
          // surface — the depth must be *expressible*, even if not
          // known until render time.
          const parsedDepth = convertNode(depthNode, raw, true)
          if (checkSupport(parsedDepth, 'rendered', []).supported) {
            depthExpr = parsedDepth
            flatDepth = 1 // unused placeholder — consumers must check `depthExpr` first
          } else {
            return {
              kind: 'unsupported',
              raw,
              reason: `\`.flat(depth)\` needs a literal integer, \`Infinity\`, or a supported dynamic depth expression — this depth can't be resolved. Use a literal depth, a supported expression (prop/signal/arithmetic), or pre-compute the value before the template.`,
            }
          }
        } else {
          const truncated = Math.trunc(n)
          flatDepth = truncated < 0 ? 0 : truncated
        }
      }
      return depthExpr !== undefined
        ? { kind: 'array-method', method: 'flat', object: callee.object, args: [], flatDepth, depthExpr }
        : { kind: 'array-method', method: 'flat', object: callee.object, args: [], flatDepth }
    }
    // `.toLowerCase()` — string-only (the IR carries a value-builtin
    // tag, not a receiver-type discriminator, so the `array-method`
    // label is a misnomer for string methods but the mechanical
    // pipeline matches). Go uses the existing `bf_lower` helper;
    // Mojo uses Perl's native `lc`. See #1448 Tier A.
    if (callee.property === 'toLowerCase') {
      return { kind: 'array-method', method: 'toLowerCase', object: callee.object, args }
    }
    // `.toUpperCase()` — Go uses the existing `bf_upper` helper;
    // Mojo uses Perl's native `uc`.
    if (callee.property === 'toUpperCase') {
      return { kind: 'array-method', method: 'toUpperCase', object: callee.object, args }
    }
    // `.trim()` — Go uses the existing `bf_trim` helper; Mojo uses
    // a new `bf->trim` method that mirrors JS's "strip leading +
    // trailing whitespace" semantic via a Perl regex.
    if (callee.property === 'trim') {
      return { kind: 'array-method', method: 'trim', object: callee.object, args }
    }
    // `.trimStart()` / `.trimEnd()` — the one-sided siblings of
    // `.trim()` (#2183 follow-up). No array equivalent exists, so
    // there's no receiver-type ambiguity to resolve (unlike `.slice`);
    // each is a dedicated `array-method` variant (matching the
    // `padStart`/`padEnd` precedent — separate members, not a shared
    // member with a `side` flag) lowering to its own runtime helper
    // per adapter, not `.trim()` with a flag.
    if (callee.property === 'trimStart' || callee.property === 'trimEnd') {
      return { kind: 'array-method', method: callee.property, object: callee.object, args }
    }
    // `.toFixed(digits?)` — Number → fixed-decimal string. The digit
    // count (default 0) travels as the single arg; all adapters route
    // through a `to_fixed` runtime helper (Perl) / `fmt.Sprintf` (Go)
    // so JS's rounding + zero-padding semantics match. #1897
    // (data-table's `payment.amount.toFixed(2)`).
    if (callee.property === 'toFixed') {
      return { kind: 'array-method', method: 'toFixed', object: callee.object, args }
    }
    // `.split()` / `.split(sep)` / `.split(sep, limit)` — string →
    // array, full JS arity. `.split()` (no separator) returns the
    // whole string as a single element; `.split(sep)` splits on the
    // (literal) separator; the optional `limit` caps the number of
    // pieces. JS ignores a third+ argument. Go uses `bf_split`
    // (`strings.Split`, optional limit, normalised to `[]any`) and
    // `bf_arr` for the no-separator whole-string case; Mojo uses
    // `bf->split`. The regex-separator form stays refused (the parser
    // never reaches here for it — a regex literal arg is `unsupported`
    // and propagates). See #1448 Tier B.
    if (callee.property === 'split') {
      return { kind: 'array-method', method: 'split', object: callee.object, args }
    }
    // Arity guard for the forms whose EXTRA argument changes the
    // result and is not yet lowered: the `fromIndex` of `.includes` /
    // `.indexOf` / `.lastIndexOf` (the 2-arg form), and the additional
    // arrays of a variadic `.concat(a, b, …)`. Silently dropping those
    // would make the SSR output *differ* from the client (worse than a
    // build error), so they refuse with BF101 until lowered. (The
    // single-argument forms, zero-arg defaults, and JS-ignored
    // trailing arguments of every method are accepted by the relaxed
    // arms above.) See #1448.
    if (LOWERED_ARRAY_METHODS.has(callee.property)) {
      const argName = callee.property === 'concat' ? 'other' : 'x'
      const detail =
        callee.property === 'concat'
          ? 'the variadic `.concat(a, b, …)` form'
          : `\`.${callee.property}(…)\` with ${args.length} argument(s)`
      return {
        kind: 'unsupported',
        raw,
        reason: `${detail} is not yet lowered to the Go/Mojo template adapters. Use the single-argument \`.${callee.property}(${argName})\` form, or pre-compute the value before the template.`,
      }
    }
    // `.startsWith(search, position?)` / `.endsWith(search, endPosition?)`
    // — string → boolean, full JS arity. Go uses `bf_starts_with` /
    // `bf_ends_with` (wrapping `strings.HasPrefix` / `strings.HasSuffix`,
    // with an optional position that re-anchors the comparison); Mojo
    // uses `bf->starts_with` / `bf->ends_with` (substr comparison). JS
    // ignores a third+ argument. The zero-arg form (`.startsWith()`) is
    // refused: JS coerces the missing search to the literal string
    // "undefined", a degenerate result not worth lowering (mirrors the
    // `.includes()` zero-arg refusal). See #1448 Tier B.
    if (callee.property === 'startsWith' || callee.property === 'endsWith') {
      if (args.length === 0) {
        return {
          kind: 'unsupported',
          raw,
          reason: `\`.${callee.property}()\` with no search string is not lowered — JS coerces the missing argument to the string "undefined", a degenerate result. Pass an explicit search string, or pre-compute the value before the template.`,
        }
      }
      return { kind: 'array-method', method: callee.property, object: callee.object, args }
    }
    // `.replace(pattern, replacement)` — string-pattern form,
    // replacing the FIRST occurrence (JS semantics for a string
    // pattern). Go uses `bf_replace` (`strings.Replace` with n=1);
    // Mojo uses `bf->replace` (index/substr splice, no regex). A
    // regex-literal pattern is the deferred form — its `regex` first
    // arg is carried STRUCTURALLY (not collapsed to `unsupported`) so
    // the Go ctor lowering can recover the one trailing-slash pattern
    // it supports without re-parsing (#2039). Template use stays
    // refused: `isSupported` maps a regex-pattern `.replace` to the
    // deferred-form BF101 reason — the Perl `s///` vs Go
    // `regexp.ReplaceAllString` flavour gap is the open design
    // question in #1448. `.replaceAll(pattern, replacement)` shares
    // this arm (#2182 follow-up): same arity/regex/object-literal
    // gates, only the `method` tag and its runtime helper differ —
    // `bf_replace_all` (Go, `strings.ReplaceAll`) / `bf->replace_all`
    // (Mojo) replace EVERY occurrence, where `.replace`'s helpers
    // replace only the first.
    //
    // Full JS arity: a third+ argument is ignored (the adapter reads
    // only the pattern + replacement). The one- and zero-argument
    // forms are refused: JS coerces the missing replacement (and
    // pattern) to the literal string "undefined", a degenerate result
    // (mirrors the `.includes()` / `.startsWith()` zero-arg refusal).
    if (callee.property === 'replace' || callee.property === 'replaceAll') {
      const method = callee.property
      if (args.length < 2) {
        return {
          kind: 'unsupported',
          raw,
          reason: `\`.${method}(${args.length === 0 ? '' : 'pattern'})\` needs both a pattern and a replacement — JS coerces the missing argument to the string "undefined", a degenerate result. Pass both arguments, or pre-compute the value before the template.`,
        }
      }
      // A regex-literal pattern is the deferred form (the Perl `s///`
      // vs Go `regexp.ReplaceAllString` flavour gap, #1448). Its shape
      // is carried structurally — `args[0]` is a `regex` node (convertNode
      // line ~1127) — so a consumer that recognises one fixed pattern (the
      // Go ctor's `/\/+$/` trailing-slash strip → `strings.TrimRight`) reads
      // it from the tree instead of re-parsing the raw (#2039). Returned
      // before the object-literal `badArg` check below so the regex form
      // keeps its dedicated diagnostic precedence; `isSupported` then refuses
      // any template use with the deferred-form reason.
      const patternNode = node.arguments[0]
      if (patternNode && ts.isRegularExpressionLiteral(patternNode)) {
        return { kind: 'array-method', method, object: callee.object, args }
      }
      // Treat an object-literal argument like `unsupported` — a `.replace`
      // with an object pattern/replacement isn't lowerable, same as before
      // the `object-literal` kind existed (byte-identical; Roadmap A-1).
      const badArg =
        args[0].kind === 'unsupported' || args[0].kind === 'object-literal'
          ? args[0]
          : args[1].kind === 'unsupported' || args[1].kind === 'object-literal'
            ? args[1]
            : undefined
      if (badArg) {
        const reason = badArg.kind === 'unsupported' ? badArg.reason : 'Unsupported syntax: ObjectLiteralExpression'
        return { kind: 'unsupported', raw, reason }
      }
      return { kind: 'array-method', method, object: callee.object, args }
    }
    // `.repeat(n)` — string → string (the receiver concatenated `n`
    // times). Go uses `bf_repeat` (`strings.Repeat`, clamping a
    // negative count to "" instead of panicking); Mojo uses
    // `bf->repeat` (Perl's `x` operator). JS throws RangeError for a
    // negative count, but SSR templates degrade to the empty string
    // rather than crashing the render. See #1448 Tier B.
    // Full JS arity: `.repeat()` (no count) is `repeat(0)` → "" (JS
    // coerces the missing count to 0, not a RangeError), and a
    // second+ argument is ignored. The adapter supplies the `0` for
    // the no-argument form. See #1448 Tier B.
    if (callee.property === 'repeat') {
      return { kind: 'array-method', method: 'repeat', object: callee.object, args }
    }
    // `.padStart(target, pad?)` / `.padEnd(target, pad?)` — string →
    // string, padded to `target` length with `pad` (default a single
    // space) repeated + truncated to fill. Go uses `bf_pad_start` /
    // `bf_pad_end`; Mojo uses `bf->pad_start` / `bf->pad_end`. Both
    // count length in code points (Go runes / Perl chars) so they
    // stay byte-equal — this differs from JS's UTF-16-unit length
    // only for astral-plane receivers, which are vanishingly rare in
    // numeric / space padding. See #1448 Tier B.
    // Full JS arity: `.padStart()` (no target) is `padStart(0)` → the
    // receiver unchanged (JS coerces the missing target to 0), and a
    // third+ argument is ignored. The adapter supplies the `0` for the
    // no-argument form and reads only target + padString.
    if (callee.property === 'padStart' || callee.property === 'padEnd') {
      return { kind: 'array-method', method: callee.property, object: callee.object, args }
    }
    // `.sort` / `.toSorted` / `.reduce` / `.reduceRight` / `.flatMap`
    // (callback methods) are NOT folded here (#2018 P5): they fall through
    // to the generic `call` construction below (callee = member, arg =
    // generic `arrow`), and the adapter serializes the arrow body to the
    // runtime evaluator. The localeCompare-sort fallback recovers a
    // structured comparator from the generic arrow via
    // `sortComparatorFromArrow`.
  }

  // A method recognized above by its name (`slice`, `map`, `trim`, ...) is lowered as that built-in
  // whatever the receiver is, so a call the source wrote with `?.(` keeps no flag: the receiver is
  // taken to be the built-in type whose method always exists. A user object whose method is
  // optional is not distinguishable from it by name, with or without `?.`. Only a call no
  // recognition claimed is a generic `call`, which records the hop so the printer writes it.
  return { kind: 'call', callee, args, optional: !!node.questionDotToken }
}

/**
 * The call a nullish guard protects, when `expr` has the shape
 * `convertNode`'s optional-call arm lowers `recv?.method(args)` to (`recv ===
 * null || recv === undefined ? undefined : recv.method(args)`), or `null`.
 * Matched on structure, with `recv` an identifier / non-computed member
 * chain: the same ternary written by hand is the same guard, and later IR
 * rewrites copy nodes, so identity with the parser's own `recv` node is not
 * kept.
 */
export function optionalCallGuardTarget(expr: ParsedExpr): Extract<ParsedExpr, { kind: 'call' }> | null {
  if (expr.kind !== 'conditional' || expr.alternate.kind !== 'call') return null
  if (expr.consequent.kind !== 'identifier' || expr.consequent.name !== 'undefined') return null
  const call = expr.alternate
  if (call.callee.kind !== 'member') return null
  const recv = call.callee.object
  const test = expr.test
  if (test.kind !== 'logical' || test.op !== '||') return null
  const isNullishCheck = (e: ParsedExpr, isRight: (r: ParsedExpr) => boolean) =>
    e.kind === 'binary' && e.op === '===' && sameReceiverChain(e.left, recv) && isRight(e.right)
  const nullCheck = isNullishCheck(test.left, (r) => r.kind === 'literal' && r.value === null)
  const undefinedCheck = isNullishCheck(test.right, (r) => r.kind === 'identifier' && r.name === 'undefined')
  return nullCheck && undefinedCheck ? call : null
}

/** Structural equality of two identifier / non-computed member chains (`r.meta.at`); anything else is unequal. */
function sameReceiverChain(a: ParsedExpr, b: ParsedExpr): boolean {
  if (a.kind === 'identifier' && b.kind === 'identifier') return a.name === b.name
  if (a.kind === 'member' && b.kind === 'member' && !a.computed && !b.computed) {
    return a.property === b.property && sameReceiverChain(a.object, b.object)
  }
  return false
}
