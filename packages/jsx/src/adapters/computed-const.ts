/**
 * A component- or module-scope `const` computed from props, signals or other
 * consts (`const cls = 'btn ' + variant`, `const twice = props.n * 2`) has no
 * binding in a template: the backend receives the props, not the
 * component's locals. Every template adapter read such a const as a template
 * variable nothing defines, so it rendered empty, a prop of the same name, or
 * failed the render (#3494).
 *
 * `inlineComputedConsts` substitutes each such read with the const's
 * initializer tree, exactly as if the source had written the expression in
 * place; the adapter then lowers it like any other expression, refusing what
 * it cannot lower (`Object.keys(labels)` has no template form, BF101) instead
 * of reading an unbound name. The substitution is structural
 * (`inlineBinding`), so precedence, string literals and callback params that
 * shadow the name are respected.
 */

import { collectContextConsumers, isStaticRecordMember, lookupLiteralConst, readStaticRecordEntry, resolveStaticConstBinding } from '../augment-inherited-props.ts'
import { asCallbackMethodCall, CALLBACK_METHODS, freeIdentifiers, inlineBinding, isFilterCount, isSupported, mapParsedExpr, parseExpression, stringifyParsedExpr, tsNodeToParsedExpr, type ParsedExpr } from '../expression-parser.ts'
import type { ConstantInfo, ExpressionAttr, IRMetadata, ParamInfo } from '../types.ts'
import { componentBindings } from '../relocate.ts'
import { lowerCallbackMethod } from './callback-method.ts'
import { valueShape, type ValueShape } from './value-shape.ts'
import { evaluateRenderLiteral, evaluateStaticLiteral } from '../static-literal.ts'
import { joinResolvedArray } from '../ssr-defaults.ts'
import { PROPS_OBJECT_IDENTIFIER } from '../scope/binding-scope.ts'
import { flattenLiteralObjectSpreads, readLiteralMember, staticIndexKey } from '../static-const-member.ts'
import { localCallBodies, uninlinableLocalCalls, type LocalCallBody } from '../local-call-body.ts'
import { hasStableRenderValue } from '../stable-render-binding.ts'
import { templatePropReadParams } from '../props-binding.ts'

export interface ComputedConstContext {
  constants: IRMetadata['localConstants'] | undefined
  /** Signal getters and memo names: the zero-arg calls a template reads as values. */
  getters: ReadonlySet<string>
  /** Context consumers (`const theme = useContext(ThemeContext)`), which the adapter seeds itself. */
  contextConsumers: ReadonlySet<string>
  /** Consts a props destructure binds, which the adapter binds as props params. */
  propsBindings: ReadonlySet<string>
  /**
   * Component-scope names that hold a prop as passed, with the prop's
   * caller-facing key: a destructured signature param (`{ children: kids }`
   * → `kids` → `children`) or a props destructure const. Empty when the
   * props object identifier names something else.
   */
  propReads: ReadonlyMap<string, string>
  /** Component-scope local functions, which shadow a module const of the same name. */
  localFunctions: ReadonlySet<string>
  /**
   * Whether to inline every read of a static array const. Templates resolve
   * loop sources and literal members through their own lookups. A memo
   * body evaluated by the Go constructor has no such lookups and sets this.
   */
  inlineLiteralArrays: boolean
  /**
   * The functions whose zero-argument call a template reads as the
   * expression they return (`localCallBodies`, #3721).
   */
  calls: ReadonlyMap<string, LocalCallBody>
  /**
   * Typed props a template holds under their name although no component
   * binding of that name is the prop: a `(props)`-arg component's prop the
   * body never binds (`templatePropReadParams`). A const of such a name,
   * read by its name, would read the prop, so it is always inlined.
   */
  propNamed: ReadonlySet<string>
  /**
   * The functions whose zero-argument call a template cannot inline
   * (`uninlinableLocalCalls`): read as a getter, the call would render an
   * unbound name or a prop of that name, so it is refused.
   */
  uninlinableCalls: ReadonlySet<string>
  /**
   * Names the component scope lexically binds (the props object, destructured
   * and rest props, its consts, local functions, signals, memos), which
   * shadow a module binding of the same name. A module const's initializer
   * never reads one of them. A prop reachable only through the props object
   * (`function C(props: { label: string })`) binds no name.
   */
  componentNames: ReadonlySet<string>
  /** The component's props params and props object name, which type an index read (`keyedValue`). */
  props: { params: readonly ParamInfo[]; objectName: string | null }
  /** Whether a loop row or callback binds `name` where the expression is read. */
  isShadowed(name: string): boolean
  /** Whether the adapter binds the const `name` itself, so a read of it stays as written. */
  isAdapterBound(name: string): boolean
  /**
   * Whether `name` read where the expression is read is a JavaScript global:
   * bound by neither the component nor its module (`componentBindings`), nor
   * the rest props, nor an enclosing loop or callback.
   */
  isGlobal(name: string): boolean
}

/** The {@link ComputedConstContext} fields that come from the component's metadata. */
export function computedConstContext(
  metadata: IRMetadata,
  isShadowed: (name: string) => boolean,
  isAdapterBound: (name: string) => boolean = () => false,
  options: { inlineLiteralArrays?: boolean } = {},
): ComputedConstContext {
  const bindings = componentBindings(metadata)
  return {
    // JSON IR loses the contents of analyzer Sets. Treat those fields as absent.
    constants: metadata.localConstants?.map(constant =>
      constant.freeIdentifiers === undefined || constant.freeIdentifiers instanceof Set
        ? constant
        : { ...constant, freeIdentifiers: undefined },
    ),
    getters: new Set([...metadata.signals.map(s => s.getter), ...metadata.memos.map(m => m.name)]),
    contextConsumers: new Set(collectContextConsumers(metadata).map(c => c.localName)),
    propsBindings: propsBindingNames(metadata),
    propReads: propReadKeys(metadata, bindings),
    localFunctions: new Set(metadata.localFunctions.filter(f => !f.isModule).map(f => f.name)),
    inlineLiteralArrays: options.inlineLiteralArrays ?? false,
    calls: localCallBodies(metadata),
    propNamed: propNamedBindings(metadata),
    uninlinableCalls: uninlinableLocalCalls(metadata),
    componentNames: componentScopeNames(metadata),
    props: { params: metadata.propsParams, objectName: metadata.propsObjectName },
    isShadowed,
    isAdapterBound,
    isGlobal: name => !bindings.has(name) && name !== metadata.restPropsName && !isShadowed(name),
  }
}

/** {@link ComputedConstContext.propNamed}. */
function propNamedBindings(metadata: IRMetadata): Set<string> {
  if (metadata.propsObjectName === null) return new Set()
  const inScope = new Set(templatePropReadParams(metadata).map(p => p.name))
  return new Set(metadata.propsParams.filter(p => !p.isRest && !inScope.has(p.name)).map(p => p.name))
}

/**
 * Consts a props destructure binds (`const { label: text = 'none' } = props`).
 * The analyzer records each as a props param, renamed and defaulted, and the
 * adapters bind it as one: its default applies to `undefined` alone, which
 * the `??` of its recorded value would not keep on a backend whose `??`
 * also tests `''`. A const merely named like a prop
 * (`const label = props.label ?? 'Default'`, the prop itself carrying no
 * default) is not one.
 */
