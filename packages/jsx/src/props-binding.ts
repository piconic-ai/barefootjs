import ts from 'typescript'
import type { ConstantInfo, FunctionInfo, MemoInfo, ParamInfo, PropUsage, SignalInfo, SignalPropSeed } from './types.ts'
import type { ParsedExpr } from './expression-parser.ts'
import { propHasPropertyAccess } from './ir-to-client-js/compute-prop-usage.ts'
import { parsePropReadInitializer } from './ir-to-client-js/prune-unused-prop-extractions.ts'
import { PROPS_PARAM } from './ir-to-client-js/utils.ts'
import { clientPropsAlias } from './generated-name-spellings.ts'
import { codeSafeStringLiteral } from './js-string-literal.ts'

/**
 * Authoritative IdentifierName classification for a destructure-pattern
 * property key, built on TS's own `isIdentifierStart` / `isIdentifierPart`
 * primitives (Unicode-aware, stays aligned with what TS itself accepts as
 * a bare property key). Mirrors the `isIdent` precedent in
 * `jsx-to-ir.ts` (#1244) — a source key like `data-key` or `aria-label`
 * can't be emitted as a bare `key: local` destructure and must be quoted
 * (`"data-key": local`).
 */
export function isIdentifierName(key: string): boolean {
  if (key.length === 0) return false
  for (let i = 0; i < key.length; ) {
    const cp = key.codePointAt(i)!
    const ok = i === 0
      ? ts.isIdentifierStart(cp, ts.ScriptTarget.Latest)
      : ts.isIdentifierPart(cp, ts.ScriptTarget.Latest)
    if (!ok) return false
    i += cp > 0xFFFF ? 2 : 1
  }
  return true
}

/**
 * The single destructure-binding renderer for a props param, shared by
 * every JSX-runtime SSR adapter (Hono, TestAdapter). The caller-facing
 * key is `sourceName ?? name` (ParamInfo's own rule) — `name` is only
 * ever the LOCAL binding. Emits the plain shorthand when they match
 * (byte-identical to the pre-rename-aware form); emits a `key: local`
 * rename otherwise (b4f5075). This also covers the `class` → `className`
 * rename: a source prop literally named `class` can only reach
 * `propsParams` via an aliased destructure (`{ class: className }` —
 * `class` is a reserved word, so it can never be an un-aliased binding),
 * which sets `sourceName: 'class'` and takes the rename branch
 * (`class: className`), not a bare `className`.
 *
 * One exported implementation, two consumers, zero drift — the
 * hono/test-adapter pair carrying private copies is exactly the
 * lockstep-rule duplication #2460/#2524 were about.
 */
export function propsDestructureBinding(p: ParamInfo): string {
  const callerKey = p.sourceName ?? p.name
  const localName = p.name
  const binding = callerKey === localName
    ? localName
    : `${isIdentifierName(callerKey) ? callerKey : codeSafeStringLiteral(callerKey)}: ${localName}`
  return p.defaultValue ? `${binding} = ${p.defaultValue}` : binding
}

/**
 * The prop a parsed initializer reads off the props object: a bare
 * `props.<key>` member read, or one with a `?? <default>` fallback.
 * `null` for any other shape.
 */
function parsedPropRead(
  read: ParsedExpr | undefined,
  propsObjectName: string,
): { key: string; hasDefault: boolean } | null {
  const hasDefault = read?.kind === 'logical' && read.op === '??'
  const member = hasDefault ? read.left : read
  if (member?.kind !== 'member' || member.computed || member.optional) return null
  if (member.object.kind !== 'identifier' || member.object.name !== propsObjectName) return null
  return { key: member.property, hasDefault }
}

/**
 * Whether a component-scope const is the props-object read of its own prop,
 * so a template may read the prop in its place: a bare alias
 * (`const label = props.label`, read from its parsed initializer), or an
 * un-renamed binding of a body destructure (`const { label = 'Default' } =
 * props`, whose default the analyzer also records on the prop's `ParamInfo`).
 *
 * A hand-written `const label = props.label ?? 'Default'` has the same
 * `value` text as that destructure but is NOT the prop: its default lives
 * only in the const, and reading the prop instead drops it (#3501). The
 * analyzer marks the destructure on `ConstantInfo.propsDestructure`, so the
 * two are told apart by that field, not by the text. A reassignment that
 * directly follows the declaration folds into the initializer
 * (`fold-render-reassignments.ts`), so the binding keeps one value; one that
 * cannot fold (`mutatedAfterDeclaration`) leaves no single value a template
 * could inline, so the binding reads the prop it holds until reassigned.
 */
export function isPropsAliasConst(
  c: Pick<ConstantInfo, 'name' | 'parsed' | 'propsDestructure' | 'mutatedAfterDeclaration'>,
  propsObjectName: string | null,
): boolean {
  if (propsObjectName === null) return false
  if (c.propsDestructure) return c.propsDestructure.sourceKey === c.name
  const read = parsedPropRead(c.parsed, propsObjectName)
  return read !== null && read.key === c.name && (!read.hasDefault || c.mutatedAfterDeclaration === true)
}

/**
 * Whether a component-scope binding keeps the value its declaration gives
 * it, so it may be read as the prop it was destructured from (a live
 * `_p.<key> ?? <default>` read).
 *
 *   - A body binding (`ConstantInfo`) must be a `const` nothing mutates
 *     after the declaration. A `let` may be reassigned (`local =
 *     ['changed']`, or a folded `if (!local) local = 'y'`) and a mutated
 *     value (`items.push(x)`, `markMutatedConstants`) has changed.
 *   - A destructured prop parameter (`ParamInfo`, no declaration kind)
 *     keeps the value the caller passed unless the component writes it.
 *
 * Either way a binding the component writes anywhere (`reassigned`, set on
 * both by `markWrittenBindings`, analyzer.ts) does not: a write needs a
 * local, so the init body declares one (`emitPropsExtraction`) and keeps
 * every reference to it. The one rule for every site that turns a props
 * binding into a live prop read: the init body's alias rewrite
 * (`resolveBodyPropAliases`) and parameter rewrite
 * (`rewriteDestructuredPropReads`), the reactive attribute rewrite
 * (`rewriteDestructuredPropsInExpr`), and the template's prop read set
 * (`templatePropReadParams`, #3579).
 */
export function keepsDeclaredValue(
  b: { declarationKind?: ConstantInfo['declarationKind']; mutatedAfterDeclaration?: boolean; reassigned?: boolean },
): boolean {
  if (b.reassigned === true || b.mutatedAfterDeclaration === true) return false
  return b.declarationKind === undefined || b.declarationKind === 'const'
}

/**
 * Whether the component writes any of its bindings (`reassigned`, set by
 * `markWrittenBindings`): a prop parameter or a component-scope `let`. Such
 * a component's client template has to check each expression for a write
 * (`csrSubstitute`'s `writes`), which only the CSR template emitter does, so
 * it never takes the static template fast path (`emit-registration.ts`),
 * and a child whose prop writes a binding is deferred to init
 * (`computeDeferredChildSlots`).
 */
export function writesAnyBinding(b: {
  propsParams: readonly Pick<ParamInfo, 'reassigned'>[]
  localConstants: readonly Pick<ConstantInfo, 'reassigned'>[]
}): boolean {
  return b.propsParams.some(p => p.reassigned === true) || b.localConstants.some(c => c.reassigned === true)
}

/**
 * Whether a renamed binding of a body destructure (`const { b: local = d } =
 * props`) is a prop under its local name: the analyzer gives such a binding
 * with a default its own `ParamInfo` (`name: local`, `sourceName: b`, the
 * default's fields), the same entry the parameter form `function C({ b:
 * local = d })` has. A template then reads the prop through that entry
 * (`livePropReadExpr`), default included, instead of inlining the const.
 *
 * Only a binding that keeps its declared value (`keepsDeclaredValue`): a
 * reassigned or mutated one stays a local and keeps the unsafe-local path
 * (an empty slot, a deferred child).
 *
 * Kept apart from `isPropsAliasConst`: that one also decides relocate's
 * binding kind, whose `prop` lift reads `_p.<key>` without a default, so a
 * renamed binding classified there would lose its default.
 */
export function isRenamedBodyPropParam(
  c: Pick<ConstantInfo, 'name' | 'propsDestructure' | 'declarationKind' | 'mutatedAfterDeclaration' | 'reassigned'>,
  propsParams: readonly ParamInfo[],
): boolean {
  const key = c.propsDestructure?.sourceKey
  if (key === undefined || key === c.name) return false
  if (!keepsDeclaredValue(c)) return false
  return propsParams.some(p => !p.isRest && p.name === c.name && p.sourceName === key)
}

/** The component bindings {@link templatePropReadParams} reads. */
export interface TemplatePropReadBindings {
  propsObjectName: string | null
  propsParams: readonly ParamInfo[]
  signals: readonly Pick<SignalInfo, 'getter' | 'setter'>[]
  memos: readonly Pick<MemoInfo, 'name'>[]
  localFunctions: readonly Pick<FunctionInfo, 'name' | 'isModule'>[]
  localConstants: readonly ConstantInfo[]
}

/**
 * The props bindings a client `template:` reads as their live prop
 * (`livePropReadExpr`, default included). The one set the Phase-1 markup
 * rewrite and a signal seed's or memo body's template text share, so a
 * binding read through a memo takes the same default as one read in markup.
 *
 * In a destructured-parameter component that is every parameter. In a
 * `(props)`-arg component a bare name is a prop only where the body binds it
 * as one, so the set is exactly the body bindings that hold their prop
 * ({@link holdsProp}) and that no other component binding (a signal, memo,
 * local function or other local) shares a name with. A typed prop the body
 * does not bind is not in scope as a bare name: a bare `value` there is a
 * local function, a module binding or a global, never `_p.value`.
 */
export function templatePropReadParams(b: TemplatePropReadBindings): ParamInfo[] {
  if (!b.propsObjectName) return [...b.propsParams]
  const held = new Set<string>()
  const other = new Set<string>()
  for (const s of b.signals) {
    other.add(s.getter)
    if (s.setter) other.add(s.setter)
  }
  for (const m of b.memos) other.add(m.name)
  for (const f of b.localFunctions) other.add(f.name)
  for (const c of b.localConstants) (holdsProp(c, b.propsObjectName, b.propsParams) ? held : other).add(c.name)
  return b.propsParams.filter(p => held.has(p.name) && !other.has(p.name))
}

/**
 * A parameter prop the client `template:` binds once per evaluation
 * ({@link templatePropBindings}): `param` holds `value`, the prop with its
 * destructure default applied, as client JS that reads each earlier bound
 * prop its default names through that prop's parameter (`earlier`).
 */