function propsBindingNames(metadata: IRMetadata): Set<string> {
  const names = new Set<string>()
  const props = metadata.propsObjectName
  if (!props) return names
  for (const constant of metadata.localConstants ?? []) {
    const param = metadata.propsParams.find(p => p.name === constant.name)
    const value = constant.value?.trim()
    if (!param || value === undefined) continue
    const read = `${props}.${param.sourceName ?? param.name}`
    if (value === read || (param.defaultValue !== undefined && value === `${read} ?? ${param.defaultValue}`)) {
      names.add(constant.name)
    }
  }
  return names
}

/**
 * {@link ComputedConstContext.componentNames}. Not `componentBindings`, which
 * also lists every typed prop of a props object as a `prop` binding.
 */
export function componentScopeNames(
  metadata: Pick<IRMetadata, 'propsObjectName' | 'propsParams' | 'restPropsName' | 'localConstants' | 'localFunctions' | 'signals' | 'memos'>,
): Set<string> {
  const names = new Set<string>()
  if (metadata.propsObjectName !== null) names.add(metadata.propsObjectName)
  // With no props object the signature destructures, so every param is bound.
  else for (const p of metadata.propsParams) names.add(p.name)
  if (metadata.restPropsName) names.add(metadata.restPropsName)
  for (const c of metadata.localConstants) if (!c.isModule) names.add(c.name)
  // A `function` declared in the component body carries `isModule` too
  // (`FunctionInfo.inComponentBody`); it is a component binding all the same.
  for (const f of metadata.localFunctions) if (!f.isModule || f.inComponentBody) names.add(f.name)
  for (const s of metadata.signals) {
    if (s.isModule) continue
    names.add(s.getter)
    if (s.setter) names.add(s.setter)
  }
  for (const m of metadata.memos) if (!m.isModule) names.add(m.name)
  return names
}

/**
 * {@link ComputedConstContext.propReads}: each component-scope name bound to
 * a prop as passed, with the prop's key, so a read of it can be spelled
 * `props.<key>` where a loop row or callback shadows the name. A template
 * reads that as the prop's own variable, which holds a destructure default
 * already. Only when the props object identifier `props` names the props
 * object or nothing in the component, so the spelling cannot read another
 * binding.
 */
function propReadKeys(metadata: IRMetadata, bindings: ReadonlyMap<string, unknown>): Map<string, string> {
  const reads = new Map<string, string>()
  const propsObject = metadata.propsObjectName
  // Under another props object name (`function C(p)`) the adapters do not
  // agree on what a read of `props` is, so no prop read is respelled.
  if (propsObject === null ? bindings.has(PROPS_OBJECT_IDENTIFIER) : propsObject !== PROPS_OBJECT_IDENTIFIER) return reads
  const destructures = propsBindingNames(metadata)
  for (const param of metadata.propsParams) {
    if (param.isRest) continue
    // A signature that names the props object binds no param locally; only
    // a props destructure const does.
    if (propsObject !== null && !destructures.has(param.name)) continue
    if (bindings.get(param.name) !== 'prop') continue
    reads.set(param.name, param.sourceName ?? param.name)
  }
  return reads
}

/** Upper bound on const-of-const chains, a guard against a malformed cycle. */
const MAX_DEPTH = 16

/**
 * `expr` with each read of a computed const replaced by its initializer,
 * repeated so a const read inside an initializer is replaced too.
 */
export function inlineComputedConsts(expr: ParsedExpr, ctx: ComputedConstContext | null): ParsedExpr {
  if (!ctx || (!ctx.constants?.length && ctx.calls.size === 0 && ctx.uninlinableCalls.size === 0)) return expr
  let current = expr
  for (let depth = 0; depth < MAX_DEPTH; depth++) {
    const next = inlineOnce(current, ctx)
    if (next === current) return current
    current = next
  }
  return current
}

function inlineOnce(expr: ParsedExpr, ctx: ComputedConstContext): ParsedExpr {
  const free = freeIdentifiers(expr)
  if (!free) return expr
  let result = expr
  for (const name of free) {
    const call = callBody(name, ctx)
    if (call) {
      result = inlineZeroArgCalls(result, name, call)
      continue
    }
    if (ctx.uninlinableCalls.has(name) && !ctx.isShadowed(name)) {
      result = inlineZeroArgCalls(result, name, uninlinableCall(name))
      continue
    }
    const rewritten = inlineAggregateRead(result, name, ctx)
    if (rewritten !== null) {
      result = rewritten
      continue
    }
    result = inlineConstRead(result, name, ctx)
  }
  return result
}

/**
 * A child prop can carry a whole aggregate through the adapter's value emitter.
 * Use the same resolution as other template positions.
 */
export function inlineChildPropConst(
  expr: ParsedExpr | undefined,
  ctx: ComputedConstContext | null,
): ParsedExpr | null {
  if (expr?.kind !== 'identifier' || !ctx) return null
  const result = inlineAggregateRead(expr, expr.name, ctx)
  return result === expr ? null : result
}

function inlineAggregateRead(expr: ParsedExpr, name: string, ctx: ComputedConstContext): ParsedExpr | null {
  const members = substituteReadableMembers(expr, name, ctx)
  if (members) return members

  const object = objectConstInitializer(name, ctx)
  const projected = object && projectObjectReads(expr, name, object, ctx)
  if (projected) return projected
  const constant = reactiveAggregate(name, ctx)
  if (!constant) return object ? expr : null

  const init = constant.parsed
  // An unsupported subtree already reaches the emitter's refusal. A binding
  // that cannot be carried to the use site must reach that same refusal.
  const resolved = freeIdentifiers(init) === null ? init : constValue(constant, ctx, ctx.isShadowed, 0, true)
  if (init.kind === 'object-literal') {
    const members = projectAggregateMembers(expr, name, init, resolved, ctx)
    if (members) return members
  }
  const value = resolved && inlineBinding(expr, name, resolved)
  return value ?? inlineBinding(expr, name, {
    kind: 'unsupported', raw: name, reason: `Cannot materialize aggregate '${name}' in this template scope`,
  })
}

/**
 * A const some of whose members no projection reaches: an object literal with
 * a method, a getter or a computed key has no tree (`opaque`), and an entry
 * running a callback the parser cannot read leaves the tree with no free
 * names (`unprojectable`). A template has no binding for either, so a read off
 * one renders empty unless {@link substituteReadableMembers} gives it a value
 * (#4159).
 */
function unreadableLiteral(name: string, ctx: ComputedConstContext): { constant: ConstantInfo; init: ParsedExpr; unprojectable: boolean } | null {
  if (ctx.componentNames.has(name) && !componentConst(name, ctx)) return null
  const constant = resolveStaticConstBinding(name, ctx.constants, n => ctx.isShadowed(n))
  const init = constant?.parsed
  if (!constant || !init || constant.renderValue || constant.systemConstructKind) return null
  if (ctx.isShadowed(name) || ctx.getters.has(name) || ctx.contextConsumers.has(name) || ctx.propsBindings.has(name)) return null
  if (ctx.isAdapterBound(name)) return null
  const opaque = init.kind === 'unsupported' && !!init.dataLiteral
  const unprojectable = !!constant.containsArrow && isAggregate(init) && runsCallbackMethod(init) && freeIdentifiers(init) === null
  return opaque || unprojectable ? { constant, init, unprojectable } : null
}

/**
 * The shape of what reading the member `keys` of the const `name`, still
 * written after inlining, evaluates to in JavaScript, when that read is one
 * the server render gets wrong: a getter, a call of a method, or an entry
 * computed by a callback nothing can inline. `null` for every other member (a
 * function handed on, a key no one can resolve), which is left as it is.
 */