export interface TemplatePropBinding {
  readonly name: string
  readonly param: string
  readonly value: string
  /** The bare read (`_p.<key>`), for a template that cannot evaluate `value`. */
  readonly base: string
  readonly earlier: readonly string[]
}

/**
 * Each props binding a client `template:` reads live
 * ({@link templatePropReadParams}) → the read every template read of it
 * spells (#3980): an inlined constant's text, its relocation into template
 * scope, a direct markup read, and a signal seed's or memo body's template
 * text. So a const, a direct read and a memo read of one prop agree:
 *
 *   - a copy-safe default ({@link hasCopySafeDefault}) is copied into the
 *     read (`livePropReadExpr`, default included);
 *   - any other default of a destructured parameter reads the parameter the
 *     template binds it to ({@link templatePropBindings}), so the default is
 *     evaluated once per template evaluation, in the template's top scope
 *     (module scope, as the parameter list sees it), never per read and
 *     never against a body binding the template substitutes.
 *
 * A binding left out has no single template read: a `(props)`-arg
 * component's body binding with such a default, a default naming a name the
 * body binds again, and a rest binding, which is no single prop. Decided on
 * the completed body: a caller during the body walk defers its read
 * (`templatePropReadWriters`). `reserved` is the source file's `__bf_`
 * spellings (`IRMetadata.generatedNameSpellings`), which a parameter avoids.
 */
export function templatePropReads(b: TemplatePropReadBindings, reserved: ReadonlySet<string>): Map<string, string> {
  return templatePropReadPlan(b, reserved).reads
}

/**
 * Every parameter a client `template:` may bind for the props
 * {@link templatePropReads} spells as one, in parameter order. The template
 * binds the ones it reads (`wrapTemplateBindings`). A bound prop's value
 * reads an earlier bound prop through its parameter, so `{ a = [], c = a }`
 * binds one array, as JS does.
 */
export function templatePropBindings(b: TemplatePropReadBindings, reserved: ReadonlySet<string>): TemplatePropBinding[] {
  const { reads, bound } = templatePropReadPlan(b, reserved)
  const props = clientPropsAlias(reserved)
  const boundNames = new Set(bound.map(p => p.name))
  return bound.map(p => ({
    name: p.name,
    param: reads.get(p.name)!,
    value: composePropRead(propReadBase(p, props), defaultFallback(p, propDefaultTextWith(p, earlier => reads.get(earlier.name) ?? livePropReadExpr(earlier, undefined, false, undefined, props)))),
    base: propReadBase(p, props),
    earlier: (p.defaultParts ?? []).flatMap(part => part.kind === 'param' && boundNames.has(part.param.name) ? [part.param.name] : []),
  }))
}

function templatePropReadPlan(b: TemplatePropReadBindings, reserved: ReadonlySet<string>): { reads: Map<string, string>; bound: ParamInfo[] } {
  const props = clientPropsAlias(reserved)
  const params = templatePropReadParams(b)
  const byName = new Map(params.map(p => [p.name, p]))
  const reads = new Map<string, string>()
  const bound: ParamInfo[] = []
  const bodyNames = b.propsObjectName === null ? componentScopeNames(b) : EMPTY_SET
  for (const p of params) {
    if (p.isRest) continue
    if (hasCopySafeDefault(p, byName)) {
      reads.set(p.name, livePropReadExpr(p, undefined, false, undefined, props))
    } else if (b.propsObjectName === null && defaultEvaluatesInTemplateScope(p, reads, bodyNames)) {
      reads.set(p.name, templatePropParamName(p.name, reserved, reads))
      bound.push(p)
    }
  }
  return { reads, bound }
}

/** The names the component body binds: its own consts, functions, signals and memos. */
function componentScopeNames(b: TemplatePropReadBindings): Set<string> {
  const names = new Set<string>()
  for (const s of b.signals) {
    names.add(s.getter)
    if (s.setter) names.add(s.setter)
  }
  for (const m of b.memos) names.add(m.name)
  for (const f of b.localFunctions) if (!f.isModule) names.add(f.name)
  for (const c of b.localConstants) if (!c.isModule) names.add(c.name)
  return names
}

/**
 * Whether `p`'s default means in the template's top scope what it means in
 * the parameter list: every earlier binding it reads has a template read
 * (`reads`), and no other name it reads is one the body binds, since the
 * parameter list resolves that name outside the body while the client
 * bundle may carry only the body's binding of it.
 */
function defaultEvaluatesInTemplateScope(p: ParamInfo, reads: ReadonlyMap<string, string>, bodyNames: ReadonlySet<string>): boolean {
  if (p.defaultParts?.some(part => part.kind === 'param' && !reads.has(part.param.name))) return false
  const earlier = new Set(p.defaultParts?.flatMap(part => part.kind === 'param' ? [part.param.name] : []))
  return !(p.defaultFreeIdentifiers ?? []).some(name => !earlier.has(name) && bodyNames.has(name))
}

/**
 * `__bf_prop_<name>`, suffixed until it is no `__bf_` spelling of the source
 * file and no parameter already chosen. Every other name the compiler
 * generates into a template has a different prefix.
 */
function templatePropParamName(name: string, reserved: ReadonlySet<string>, reads: ReadonlyMap<string, string>): string {
  const chosen = new Set(reads.values())
  const base = `__bf_prop_${name}`
  let param = base
  for (let n = 1; reserved.has(param) || chosen.has(param); n++) param = `${base}_${n}`
  return param
}