export function unreadableMemberShape(name: string, keys: readonly string[], called: boolean, ctx: ComputedConstContext): ValueShape | null {
  const literal = unreadableLiteral(name, ctx)
  if (!literal) return null
  if (literal.unprojectable) {
    let value: ParsedExpr | undefined = literal.init
    for (const key of keys) value = value?.kind === 'object-literal' ? literalValues(value)?.get(key) : undefined
    const unreadable = !!value && value.kind !== 'arrow' && runsCallbackMethod(value) &&
      (freeIdentifiers(value) === null || !isLowerableValue(value, ctx))
    return unreadable ? valueShape(value!) : null
  }
  const entry = readStaticRecordEntry(name, keys, ctx.constants, n => ctx.isShadowed(n))
  if (!isStaticRecordMember(entry) || (entry.member === 'function' && !called)) return null
  return entry.returns ? valueShape(tsNodeToParsedExpr(entry.returns)) : 'unknown'
}

/**
 * The shape of the whole const `name`, still written after inlining, when it
 * is computed by a callback nothing can inline, else `null`.
 */
export function unreadableCallbackShape(name: string, ctx: ComputedConstContext): ValueShape | null {
  const constant = componentConst(name, ctx)
  const init = constant?.parsed
  if (!constant || !init || isAggregate(init) || !isCallbackComputedConst(constant, init) || !runsCallbackMethod(init)) return null
  if (ctx.isShadowed(name) || ctx.getters.has(name) || ctx.contextConsumers.has(name) || ctx.isAdapterBound(name)) return null
  return valueShape(init)
}

/**
 * `expr` with each member read off an {@link unreadableLiteral} that a
 * template can still compute replaced by its value, or `null` when there is
 * none: a scalar entry read from the source (`readStaticRecordEntry`), or,
 * beside an unreadable callback, the entry's own expression resolved where
 * the const is declared. Every other read stays as written, and
 * `checkUnreadableReads` refuses it where the server render needs it.
 */
function substituteReadableMembers(expr: ParsedExpr, name: string, ctx: ComputedConstContext): ParsedExpr | null {
  const literal = unreadableLiteral(name, ctx)
  if (!literal) return null
  let changed = false
  const result = mapParsedExpr(expr, (e, enclosing) => {
    if (enclosing.has(name)) return null
    const keys = memberKeys(e, name)
    const value = keys && (scalarEntry(name, keys, ctx) ?? (literal.unprojectable ? resolvedEntry(literal, keys, ctx, enclosing) : null))
    if (!value) return null
    changed = true
    return value
  }, undefined, 'preserve')
  return changed ? result : null
}

/** The keys a member chain rooted at `name` reads (`name.a['b']` → `a`, `b`), or `null` for any other expression. */
function memberKeys(expr: ParsedExpr, name: string): string[] | null {
  const keys: string[] = []
  let current = expr
  while (current.kind === 'member' || current.kind === 'index-access') {
    const key = current.kind === 'member' ? current.property : staticIndexKey(current.index)
    if (key === null) return null
    keys.unshift(key)
    current = current.object
  }
  return keys.length > 0 && current.kind === 'identifier' && current.name === name ? keys : null
}

/** A string, number, boolean or nullish entry, read from the const's source. */
function scalarEntry(name: string, keys: readonly string[], ctx: ComputedConstContext): ParsedExpr | null {
  const entry = readStaticRecordEntry(name, keys, ctx.constants, n => ctx.isShadowed(n))
  if (entry === 'absent') return { kind: 'identifier', name: 'undefined' }
  if (entry === null || typeof entry === 'string' || isStaticRecordMember(entry)) return null
  const value = tsNodeToParsedExpr(entry)
  if (value.kind === 'literal') return value
  if (value.kind === 'identifier' && value.name === 'undefined') return value
  return value.kind === 'unary' && value.op === '-' && value.argument.kind === 'literal' ? value : null
}

/** The expression an entry of a parsed literal holds, resolved in the const's scope, when the shared gate can lower it. */
function resolvedEntry(
  { constant, init }: { constant: ConstantInfo; init: ParsedExpr },
  keys: readonly string[],
  ctx: ComputedConstContext,
  enclosing: ReadonlySet<string>,
): ParsedExpr | null {
  let value: ParsedExpr | undefined = init
  for (const key of keys) value = value?.kind === 'object-literal' ? literalValues(value)?.get(key) : undefined
  if (!value || value.kind === 'arrow' || freeIdentifiers(value) === null) return null
  const resolved = resolveInitializer(value, ctx, n => ctx.isShadowed(n) || enclosing.has(n), constant.isModule ? 'module' : 'component', 0, true)
  return resolved && isLowerableValue(resolved, ctx) ? resolved : null
}

/** A projected member owes only the bindings its own value reaches. */
function projectAggregateMembers(
  expr: ParsedExpr, name: string, init: ObjectLiteral, resolved: ParsedExpr | null, ctx: ComputedConstContext,
): ParsedExpr | null {
  if (resolved?.kind === 'object-literal') {
    const projected = projectObjectReads(expr, name, flattenLiteralObjectSpreads(resolved), ctx)
    if (projected) return projected
  }
  return projectObjectReads(expr, name, flattenLiteralObjectSpreads(init), ctx, (value, enclosing) =>
    resolveInitializer(value, ctx, key => ctx.isShadowed(key) || enclosing.has(key), 'component', 0, true))
}

function isAggregate(init: ParsedExpr | undefined): init is ObjectLiteral | Extract<ParsedExpr, { kind: 'array-literal' }> {
  return init?.kind === 'object-literal' || init?.kind === 'array-literal'
}

/** Static literals keep their existing adapter lookup and identity paths. */
function reactiveAggregate(name: string, ctx: ComputedConstContext): (ConstantInfo & { parsed: ParsedExpr }) | null {
  if (ctx.isAdapterBound(name)) return null
  const constant = resolveStaticConstBinding(name, ctx.constants, ctx.isShadowed)
  if (!constant || constant.isModule || !isAggregate(constant.parsed)) return null
  return readsGetter(constant, ctx, new Set()) ? { ...constant, parsed: constant.parsed } : null
}

function readsGetter(constant: ConstantInfo, ctx: ComputedConstContext, seen: Set<ConstantInfo>): boolean {
  if (!constant.parsed || seen.has(constant)) return false
  seen.add(constant)
  const free = freeIdentifiers(constant.parsed) ?? constant.freeIdentifiers ?? []
  for (const name of free) {
    if (ctx.getters.has(name)) return true
    const dependency = componentConst(name, ctx)
    if (dependency && readsGetter(dependency, ctx, seen)) return true
  }
  return false
}

function inlineConstRead(expr: ParsedExpr, name: string, ctx: ComputedConstContext): ParsedExpr {
  const array = arrayConstInitializer(name, ctx)
  if (array && !ctx.inlineLiteralArrays && evaluateStaticLiteral(array) !== null) {
    return inlineStaticArrayMethodReceiver(expr, name, array, ctx)
  }
  const init = array ?? inlinableInitializer(name, ctx)
  if (!init) return expr
  const result = inlineBinding(expr, name, init) ?? inlineUnderCallbacks(expr, name, init, ctx) ?? expr
  if (init.kind === 'array-literal' && componentConst(name, ctx)?.renderValue === init) {
    return foldRenderArrayJoins(result, init, ctx)
  }
  return result
}