/**
 * Whether copying `p`'s destructure default into each read gives the value
 * JS binds once in parameter scope, decided on the default's parsed tree
 * (`ParamInfo.parsed`), so grouping parentheses never matter: no default, a
 * primitive literal (`'d'`, `` `d` ``, `1_000`, `-1`, `true`, `null`), or a
 * bare earlier binding of the same pattern (`{ a = 'A', c = a }`, `c = (a)`,
 * which `defaultParts` confirms reads that binding) whose own default is
 * copy-safe. Anything else allocates (`[]`, `{}`, a call, an arrow), names a
 * binding the template could resolve differently (`fallback`, an import, a
 * global, `undefined`), or is a form the parsed tree does not model (`void
 * 0`, `as`, `satisfies`, `a!`), and is read as on main.
 */
function hasCopySafeDefault(p: ParamInfo, byName: ReadonlyMap<string, ParamInfo>, seen: ReadonlySet<string> = EMPTY_SET): boolean {
  if (p.defaultValue === undefined) return true
  const expr = p.parsed
  if (expr?.kind !== 'identifier') return !p.defaultParts && isPrimitiveLiteral(expr)
  const readsEarlier = p.defaultParts?.some(part => part.kind === 'param' && part.param.name === expr.name) === true
  const earlier = readsEarlier ? byName.get(expr.name) : undefined
  if (!earlier || seen.has(earlier.name)) return false
  return hasCopySafeDefault(earlier, byName, new Set([...seen, p.name]))
}

function isPrimitiveLiteral(expr: ParsedExpr | undefined): boolean {
  if (expr?.kind === 'literal') return true
  return expr?.kind === 'unary' && (expr.op === '-' || expr.op === '+') && expr.argument.kind === 'literal' && expr.argument.literalType === 'number'
}

/**
 * Whether a `(props)`-arg component's body binding is the prop itself: an
 * alias (`const { b } = props`, `const b = props.b`) or a renamed body
 * binding with a default, which reads as its own prop entry like the
 * parameter form (#3579). A body destructure binding that is reassigned or
 * mutated no longer holds its prop, renamed or not, so the template keeps it
 * a local.
 */
function holdsProp(c: ConstantInfo, propsObjectName: string, propsParams: readonly ParamInfo[]): boolean {
  if (c.propsDestructure && !keepsDeclaredValue(c)) return false
  return isPropsAliasConst(c, propsObjectName) || isRenamedBodyPropParam(c, propsParams)
}

/**
 * How a parsed signal initializer reads a prop: a member chain rooted at the
 * props object (`props.<name>`, `props.row.count`, `props.items[0]`) or a
 * destructured binding `<name>`, bare or under a `??` / `||` fallback chain
 * of one operator (`props.a ?? props.b ?? 0`). `null` for any other shape
 * (`props.a && x`, `props.a + 1`, a call). A binding counts only when it is
 * one of `propsParams`.
 */
export function signalPropSeed(
  parsed: ParsedExpr | undefined,
  propsParams: readonly ParamInfo[],
  propsObjectName: string | null,
): SignalPropSeed | null {
  if (!parsed) return null
  const { read, fallback } = splitFallbackChain(parsed)
  const declared = (name: string) => propsParams.some(p => p.name === name)
  if (read.kind === 'identifier') {
    return declared(read.name) ? { propName: read.name, via: 'binding', nested: false, declared: true, fallback } : null
  }
  const hop = propsMemberRoot(read, propsObjectName)
  if (!hop) return null
  return { propName: hop.property, via: 'member', nested: hop !== read, declared: declared(hop.property), fallback }
}

/**
 * Split a left-associated `??` / `||` chain of ONE operator into its leftmost
 * operand and the fallback after it: `(a ?? b) ?? 0` reads `a` with fallback
 * `b ?? 0`. Anything else is a read with no fallback.
 */
function splitFallbackChain(parsed: ParsedExpr): { read: ParsedExpr; fallback: SignalPropSeed['fallback'] } {
  if (parsed.kind !== 'logical' || (parsed.op !== '??' && parsed.op !== '||')) return { read: parsed, fallback: null }
  const op = parsed.op
  const rights: ParsedExpr[] = []
  let node: ParsedExpr = parsed
  while (node.kind === 'logical' && node.op === op) {
    rights.unshift(node.right)
    node = node.left
  }
  const expr = rights.slice(1).reduce<ParsedExpr>((left, right) => ({ ...parsed, left, right }), rights[0])
  return { read: node, fallback: { op, expr } }
}

/** The `props.<name>` hop a member / index chain is rooted at, or `null`. */
function propsMemberRoot(read: ParsedExpr, propsObjectName: string | null): Extract<ParsedExpr, { kind: 'member' }> | null {
  let node = read
  while ((node.kind === 'member' || node.kind === 'index-access') && !(node.object.kind === 'identifier')) node = node.object
  if (node.kind !== 'member' || node.computed || node.optional) return null
  return node.object.kind === 'identifier' && node.object.name === propsObjectName ? node : null
}