/** A join or a closed membership test reads the static array itself. */
function inlineStaticArrayMethodReceiver(
  expr: ParsedExpr,
  name: string,
  array: ParsedExpr,
  ctx: ComputedConstContext,
): ParsedExpr {
  let changed = false
  const replace = (node: ParsedExpr, enclosing: ReadonlySet<string>): ParsedExpr | null => {
    if (node.kind !== 'array-method' || (node.method !== 'join' && node.method !== 'includes')) return null
    if (enclosing.has(name)) return null
    const object = replaceArrayReceiver(node.object, name, array)
    if (object === node.object) return null
    const args = staticArrayMethodArgs(node, ctx, enclosing)
    if (!args) return null
    changed = true
    const inlined = mapParsedExpr({ ...node, object, args }, replace, enclosing)
    return inlined.kind === 'array-method' ? foldStaticArrayJoin(inlined) ?? inlined : inlined
  }
  const result = mapParsedExpr(expr, replace)
  return changed ? result : expr
}

/** Resolve readable constants before deciding if a membership needle needs a runtime binding. */
function staticArrayMethodArgs(
  call: Extract<ParsedExpr, { kind: 'array-method' }>,
  ctx: ComputedConstContext,
  enclosing: ReadonlySet<string>,
): ParsedExpr[] | null {
  if (call.method === 'join') return call.args
  const [needle, ...rest] = call.args
  const free = freeIdentifiers(needle)
  if (!free) return null
  if (free.size === 0) return call.args
  const resolved = mapParsedExpr(needle, (node, inner) => {
    if (node.kind !== 'identifier' || inner.has(node.name) || ctx.isShadowed(node.name)) return null
    // Resolve the initializer's free names in its declaration scope.
    return componentScopeValue(node.name, ctx, () => true, 0)
  }, enclosing)
  return freeIdentifiers(resolved)?.size === 0 ? [resolved, ...rest] : null
}

/** A static join of primitive elements can carry its string result directly. */
function foldStaticArrayJoin(call: Extract<ParsedExpr, { kind: 'array-method' }>): ParsedExpr | null {
  if (call.method !== 'join' || call.args.length > 1) return null
  const array = staticJoinReceiver(call.object)
  if (!array || !array.every(isJoinableLiteral)) return null
  const separator = call.args[0] ? evaluateStaticLiteral(call.args[0]) : { value: undefined }
  if (!separator || (separator.value !== null && typeof separator.value === 'object')) return null
  const value = array.join(separator.value === undefined ? undefined : String(separator.value))
  return { kind: 'literal', literalType: 'string', value }
}

function isJoinableLiteral(value: unknown): boolean {
  if (Array.isArray(value)) return value.every(isJoinableLiteral)
  return value === null || typeof value !== 'object'
}

/** Evaluate a literal receiver through the array operations a join can fold. */
function staticJoinReceiver(expr: ParsedExpr): unknown[] | null {
  const value = evaluateStaticLiteral(expr)?.value
  if (Array.isArray(value)) return value
  if (expr.kind !== 'array-method') return null
  if (expr.method === 'slice') return staticSliceReceiver(expr.object, expr.args)
  if (expr.method !== 'flat' || expr.depthExpr) return null
  const depth = expr.flatDepth === 'infinity' ? Infinity : expr.flatDepth
  return staticJoinReceiver(expr.object)?.flat(depth) ?? null
}

function staticSliceReceiver(object: ParsedExpr, args: ParsedExpr[]): unknown[] | null {
  const indices = args.map(arg => evaluateStaticLiteral(arg)?.value)
  if (!indices.every((index): index is number => typeof index === 'number')) return null
  const [start, end] = indices
  return staticJoinReceiver(object)?.slice(start, end) ?? null
}

/** A method such as `join` can consume the result of another method call. */
function replaceArrayReceiver(receiver: ParsedExpr, name: string, array: ParsedExpr): ParsedExpr {
  if (receiver.kind === 'identifier' && receiver.name === name) return array
  if (receiver.kind === 'array-method') {
    const object = replaceArrayReceiver(receiver.object, name, array)
    return object === receiver.object ? receiver : { ...receiver, object }
  }
  if (receiver.kind !== 'call' || receiver.callee.kind !== 'member') return receiver
  const object = replaceArrayReceiver(receiver.callee.object, name, array)
  return object === receiver.callee.object ? receiver : { ...receiver, callee: { ...receiver.callee, object } }
}

/** Evaluate projections whose template runtimes use different string coercion. */
function foldRenderArrayJoins(expr: ParsedExpr, array: ParsedExpr, ctx: ComputedConstContext): ParsedExpr {
  const elements = evaluateRenderLiteral(array)?.value
  if (!Array.isArray(elements)) return expr
  const compileTime = { ...ctx, isAdapterBound: () => false }
  return mapParsedExpr(expr, (node, enclosing) => {
    if (node.kind !== 'array-method' || node.method !== 'join' || node.object !== array) return null
    const [first, ...rest] = node.args
    const evaluate = (arg: ParsedExpr) => {
      const resolved = resolveInComponentScope(arg, compileTime, name => !enclosing.has(name) && !ctx.isShadowed(name))
      return resolved && evaluateRenderLiteral(resolved)
    }
    const separator = first ? evaluate(first)?.value : ','
    const value = typeof separator === 'string' && rest.every(evaluate)
      ? joinResolvedArray(elements, separator)
      : undefined
    return value === undefined
      ? { kind: 'unsupported', raw: stringifyParsedExpr(node), reason: 'The static array join requires a provable separator and element string conversion' }
      : { kind: 'literal', literalType: 'string', value }
  })
}

/**
 * What a zero-argument call of `name` returns, resolved in the scope the
 * function is declared in, or `null` when a call of it stays as written: a
 * loop row or callback binds the name where the expression is read, or the
 * adapter binds it itself.
 */
function callBody(name: string, ctx: ComputedConstContext): ParsedExpr | null {
  const call = ctx.calls.get(name)
  if (!call || ctx.isShadowed(name) || (ctx.isAdapterBound(name) && !ctx.propNamed.has(name))) return null
  return resolveInitializer(call.body, ctx, n => ctx.isShadowed(n), call.scope)
}

/** The refusal a zero-argument call of the function `name` reads as ({@link ComputedConstContext.uninlinableCalls}). */
function uninlinableCall(name: string): ParsedExpr {
  return {
    kind: 'unsupported',
    raw: `${name}()`,
    reason: `'${name}' is a function a template cannot call: only one that takes no parameters and whose body is a single 'return <expr>' is read in a template, as the expression it returns`,
  }
}

/**
 * `expr` with each zero-argument call of `name` replaced by `body`, except
 * where an enclosing callback binds `name` (the call is the param's) or one
 * of `body`'s free names (the substitution would read the param).
 */
function inlineZeroArgCalls(expr: ParsedExpr, name: string, body: ParsedExpr): ParsedExpr {
  // A refusal reads nothing; any other body whose names are unknown stays out.
  const bodyFree = body.kind === 'unsupported' ? new Set<string>() : freeIdentifiers(body)
  if (!bodyFree) return expr
  return mapParsedExpr(expr, (e, enclosing) => {
    if (e.kind !== 'call' || e.args.length > 0 || e.callee.kind !== 'identifier' || e.callee.name !== name) return null
    if (enclosing.has(name) || [...bodyFree].some(n => enclosing.has(n))) return null
    return body
  })
}

/**
 * {@link inlineBinding} for an initializer a callback param inside `expr`
 * would capture (`rows.filter(a => a !== b)` with `const b = a`): the
 * initializer resolved in the component scope first
 * ({@link resolveInComponentScope}), so none of its free names is one the
 * expression's callbacks bind.
 */
function inlineUnderCallbacks(expr: ParsedExpr, name: string, init: ParsedExpr, ctx: ComputedConstContext): ParsedExpr | null {
  const params = arrowParamNames(expr)
  if (params.size === 0) return null
  const resolved = resolveInComponentScope(init, ctx, n => params.has(n) || ctx.isShadowed(n))
  return resolved ? inlineBinding(expr, name, resolved) : null
}

/** Every param name an arrow anywhere in `expr` binds. */
function arrowParamNames(expr: ParsedExpr): Set<string> {
  const names = new Set<string>()
  const visit = (node: unknown): void => {
    if (node === null || typeof node !== 'object') return
    if (Array.isArray(node)) {
      node.forEach(visit)
      return
    }
    const e = node as ParsedExpr
    if (e.kind === 'arrow') for (const p of e.params) names.add(p)
    if (e.kind === 'arrow') return visit(e.body)
    for (const value of Object.values(e)) visit(value)
  }
  visit(expr)
  return names
}

/** The scope a const's initializer is written in, which its free names resolve against. */
type InitScope = 'component' | 'module'

/**
 * `init`, an initializer written in `scope`, with each free name replaced
 * where reading it at the use site would reach a different binding: one
 * `captured` holds there (a loop row or callback binds it), or, for a module
 * const's initializer, one the component scope binds. The name becomes what
 * it holds in `scope`: a computed or literal const its own initializer,
 * resolved the same way (`const a = children; const b = a` read in
 * `rows.map(a => …{b}…)` reads `children`), and a component-scope prop
 * binding `props.<key>`, which the adapters read as the prop wherever a row
 * rebinds its bare name (#3696). `null` when such a name holds anything
 * else, or when `props` itself is captured.
 */
function resolveInitializer(
  init: ParsedExpr,
  ctx: ComputedConstContext,
  captured: (name: string) => boolean,
  scope: InitScope,
  depth = 0,
  whole = false,
): ParsedExpr | null {
  const free = freeIdentifiers(init)
  if (!free || depth >= MAX_DEPTH) return null
  if (scope === 'module' && [...free].some(name => unboundModuleValue(name, ctx))) return null
  let result = init
  for (const name of free) {
    const dependency = whole ? unboundConstDependency(name, ctx, scope) : undefined
    if (!dependency && !captured(name) && !(scope === 'module' && ctx.componentNames.has(name))) continue
    const value = dependency
      ? constValue(dependency, ctx, captured, depth, whole)
      : scope === 'module' ? moduleScopeValue(name, ctx, captured, depth) : componentScopeValue(name, ctx, captured, depth)
    const next = value ? inlineBinding(result, name, value) : null
    if (!next) return null
    result = next
  }
  return result
}

function unboundConstDependency(name: string, ctx: ComputedConstContext, scope: InitScope): ConstantInfo | undefined {
  if (scope === 'module') return moduleConst(name, ctx)
  if (ctx.isAdapterBound(name) || ctx.propsBindings.has(name) || ctx.contextConsumers.has(name)) return undefined
  return ctx.componentNames.has(name) ? componentConst(name, ctx) : moduleConst(name, ctx)
}

/** {@link resolveInitializer} for an initializer written in the component scope. */
function resolveInComponentScope(init: ParsedExpr, ctx: ComputedConstContext, captured: (name: string) => boolean): ParsedExpr | null {
  return resolveInitializer(init, ctx, captured, 'component')
}

/** What the component-scope name `name` holds, for {@link resolveInitializer}. */
function componentScopeValue(
  name: string,
  ctx: ComputedConstContext,
  captured: (name: string) => boolean,
  depth: number,
): ParsedExpr | null {
  if (ctx.getters.has(name) || ctx.contextConsumers.has(name) || ctx.localFunctions.has(name)) return null
  if (ctx.isAdapterBound(name)) return null
  const key = ctx.propReads.get(name)
  if (key !== undefined) {
    if (captured(PROPS_OBJECT_IDENTIFIER)) return null
    return { kind: 'member', object: { kind: 'identifier', name: PROPS_OBJECT_IDENTIFIER }, property: key, computed: false, optional: false }
  }
  // Any other component binding of the name is not a const this can read.
  if (ctx.componentNames.has(name) && !componentConst(name, ctx)) return null
  return constValue(componentConst(name, ctx) ?? moduleConst(name, ctx), ctx, captured, depth)
}

/**
 * What the module-scope name `name` holds, for {@link resolveInitializer}:
 * only a module const, whatever the component scope binds by that name.
 * `isAdapterBound` names a component-scope binding, so it does not apply.
 */
function moduleScopeValue(
  name: string,
  ctx: ComputedConstContext,
  captured: (name: string) => boolean,
  depth: number,
): ParsedExpr | null {
  return constValue(moduleConst(name, ctx), ctx, captured, depth)
}

/** A const's initializer resolved in the scope it is declared in, or `null` when it is not one a template can inline. */
function constValue(
  constant: ConstantInfo | undefined,
  ctx: ComputedConstContext,
  captured: (name: string) => boolean,
  depth: number,
  whole = false,
): ParsedExpr | null {
  const init = constant?.parsed
  // A props destructure const is the component's; a module const of that name is not one.
  if (!constant || (!constant.isModule && ctx.propsBindings.has(constant.name))) return null
  if (constant.renderValue) return constant.renderValue
  if (!init) return null
  const literal = lookupLiteralConst(constant.name, [constant], () => false) !== null
  const getters = constant.isModule ? new Set<string>() : ctx.getters
  if (!literal && !canInlineConstValue(constant, init, whole)) return null
  const resolved = resolveInitializer(init, ctx, captured, constant.isModule ? 'module' : 'component', depth + 1, whole)
  // A settled getter alias is readable as its declaration-scope getter.
  return resolved && (literal || callsOnlyReadable(whole ? resolved : init, constant, getters, ctx)) ? resolved : null
}

function canInlineConstValue(constant: ConstantInfo, init: ParsedExpr, whole: boolean): boolean {
  if (whole && isAggregate(init)) return hasStableRenderValue(constant) && !constant.systemConstructKind && !constant.isJsx
  return isPlainComputedConst(constant, init)
}

/** The component-scope const `name`. */
function componentConst(name: string, ctx: ComputedConstContext): ConstantInfo | undefined {
  return ctx.constants?.find(c => c.name === name && !c.isModule)
}

function unboundModuleValue(name: string, ctx: ComputedConstContext): boolean {
  const constant = moduleConst(name, ctx)
  return constant !== undefined && !hasStableRenderValue(constant)
}

/** The module-scope const `name`. */
function moduleConst(name: string, ctx: ComputedConstContext): ConstantInfo | undefined {
  return ctx.constants?.find(c => c.name === name && c.isModule)
}

/**
 * An `{expr}` attribute value read through {@link inlineComputedConsts}, so
 * the attribute's own plan (a nullable prop read drops the attribute) sees
 * the const's initializer, not its name: `title={label}` with
 * `const label = props.label ?? 'Default'` is not a bare read of `label`.
 */