/**
 * Local-name → caller-facing-key map for prop-reference rewrites —
 * entries only for `ParamInfo`s that actually rename (`sourceName` set,
 * see its docstring in `types.ts`). `_p` is always keyed by the
 * caller-facing name (#2524 CSR half); an un-aliased prop leaves no
 * entry, so `map?.get(name) ?? name` degrades to an identity there.
 * Returns `undefined` when nothing renames, so callers can
 * short-circuit.
 */
export function buildPropAliasMap(params: readonly ParamInfo[]): Map<string, string> | undefined {
  let map: Map<string, string> | undefined
  for (const p of params) {
    if (p.sourceName) {
      if (!map) map = new Map()
      map.set(p.name, p.sourceName)
    }
  }
  return map
}

/**
 * Local-name → caller-facing-key map for a BARE-PROPS-form component
 * (`function Foo(props: Props)`) whose BODY destructures a prop under a
 * different local name (`const { children: kids } = props`) — the
 * body-level twin of `buildPropAliasMap` above, which only sees
 * PARAMETER-destructuring aliases (`{ n: count }`, tracked via
 * `ParamInfo.sourceName`). For the bare-props form, `propsParams` comes
 * from the TYPE annotation (`extractPropsFromTypeMembers`) and has no
 * notion of a body-level rename at all — but the analyzer already
 * resolves such a destructuring statement into an ordinary
 * `localConstants` entry whose `parsed` is a plain `props.<key>` member
 * read (`const { children: kids } = props` → a `kids` local const valued
 * `props.children`). Recognizing that shape here is enough to answer
 * "what caller-facing prop key does this local alias" without a second,
 * dedicated AST walk of the destructuring pattern itself (#2788).
 *
 * Returns an empty map for a parameter-destructuring component
 * (`propsObjectName === null`) — that shape's aliasing is already fully
 * covered by `buildPropAliasMap`.
 *
 * Passes `requireLiveRewriteSafe: false` to `resolveBodyPropAliases` — this
 * consumer only needs the local-name↔caller-key mapping to seed the SSR
 * stash under the local's name (#2788), which is sound regardless of
 * `const`/`let` or a later mutation: those two exclusions exist solely to
 * protect the LIVE client-JS rewrite (`rewriteBodyAliasReads`) from turning
 * a reassignment into a silent write-through to the caller's prop, a
 * concern this SSR-side, declaration-time alias mapping doesn't share. A
 * `let`-declared renamed body destructure (`let { children: kids } =
 * props`) is exactly as valid an alias for stash-seeding purposes as a
 * `const` one — inheriting the stricter filter here would silently drop
 * its stash entry and reintroduce #2788 for that one shape.
 */
export function resolveBodyDestructuredPropAliases(
  localConstants: readonly ConstantInfo[],
  propsObjectName: string | null,
): Map<string, string> {
  const aliases = new Map<string, string>()
  for (const [local, alias] of resolveBodyPropAliases(localConstants, propsObjectName, { requireLiveRewriteSafe: false })) {
    if (!alias.hasDefault) aliases.set(local, alias.key)
  }
  return aliases
}

/**
 * A local `const`/`let` in a bare-props-form component (`function
 * Foo(props: Props)`) whose value is a PURE alias of a single caller-facing
 * prop — either a body destructure (`const { value } = props`, `const {
 * label = 'none' } = props`) or an equivalent bare member read (`const label
 * = props.label ?? 'fallback'`). Both shapes share the same `value` text;
 * the IR tells them apart via `ConstantInfo.propsDestructure` (#3501), but
 * this resolver deliberately treats them alike — see
 * `rewriteBodyAliasReads`'s (`rewrite-destructured-props.ts`) docstring for
 * why that's the right call.
 */
export interface BodyPropAlias {
  /** Caller-facing prop key (`props.<key>`). */
  key: string
  /** Whether the value has a `?? <default>` (destructure default, or an
   *  explicit `props.x ?? d` alias) — `resolveBodyDestructuredPropAliases`
   *  excludes these; `resolveBodyAliasReads` handles them itself. */
  hasDefault: boolean
  /** When true, the default value contains an arrow function or function
   *  expression — mirrors `ParamInfo.defaultContainsArrow`. `hasDefault`'s
   *  own source text is NOT carried here (unlike `defaultContainsArrow`):
   *  `rewriteBodyAliasReads` re-derives it from the emitted init body's own
   *  declaration rather than from this alias (see its docstring), and the
   *  only OTHER consumer that once read a `defaultValue` field here — the
   *  `jsx-to-ir.ts` CSR-template overlay — is gone since #2943 folded the
   *  default straight onto `ParamInfo.defaultValue` at the analyzer level. */
  defaultContainsArrow?: boolean
}

/**
 * Local-name → alias-info map for every PURE prop-passthrough local in a
 * bare-props-form component — the superset `resolveBodyDestructuredPropAliases`
 * (defaultless only, for the SSR-stash use above) and `resolveBodyAliasReads`
 * (`rewrite-destructured-props.ts`, live-read rewrite including defaults)
 * both build on.
 *
 * Excludes:
 *   - `propsObjectName === null` (parameter-destructuring components — that
 *     shape's aliasing is fully covered by `buildPropAliasMap` instead).
 *   - `isModule` (module-scope constants aren't per-instance prop reads).
 *   - When `requireLiveRewriteSafe` is true (the default — the right
 *     setting for a caller that turns the alias into a LIVE `_p.X` read,
 *     e.g. `rewriteBodyAliasReads`), also excludes:
 *     - `let` bindings: a later reassignment (`value = 9`) would need to
 *       become `_p.value = 9`, silently writing through to the caller's
 *       prop instead of a local variable — never safe to infer.
 *     - `mutatedAfterDeclaration` (#2910's `markMutatedConstants`): once
 *       something mutates the binding in place after its declaration,
 *       `value` no longer tracks the live prop, and treating it as a
 *       passthrough alias would silently drop the mutation.
 *     A caller that only needs the declaration-time local↔caller-key
 *     mapping (e.g. `resolveBodyDestructuredPropAliases`, feeding the SSR
 *     stash seed) passes `requireLiveRewriteSafe: false` — a `let` local or
 *     one mutated later in the function body is still a perfectly valid
 *     alias AT its declaration, which is all an initial SSR-stash seed
 *     needs.
 */