export function inlineComputedConstAttr(value: ExpressionAttr, ctx: ComputedConstContext | null): ExpressionAttr {
  if (!ctx) return value
  const parsed = value.parsed ?? parseExpression(value.expr.trim())
  const inlined = inlineComputedConsts(parsed, ctx)
  if (inlined === parsed) return value
  // `templateExpr` and `parts` are derived from the original `expr`; dropped
  // so no consumer reads the const's name through them.
  return { ...value, expr: stringifyParsedExpr(inlined), parsed: inlined, templateExpr: undefined, parts: undefined }
}

/** The initializer of a const read `name` stands for, or `null` when the read stays as it is. */
function inlinableInitializer(name: string, ctx: ComputedConstContext): ParsedExpr | null {
  // A component-scope binding of the name shadows a module const.
  const constant = componentConst(name, ctx) ?? (ctx.componentNames.has(name) ? undefined : moduleConst(name, ctx))
  const init = constant?.parsed
  if (!constant) return null
  if (ctx.isShadowed(name) || ctx.getters.has(name) || ctx.contextConsumers.has(name) || ctx.propsBindings.has(name)) return null
  // Spelled by its name, a const named like a prop the template holds under
  // that name would read the prop (#3721).
  const readsAsProp = ctx.propNamed.has(name)
  if (!readsAsProp && ctx.isAdapterBound(name)) return null
  if (constant.renderValue) return constant.renderValue
  if (!init) return null
  if (!isPlainComputedConst(constant, init)) return null
  // An adapter already inlines a literal const in its own syntax.
  if (!readsAsProp && lookupLiteralConst(name, [constant], ctx.isShadowed) !== null) return null
  if (!callsOnlyReadable(init, constant, ctx.getters, ctx)) return null
  // A free name the read site rebinds would be captured by the substitution:
  // it is read as what it holds where the const is declared instead.
  const resolved = resolveInitializer(init, ctx, n => ctx.isShadowed(n), constant.isModule ? 'module' : 'component')
  if (!constant.containsArrow) return resolved
  // A value some adapter cannot lower (a function it holds, a callback the
  // evaluator cannot run) stays as written, as does one still reading an array or object
  // by name; `checkUnreadableReads` refuses it where the server render needs
  // it. A filter count keeps its own refusal from the adapter.
  if (!resolved || (!isFilterCount(init) && !isLowerableValue(resolved, ctx))) return null
  return readsUnboundAggregate(resolved, ctx) ? null : resolved
}

/**
 * Whether `expr`, fully inlined, still reads an array or object const by name.
 * A callback method over one (`ROWS.reduce(…)`, `rows.find(…)`) has no lookup
 * in a template, so a callback-computed const inlined to it would render a
 * wrong value in place of an empty one.
 */
function readsUnboundAggregate(expr: ParsedExpr, ctx: ComputedConstContext): boolean {
  return [...(freeIdentifiers(inlineComputedConsts(expr, ctx)) ?? [])].some(name => {
    if (ctx.isShadowed(name) || ctx.isAdapterBound(name) || ctx.propsBindings.has(name)) return false
    const constant = componentConst(name, ctx) ?? (ctx.componentNames.has(name) ? undefined : moduleConst(name, ctx))
    return !!constant && !constant.propsDestructure && isAggregate(constant.parsed)
  })
}

/**
 * Whether the component const computes its value by running a callback array
 * method (`const joined = b.map(s => s).join('')`). No backend binds such a
 * const, so each read of it is inlined like any computed const, or refused
 * where the server render needs it (`checkUnreadableReads`); left as written
 * it renders empty (#4159). A const holding a function some other way (an
 * IIFE, which has its own diagnostic, or an object a factory builds around
 * handlers) and a props destructure binding, which the adapters bind with its
 * default applied, are not one. An initializer the parser cannot read at all
 * counts, since what it runs is unknown.
 */
function isCallbackComputedConst(constant: ConstantInfo, init: ParsedExpr): boolean {
  if (!constant.containsArrow || constant.isModule || constant.propsDestructure) return false
  if (constant.isJsx || constant.isJsxFunction || constant.isFunctionValue) return false
  if (constant.systemConstructKind || constant.callsFunctionLiteral) return false
  return init.kind === 'unsupported' ? !init.dataLiteral : runsCallbackMethod(init)
}

/**
 * Whether every adapter lowers `expr`: the shared support gate passes, and no
 * callback method in it gets a refusing plan (`lowerCallbackMethod`, the
 * decision the adapters spell). Inlined where one refuses, a value a provider
 * or a child is only handed would fail a build the server never needed it for.
 */
function isLowerableValue(expr: ParsedExpr, ctx: ComputedConstContext): boolean {
  if (!isSupported(expr).supported) return false
  let lowers = true
  const visit = (node: unknown): void => {
    if (!lowers || node === null || typeof node !== 'object') return
    if (Array.isArray(node)) {
      node.forEach(visit)
      return
    }
    const call = asCallbackMethodCall(node as ParsedExpr)
    if (call) {
      const plan = lowerCallbackMethod(call.method, call.arrow, call.args, { adapterName: 'template' }, ctx.props.objectName ?? PROPS_OBJECT_IDENTIFIER)
      lowers = plan.kind !== 'refuse'
      // A callback body is the evaluator's, which the plan has judged.
      visit(call.object)
      call.args.forEach(visit)
      return
    }
    Object.values(node).forEach(visit)
  }
  visit(expr)
  return lowers
}

/** Whether evaluating `expr` hands a callback to an array method (or to `Array.from`). */
function runsCallbackMethod(expr: ParsedExpr): boolean {
  let runs = false
  const visit = (node: unknown): void => {
    if (runs || node === null || typeof node !== 'object') return
    if (Array.isArray(node)) {
      node.forEach(visit)
      return
    }
    const e = node as ParsedExpr
    if (e.kind === 'array-method') runs = CALLBACK_METHODS.has(e.method)
    else if (e.kind === 'call' && e.callee.kind === 'member' && e.args.length > 0) {
      const { object, property } = e.callee
      runs = CALLBACK_METHODS.has(property) || (property === 'from' && object.kind === 'identifier' && object.name === 'Array')
    }
    Object.values(e).forEach(visit)
  }
  visit(expr)
  return runs
}

/**
 * A `const` holding a value computed by an expression, as opposed to a
 * function, JSX, a static object or array the adapters resolve through their
 * own lookups, or a runtime construct. A component let can qualify after
 * source folding removes its render-time assignments
 * (`fold-render-reassignments.ts`, #3501).
 */
function isPlainComputedConst(constant: ConstantInfo, init: ParsedExpr): boolean {
  if (!hasStableRenderValue(constant)) return false
  if (constant.isJsx || constant.isJsxFunction || constant.isFunctionValue) return false
  if (constant.containsArrow && !isCallbackComputedConst(constant, init)) return false
  if (constant.systemConstructKind) return false
  return isComputedValue(init)
}

function isComputedValue(init: ParsedExpr): boolean {
  if (init.kind === 'call' && init.callee.kind === 'identifier' && init.callee.name === 'useContext') return false
  return init.kind !== 'object-literal' && init.kind !== 'array-literal' && init.kind !== 'unsupported'
}

/**
 * Whether every zero-arg identifier call in `init` is a signal or memo read.
 * Any other one (`const label = makeLabel()`) is an opaque accessor: inlined,
 * it would read as a getter of the helper's name, so the const keeps its own
 * refusal path instead.
 */
function callsOnlyGetters(init: ParsedExpr, getters: ReadonlySet<string>): boolean {
  let ok = true
  const visit = (node: unknown): void => {
    if (!ok || node === null || typeof node !== 'object') return
    if (Array.isArray(node)) {
      node.forEach(visit)
      return
    }
    const e = node as ParsedExpr
    if (e.kind === 'call' && e.callee.kind === 'identifier' && e.args.length === 0 && !getters.has(e.callee.name)) {
      ok = false
      return
    }
    if (e.kind === 'arrow') return visit(e.body)
    for (const value of Object.values(e)) visit(value)
  }
  visit(init)
  return ok
}

/**
 * {@link callsOnlyGetters} for the initializer of `constant`, also admitting
 * a call of a local function a template inlines (`const initial = value()`,
 * #3721): inlined with the initializer, the call is replaced by what the
 * function returns. Only a name denoting the same function where the const
 * is declared as in the component scope the markup reads it from: any
 * inlinable function for a component const, a module one for a module const.
 */
function callsOnlyReadable(init: ParsedExpr, constant: ConstantInfo, getters: ReadonlySet<string>, ctx: ComputedConstContext): boolean {
  const readable = new Set(getters)
  for (const [name, call] of ctx.calls) {
    if (!constant.isModule || call.scope === 'module') readable.add(name)
  }
  return callsOnlyGetters(init, readable)
}

/**
 * The initializer of a `const` holding an array literal that a read of `name`
 * stands for (`const local = [...b, 'z']`, `const pair = [props.a, 'z']`),
 * resolved in the scope the const is declared in, or `null` when the read
 * stays as it is. A template has no binding for the const, so a read of its
 * `length`, an index or a method rendered an unbound name (#3954): inlined,
 * the adapter lowers the literal like one written in place, or refuses what
 * it cannot lower (an element spread, BF101).
 *
 * The same visibility rules as {@link objectConstInitializer}.
 */
function arrayConstInitializer(name: string, ctx: ComputedConstContext): ParsedExpr | null {
  if (ctx.componentNames.has(name) && !componentConst(name, ctx)) return null
  const constant = resolveStaticConstBinding(name, ctx.constants, n => ctx.isShadowed(n))
  const init = constant?.parsed
  if (!constant || init?.kind !== 'array-literal' || constant.systemConstructKind || constant.isJsx) return null
  if (constant.containsArrow && !(isCallbackComputedConst(constant, init) && isLowerableValue(init, ctx))) return null
  if (ctx.isShadowed(name) || ctx.getters.has(name) || ctx.contextConsumers.has(name) || ctx.propsBindings.has(name)) return null
  if (ctx.isAdapterBound(name)) return null
  if (!callsOnlyReadable(init, constant, ctx.getters, ctx)) return null
  // An element no template lowers (a spread, `[...b, 'z']`) leaves the free
  // names unknown: the literal is read as written, and the adapter refuses
  // the read where it lowers it.
  const resolved = freeIdentifiers(init) === null ? init : resolveInitializer(init, ctx, n => ctx.isShadowed(n), constant.isModule ? 'module' : 'component')
  if (resolved?.kind !== 'array-literal') return null
  return resolved
}

/**
 * The initializer of a `const` holding an object literal (`const flags = { a:
 * n > 1, label: 'L' + n }`, `const labels = { ok: 'Fine', err: 'Broken' }`)
 * that a read of `name` stands for, resolved in the scope the const is
 * declared in, or `null` when the read stays as it is. The same visibility
 * rules as {@link inlinableInitializer}, with the const a read reaches decided
 * by `resolveStaticConstBinding`; the literal must list plain
 * `key: value` entries only (no spread), so each key's value is known.
 */
function objectConstInitializer(name: string, ctx: ComputedConstContext): ObjectLiteral | null {
  if (ctx.componentNames.has(name) && !componentConst(name, ctx)) return null
  const constant = resolveStaticConstBinding(name, ctx.constants, n => ctx.isShadowed(n))
  const init = constant?.parsed
  if (!constant || init?.kind !== 'object-literal' || constant.systemConstructKind) return null
  if (literalValues(init) === null) return null
  if (ctx.isShadowed(name) || ctx.getters.has(name) || ctx.contextConsumers.has(name) || ctx.propsBindings.has(name)) return null
  if (ctx.isAdapterBound(name)) return null
  if (!callsOnlyGetters(init, constant.isModule ? new Set() : ctx.getters)) return null
  const resolved = resolveInitializer(init, ctx, n => ctx.isShadowed(n), constant.isModule ? 'module' : 'component')
  return resolved?.kind === 'object-literal' ? resolved : null
}

/**
 * `expr` with each read of a property of the object const `name` replaced by
 * what JS reads there (#3844): `flags.label` by the value the literal gives
 * `label` (`undefined` for a key it does not list), and `labels[kind]` by
 * the conditional that picks the value of the key `kind` equals
 * ({@link keyedValue}). A const that holds an object has no binding in a
 * template, the same as a computed const.
 *
 * An index whose keys are not all known at compile time is read off the
 * literal itself, which the adapter refuses (BF101). `null` (the read stays
 * as written) when `expr` reads `name` whole or reads a key
 * `Object.prototype` holds.
 */
function projectObjectReads(
  expr: ParsedExpr,
  name: string,
  object: ObjectLiteral,
  ctx: ComputedConstContext,
  atUseSite?: (value: ParsedExpr, enclosing: ReadonlySet<string>) => ParsedExpr | null,
): ParsedExpr | null {
  const objectFree = freeIdentifiers(object) ?? new Set<string>()
  let ok = true
  // What a read chain rooted at `name` (`flags`, `conf.inner`, `labels[k]`)
  // holds, or null for a chain rooted elsewhere.
  const resolve = (e: ParsedExpr, enclosing: ReadonlySet<string>): ParsedExpr | null => {
    if (e.kind === 'identifier') return e.name === name && !enclosing.has(name) ? object : null
    if (e.kind !== 'member' && e.kind !== 'index-access') return null
    const base = resolve(e.object, enclosing)
    if (base === null) return null
    // A read off a value that is not an object (`flags.label.length`) is
    // left to the walk, which projects the inner read.
    if (base.kind !== 'object-literal') return null
    const values = literalValues(base)
    const value = e.kind === 'member' ? memberValue(base, e.property) : values === null ? undefined : keyedValue(values, e.index, enclosing, ctx)
    if (value === undefined) ok = false
    // An index whose keys are not known reads the literal itself, which no
    // template lowers: the adapter refuses it (BF101) instead of reading an
    // unbound name.
    if (value === UNPROVABLE_INDEX && e.kind === 'index-access') return { kind: 'index-access', object: base, index: e.index, optional: e.optional }
    return value ?? null
  }
  const result = mapParsedExpr(expr, (e, enclosing) => {
    const value = resolve(e, enclosing)
    if (value === null) return null
    if (value.kind === 'object-literal') {
      ok = false
      return value
    }
    const replacement = atUseSite ? atUseSite(value, enclosing) : [...enclosing].some(p => objectFree.has(p)) ? null : value
    if (replacement === null) ok = false
    return replacement
  }, undefined, 'preserve')
  return ok ? foldUndefinedTests(result) : null
}