export function resolveBodyPropAliases(
  localConstants: readonly ConstantInfo[],
  propsObjectName: string | null,
  options: { requireLiveRewriteSafe?: boolean } = {},
): Map<string, BodyPropAlias> {
  const { requireLiveRewriteSafe = true } = options
  const aliases = new Map<string, BodyPropAlias>()
  if (propsObjectName === null) return aliases
  for (const c of localConstants) {
    if (c.isModule || !c.value) continue
    if (requireLiveRewriteSafe && !keepsDeclaredValue(c)) continue
    // Re-parse `value` (rather than walking `c.parsed`) so the default's
    // SOURCE TEXT is available verbatim — `ParsedExpr` structures the
    // default but doesn't retain its original formatting, and this reuses
    // the one recognizer (`parsePropReadInitializer`) the emit-time passes
    // (`prune-unused-prop-extractions.ts`, `rewrite-destructured-props.ts`)
    // already share, rather than a third bespoke shape check. Wrapped in
    // parens so a bare object-literal-like value still parses as an
    // expression, matching `ConstantInfo.parsed`'s own convention.
    const sourceFile = ts.createSourceFile('__alias__.ts', `(${c.value.trim()});`, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS)
    const stmt = sourceFile.statements[0]
    if (!stmt || !ts.isExpressionStatement(stmt)) continue
    const node = ts.isParenthesizedExpression(stmt.expression) ? stmt.expression.expression : stmt.expression
    const read = parsePropReadInitializer(node, propsObjectName)
    if (read === null) continue
    const hasDefault = read.fallback !== null
    aliases.set(c.name, {
      key: read.key,
      hasDefault,
      defaultContainsArrow: hasDefault ? c.containsArrow : undefined,
    })
  }
  return aliases
}

/**
 * The props-parameter shape needed to answer "is `name` an actual local
 * binding introduced by the props parameter" — as opposed to
 * `ctx.patterns.props`, which for a whole `(props: Props)` parameter holds
 * every TYPE-MEMBER name (`extractPropsFromTypeMembers`) for regex prop-
 * access matching, not real bindings.
 */
export interface PropsParamBindings {
  propsParams: readonly ParamInfo[]
  propsObjectName: string | null
}

/**
 * Local names actually bound by the props parameter. Empty for a whole
 * `(props: Props)` parameter: `propsParams` there is type-member names
 * (nothing local to shadow with), and `props` itself is `propsObjectName`,
 * checked separately by callers.
 */
export function boundPropLocalNames(b: PropsParamBindings): ReadonlySet<string> {
  if (b.propsObjectName !== null) return EMPTY_SET
  return new Set(b.propsParams.filter(p => !p.isRest).map(p => p.name))
}

const EMPTY_SET: ReadonlySet<string> = new Set()


/**
 * The subset of `ParamInfo` a live prop read actually needs. A body-level
 * pure-alias local (`resolveBodyPropAliases`) has no real `ParamInfo` — it
 * never bound a parameter — so callers synthesize one of these instead of a
 * full `ParamInfo` (which would need a fabricated `type`/`optional`).
 */
export type LivePropReadInfo = Pick<ParamInfo, 'name' | 'sourceName' | 'defaultValue' | 'defaultContainsArrow' | 'defaultParts'> & {
  /**
   * The fallback is the author's own `??` (`const label = props.label ??
   * 'x'`, a body alias), which replaces `null` too, not a destructure
   * default, which replaces only `undefined`.
   */
  readonly coalescesNull?: boolean
}

/** `_p.<callerKey>` — `_p` is always keyed by the caller-facing name (#2524 CSR half). */
export function propReadBase(p: LivePropReadInfo, props = PROPS_PARAM): string {
  return `${props}.${p.sourceName ?? p.name}`
}

/**
 * The text a destructure default contributes to a prop read
 * ({@link composePropRead}). An arrow (or function-expression) default needs its own
 * parens — `??` binds tighter than an arrow head, so `_p.onInput ?? () =>
 * {}` is a SyntaxError. The one implementation of that decision, shared by
 * `propReadFallback` below (every live `_p.X` read) and `collectConstant`'s
 * body-destructure expansion (`analyzer.ts`, which builds
 * `ConstantInfo.value`) — see #2940, where the analyzer built that value
 * without this check and emitted invalid JS.
 */
export function coalesceDefaultText(defaultValue: string, defaultContainsArrow: boolean | undefined): string {
  return defaultContainsArrow ? `(${defaultValue})` : defaultValue
}

/**
 * What a prop read falls back to:
 *   - `default`: the prop's destructure default, which JS applies to an
 *     absent or `undefined` prop only, never to `null`
 *     (`spec/js-undefined-value.md`, "Decisions" (6)).
 *   - `guard`: a value the compiler supplies for a defaultless prop so the
 *     read cannot throw (`[]` for a loop array, `{}` for a member read); it
 *     replaces either nil.
 */
export interface PropReadFallback {
  readonly kind: 'default' | 'guard'
  readonly text: string
}

/**
 * The fallback of a prop read, or null when the bare read is correct.
 * Precedence:
 *   1. an explicit destructure default (`{ x = 1 }`) — an arrow default gets
 *      an extra paren, since `??` / `?:` bind tighter than the arrow head.
 *   2. `usedAsLoopArray` → `[]`.
 *   3. property/index access → `{}`, UNLESS the prop also guards a
 *      conditional: `{}` is truthy, so that would always render the branch.
 *   4. otherwise null — a defaultless optional reads `undefined` when
 *      absent, which is what the JS binding did and what SSR produces. A
 *      synthesized zero default would diverge from SSR instead (`size ?? 1`
 *      seeds 1 server-side; a `_p.size ?? 0` read would hydrate to 0).
 */
export function propReadFallback(
  p: LivePropReadInfo,
  usage: PropUsage | undefined,
  usedAsCondition: boolean,
  retained?: ReadonlySet<string>,
  props?: string,
): PropReadFallback | null {
  const defaultText = propDefaultText(p, retained, props)
  if (defaultText) return defaultFallback(p, defaultText)
  if (usage?.usedAsLoopArray) return { kind: 'guard', text: '[]' }
  if (propHasPropertyAccess(usage) && !usedAsCondition) return { kind: 'guard', text: '{}' }
  return null
}

/**
 * A prop read `base` (a plain property read, `_p.x` / `props.x`, so reading
 * it twice is safe) with its fallback, unparenthesized: a destructure
 * default as `base === undefined ? default : base`, which keeps an explicit
 * `null`, as JS does; a guard as `base ?? guard`. The one spelling every
 * client-JS prop read and the body-destructure expansion share, and the
 * shape `parsePropReadInitializer` recognizes.
 */
export function composePropRead(base: string, fallback: PropReadFallback | null): string {
  if (fallback === null) return base
  return fallback.kind === 'default' ? `${base} === undefined ? ${fallback.text} : ${base}` : `${base} ?? ${fallback.text}`
}

/**
 * A prop's destructure default as client JS. A default that reads an earlier
 * binding of its own pattern (`{ off = false, on = off }`, #3531) renders each
 * read as that prop's own live read (`_p.off === undefined ? false :
 * _p.off`) where the emitted scope binds no `off`; any other default is its
 * source text. `retained` names the earlier bindings that ARE locals of the
 * emitted scope (`retainedPropLocals`): a read of one stays a read of that
 * local, as in JS, so a default sharing an earlier binding's array, or
 * reading a value a default assigned to it, sees that binding. Undefined
 * when the prop has no default.
 */
export function propDefaultText(p: LivePropReadInfo, retained: ReadonlySet<string> = EMPTY_SET, props?: string): string | undefined {
  return propDefaultTextWith(p, earlier => retained.has(earlier.name) ? earlier.name : livePropReadExpr(earlier, undefined, false, retained, props))
}

/** A prop's destructure default with each read of an earlier binding spelled by `readEarlier`. */
function propDefaultTextWith(p: LivePropReadInfo, readEarlier: (earlier: LivePropReadInfo) => string): string | undefined {
  if (!p.defaultParts) return p.defaultValue
  return p.defaultParts.map(part => part.kind === 'text' ? part.text : readEarlier(part.param)).join('')
}

/** The fallback a destructure default (`defaultText`, as client JS) gives a read of `p`. */
function defaultFallback(p: LivePropReadInfo, defaultText: string | undefined): PropReadFallback | null {
  if (!defaultText) return null
  return { kind: p.coalescesNull ? 'guard' : 'default', text: coalesceDefaultText(defaultText, p.defaultContainsArrow) }
}

/**
 * The destructured prop bindings the init body keeps as locals, by local
 * name: a written or mutated parameter (`let start = …`, `emitPropsExtraction`)
 * and a body destructure of the props object that does not keep its declared
 * value (`let { a } = props`, or one mutated later). Every other destructured
 * binding is read live (`keepsDeclaredValue`). A default reading one of these
 * reads the local ({@link propDefaultText}).
 */
export function retainedPropLocals(b: {
  propsObjectName: string | null
  propsParams: readonly ParamInfo[]
  localConstants: readonly ConstantInfo[]
}): ReadonlySet<string> {
  const names = new Set<string>()
  if (b.propsObjectName === null) {
    for (const p of b.propsParams) if (!p.isRest && !keepsDeclaredValue(p)) names.add(p.name)
  }
  for (const c of b.localConstants) {
    if (c.propsDestructure && !c.isModule && !keepsDeclaredValue(c)) names.add(c.name)
  }
  return names
}