/**
 * `expr` with each conditional whose test compares two operands known at
 * compile time against `undefined` (`'x' === undefined`, `undefined ===
 * undefined`) replaced by the branch it takes. A projected read of a key
 * the literal does or does not list leaves exactly this behind in a
 * destructure default (`conf.tone === undefined ? 'x' : conf.tone`), and a
 * backend need not spell `undefined` the same in every position.
 */
function foldUndefinedTests(expr: ParsedExpr): ParsedExpr {
  return mapParsedExpr(expr, e => {
    if (e.kind !== 'conditional' || e.test.kind !== 'binary' || (e.test.op !== '===' && e.test.op !== '!==')) return null
    const equal = undefinedEquality(e.test.left, e.test.right)
    if (equal === null) return null
    return foldUndefinedTests((equal === (e.test.op === '===')) ? e.consequent : e.alternate)
  })
}

/** Whether `a === b` holds, when one side is `undefined` and the other a literal or `undefined`; null otherwise. */
function undefinedEquality(a: ParsedExpr, b: ParsedExpr): boolean | null {
  const isUndefined = (e: ParsedExpr) => e.kind === 'identifier' && e.name === 'undefined'
  const known = (e: ParsedExpr) => isUndefined(e) || e.kind === 'literal'
  if (!known(a) || !known(b) || (!isUndefined(a) && !isUndefined(b))) return null
  return isUndefined(a) && isUndefined(b)
}

type ObjectLiteral = Extract<ParsedExpr, { kind: 'object-literal' }>

/** The value of each key `object` lists (the last one for a repeated key), or null when it spreads another object. */
function literalValues(object: ObjectLiteral): Map<string, ParsedExpr> | null {
  const values = new Map<string, ParsedExpr>()
  for (const p of object.properties) {
    if (p.kind === 'spread') return null
    values.set(p.key, p.value)
  }
  return values
}

/**
 * What `object.<key>` reads: the value the literal gives `key`, and
 * `undefined` for a key it does not list (`readLiteralMember`, the one
 * decision every literal const member read takes). `undefined` (no
 * projection) for a key `Object.prototype` holds, which JS reads from there.
 */
function memberValue(object: ObjectLiteral, key: string): ParsedExpr | undefined {
  const read = readLiteralMember(object, key)
  return read?.kind === 'value' ? read.expr : undefined
}

/** {@link keyedValue}'s answer for an index whose keys are not all known. */
const UNPROVABLE_INDEX: ParsedExpr = { kind: 'unsupported', raw: '', reason: 'index keys not known at compile time' }

/**
 * `values[index]` as a conditional over the keys the index can hold, with
 * `undefined` for one the literal does not list ({@link projectObjectReads}).
 * Sound only when every key the index can hold is known: its type is a
 * union of string literals (plus `null` / `undefined`) — a prop typed
 * `'ok' | 'err'` — so strict equality with each key is the property lookup
 * JS does. {@link UNPROVABLE_INDEX} otherwise, and also when the index calls
 * something other than a signal or memo getter (the conditional repeats
 * it), when a key it can hold is inherited from `Object.prototype`
 * (`labels['toString']` reads a function), or when it can be `null` /
 * `undefined` and the literal lists `'null'` / `'undefined'`.
 */
function keyedValue(
  values: ReadonlyMap<string, ParsedExpr>,
  index: ParsedExpr,
  enclosing: ReadonlySet<string>,
  ctx: ComputedConstContext,
): ParsedExpr {
  if (!readsOnly(index, ctx.getters)) return UNPROVABLE_INDEX
  // A computed const in the index (`const variant = props.variant ?? 'x'`)
  // is typed as what it holds.
  const domain = indexKeyDomain(inlineComputedConsts(index, ctx), enclosing, ctx)
  if (domain === null) return UNPROVABLE_INDEX
  if (domain.keys.some(k => !values.has(k) && k in Object.prototype)) return UNPROVABLE_INDEX
  if (domain.nullish.some(k => values.has(k))) return UNPROVABLE_INDEX
  let result: ParsedExpr = { kind: 'identifier', name: 'undefined' }
  for (const key of [...domain.keys].reverse()) {
    const value = values.get(key)
    if (!value) continue
    result = {
      kind: 'conditional',
      test: { kind: 'binary', op: '===', left: index, right: { kind: 'literal', value: key, literalType: 'string' } },
      consequent: value,
      alternate: result,
    }
  }
  return result
}

/** The keys an index can hold ({@link keyedValue}): string keys, and whether it can be `null` / `undefined`. */
interface KeyDomain {
  keys: string[]
  nullish: Array<'null' | 'undefined'>
}

/**
 * The keys an index read can hold, from its declared type: a prop read
 * (`kind`, `props.kind`) whose declared type admits only string literals,
 * `null` and `undefined` (`ParamInfo.literalKeys`; an optional prop adds
 * `undefined`), or `a ?? 'x'` over such a read. `null` for any other index, including a name a loop row or callback
 * binds.
 */
function indexKeyDomain(index: ParsedExpr, enclosing: ReadonlySet<string>, ctx: ComputedConstContext): KeyDomain | null {
  if (index.kind === 'logical' && index.op === '??') {
    const left = indexKeyDomain(index.left, enclosing, ctx)
    const right = index.right.kind === 'literal' && typeof index.right.value === 'string' ? index.right.value : null
    if (!left || right === null) return left === null || right === null ? null : left
    return left.nullish.length === 0 ? left : { keys: [...new Set([...left.keys, right])], nullish: [] }
  }
  const param = indexPropParam(index, enclosing, ctx)
  if (!param) return null
  if (!param.literalKeys) return null
  const domain: KeyDomain = { keys: [...param.literalKeys.keys], nullish: [...param.literalKeys.nullish] }
  const readsDefault = index.kind === 'identifier' && param.defaultValue !== undefined
  if (param.optional && !readsDefault && !domain.nullish.includes('undefined')) domain.nullish.push('undefined')
  return domain
}

/** The prop param an index read reads whole (`kind`, `props.kind`), or undefined. */
function indexPropParam(index: ParsedExpr, enclosing: ReadonlySet<string>, ctx: ComputedConstContext): ParamInfo | undefined {
  const visible = (n: string) => !enclosing.has(n) && !ctx.isShadowed(n)
  const params = ctx.props.params.filter(p => !p.isRest)
  if (index.kind === 'identifier') {
    if (!visible(index.name)) return undefined
    if (ctx.props.objectName !== null && !ctx.propsBindings.has(index.name)) return undefined
    return params.find(p => p.name === index.name)
  }
  if (index.kind !== 'member' || index.object.kind !== 'identifier' || index.object.name !== ctx.props.objectName) return undefined
  if (!visible(index.object.name)) return undefined
  return params.find(p => p.sourceName === undefined && p.name === index.property)
}

/** Whether evaluating `expr` twice reads the same value: it calls nothing but signal and memo getters, and holds no function. */
function readsOnly(expr: ParsedExpr, getters: ReadonlySet<string>): boolean {
  let ok = true
  const visit = (node: unknown): void => {
    if (!ok || node === null || typeof node !== 'object') return
    if (Array.isArray(node)) {
      node.forEach(visit)
      return
    }
    const e = node as ParsedExpr
    if (e.kind === 'arrow' || e.kind === 'unsupported') ok = false
    else if (e.kind === 'call' && !(e.callee.kind === 'identifier' && e.args.length === 0 && getters.has(e.callee.name))) ok = false
    else for (const value of Object.values(e)) visit(value)
  }
  visit(expr)
  return ok
}