/**
 * The live read of a destructured prop inside init scope, in the same shape
 * props-object mode emits for `props.X`. The one formula every live-read
 * call site shares: the whole-init-body rewrite
 * (`rewriteDestructuredPropReads`), the reactive attribute rewrite
 * (`emit-reactive.ts`), the controlled-signal sync effect
 * (`build-declaration-emit.ts`), and the Phase-1 CSR `template:` rewrite
 * (`jsx-to-ir.ts`).
 *
 * Parenthesized whenever a fallback is present so it splices safely into an
 * arbitrary read position (a member access, a call argument, …).
 * `emitPropsExtraction` deliberately does NOT use this: its `children` line
 * must stay an unparenthesized `const X = _p.X [?? d]` for
 * `pruneUnusedPropExtractions`'s AST matcher, so it composes
 * `propReadBase`/`propReadFallback` itself.
 */
export function livePropReadExpr(
  p: LivePropReadInfo,
  usage: PropUsage | undefined,
  usedAsCondition: boolean,
  retained?: ReadonlySet<string>,
  props?: string,
): string {
  const base = propReadBase(p, props)
  const fallback = propReadFallback(p, usage, usedAsCondition, retained, props)
  return fallback === null ? base : `(${composePropRead(base, fallback)})`
}

/**
 * The two component bindings that forward the caller's leftover props:
 * the destructured `...rest` binding and a whole undestructured `(props)`
 * parameter. Both phases carry these names — the analyzer context in
 * Phase 1, the client-JS context in Phase 2 — so the resolver below takes
 * them as data rather than binding to either context type.
 */
export interface RestSpreadBindings {
  restPropsName: string | null
  propsObjectName: string | null
}

/**
 * The caller keys the component's rest bag (`...rest`) leaves out: the keys
 * its destructure takes before the rest element, spelled as the caller
 * passes them. A body destructure of the props object (`const { a, ...rest }
 * = props`) records them itself (`restPropsOmittedKeys`); a signature rest
 * takes every destructured param, by its source key (`{ value: v }` takes
 * `value`). The one definition `SpreadAttr.restOmittedKeys` is built from.
 */
export function restBagOmittedKeys(bindings: {
  propsParams: ReadonlyArray<{ name: string; sourceName?: string }>
  restPropsOmittedKeys?: readonly string[] | null
}): string[] {
  if (bindings.restPropsOmittedKeys) return [...bindings.restPropsOmittedKeys]
  return bindings.propsParams.map(p => p.sourceName ?? p.name)
}

/**
 * Walks a bare `const x__alias = <name>` hop chain recorded in
 * `constantValues` (name → initializer text) until `terminal` recognizes
 * the current name, returning what it recognized. `null` when the chain
 * runs out (a constant whose value isn't a bare identifier — a real
 * computed object — stops the walk) or degenerates into a cycle.
 *
 * The one alias-hop walker in the compiler, shared by every caller that
 * needs "does this name ultimately reach some fixed binding" rather than
 * a bespoke copy per caller — `resolveRestSpreadOriginCore` below,
 * `resolveGetterAliases` (`csr-substitute.ts`, #2778), and
 * `isArrayExprDirectPropRef` (`jsx-to-ir.ts`, #2724, called directly rather
 * than through a `*Core`-style wrapper) are its callers, differing only in
 * what `terminal` recognizes as a hit — and, for `isArrayExprDirectPropRef`,
 * in also narrowing `constantValues` itself (`propAliasHopCandidates`)
 * before passing it in. `terminal` is checked BEFORE the constant-value
 * lookup so a name that is itself a target take priority over any
 * same-named local shadowing it (preserves `resolveRestSpreadOriginCore`'s
 * original hop order) — a caller whose `terminal` can itself be fooled by a
 * shadowed name (e.g. a scope-unaware lookup keyed only by name) must guard
 * that inside `terminal`, since this walker has no scope/binding awareness
 * of its own to do it centrally.
 *
 * `visited` guards a constant cycle (`const a = b; const b = a`); walking
 * hop by hop (not a precomputed set) is what lets a multi-hop alias
 * (`const p2 = props; const p3 = p2`) resolve through every link.
 */
export function resolveAliasOrigin<T>(
  constantValues: ReadonlyMap<string, string | undefined>,
  name: string,
  terminal: (name: string) => T | null,
): T | null {
  const visited = new Set<string>()
  let current: string | undefined = name.trim()
  while (current !== undefined && !visited.has(current)) {
    const hit = terminal(current)
    if (hit !== null) return hit
    visited.add(current)
    current = constantValues.get(current)?.trim()
  }
  return null
}

/**
 * Which of `bindings` the name `name` ultimately reaches. `'rest'` for the
 * destructured rest binding, `'props'` for the whole props object, `null`
 * for anything else.
 *
 * The single definition of "this `{...spread}` forwards the caller's
 * leftover props", shared by the two phases that must agree on it: Phase 1
 * decides whether the host element gets a slot id (#2754 — without one the
 * spread has no client-side patch point at all, so a pure CSR mount drops
 * every caller-supplied attribute), and Phase 2 decides whether to route
 * the spread to `applyRestAttrs` and filter it out of the template's
 * `spreadAttrs({...})` merge. Two copies of the rule would let an element
 * qualify for one and not the other, which is exactly the silent-drop
 * shape #2754 reports.
 */
export function resolveRestSpreadOriginCore(
  bindings: RestSpreadBindings,
  constantValues: ReadonlyMap<string, string | undefined>,
  name: string,
): 'rest' | 'props' | null {
  return resolveAliasOrigin(constantValues, name, (current) => {
    if (bindings.restPropsName && current === bindings.restPropsName) return 'rest'
    if (bindings.propsObjectName && current === bindings.propsObjectName) return 'props'
    return null
  })
}
