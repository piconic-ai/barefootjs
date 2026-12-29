/**
 * Fully compile-time-known literal evaluation (#2208). A `ParsedExpr` that
 * is a literal, a no-substitution (or fully-static) template literal, an
 * array-literal of pure elements, or an object-literal of pure values
 * evaluates here to its plain JS value. Consumed by each adapter's
 * `renderLoop` to admit a local const (module- or function-scope alike,
 * #2946) whose initializer is entirely known at compile time as a loop
 * source — inlining its value as a native literal — while still refusing a
 * runtime-computed expression (`Object.entries(props.tags).filter(...)`,
 * #2069) with BF101, since `call`/unresolvable-`member` shapes fall through
 * to `null` below.
 *
 * Analysis only: this module never emits template syntax. Each adapter
 * serializes the resolved JS value into its own native literal syntax
 * (`packages/adapter-<name>/src/adapter/lib/static-value.ts`).
 */

import { freeIdentifiers, mapParsedExpr, stringifyParsedExpr, type ParsedExpr } from './expression-parser.ts'
import { resolveStaticConstBinding } from './augment-inherited-props.ts'
import type { ConstantInfo } from './types.ts'

/**
 * Recursively evaluate a `ParsedExpr` that is a fully compile-time-known
 * literal to its JS value. `bindings` lets a caller resolve identifiers
 * (and member reads off them) against already-evaluated values — e.g. the
 * Go adapter binding a loop's item parameter to one already-resolved array
 * element while baking per-item child-component props. Returns `null` when
 * the expression is not statically known (depends on a prop, signal,
 * function call, or an identifier absent from `bindings`).
 */
export function evaluateStaticLiteral(
  expr: ParsedExpr,
  bindings?: ReadonlyMap<string, unknown>,
): { value: unknown } | null {
  switch (expr.kind) {
    case 'literal':
      return { value: expr.value }
    case 'template-literal': {
      let out = ''
      for (const part of expr.parts) {
        if (part.type === 'string') {
          out += part.value
          continue
        }
        const resolved = evaluateStaticLiteral(part.expr, bindings)
        if (!resolved) return null
        out += String(resolved.value)
      }
      return { value: out }
    }
    case 'array-literal': {
      const values: unknown[] = []
      for (const element of expr.elements) {
        const resolved = evaluateStaticLiteral(element, bindings)
        if (!resolved) return null
        values.push(resolved.value)
      }
      return { value: values }
    }
    case 'object-literal': {
      // Shorthand (`{ a }`) and explicit (`{ a: value }`) properties both
      // carry their resolved tree in `value` (shorthand's is an
      // `identifier`) — recursing here handles both uniformly: a shorthand
      // property only resolves when `bindings` supplies it. A spread
      // (`{ ...base, a: 1 }`, #2696 Step 2) resolves its source and merges
      // in source order — the same shallow-merge, later-wins, null/undefined-
      // is-a-no-op semantics as the runtime evaluator (`toEvalNode`'s
      // `object-literal` case) and JS itself; a spread source that resolves
      // to anything other than a plain object/null/undefined isn't
      // statically mergeable here, so the whole literal declines.
      const out: Record<string, unknown> = {}
      for (const prop of expr.properties) {
        if (prop.kind === 'spread') {
          const resolved = evaluateStaticLiteral(prop.expr, bindings)
          if (!resolved) return null
          if (resolved.value === null || resolved.value === undefined) continue
          if (typeof resolved.value !== 'object' || Array.isArray(resolved.value)) return null
          Object.assign(out, resolved.value)
          continue
        }
        const resolved = evaluateStaticLiteral(prop.value, bindings)
        if (!resolved) return null
        out[prop.key] = resolved.value
      }
      return { value: out }
    }
    case 'unary': {
      const resolved = evaluateStaticLiteral(expr.argument, bindings)
      if (!resolved) return null
      if (expr.op === '-') return typeof resolved.value === 'number' ? { value: -resolved.value } : null
      if (expr.op === '+') return typeof resolved.value === 'number' ? { value: +resolved.value } : null
      if (expr.op === '!') return { value: !resolved.value }
      return null
    }
    case 'identifier':
      return bindings?.has(expr.name) ? { value: bindings.get(expr.name) } : null
    case 'member': {
      const base = evaluateStaticLiteral(expr.object, bindings)
      if (!base || base.value === null || typeof base.value !== 'object') return null
      return { value: (base.value as Record<string, unknown>)[expr.property] }
    }
    case 'index-access': {
      const base = evaluateStaticLiteral(expr.object, bindings)
      const index = evaluateStaticLiteral(expr.index, bindings)
      if (!base || !index || !Array.isArray(base.value) || typeof index.value !== 'number') return null
      return { value: base.value[index.value] }
    }
    default:
      return null
  }
}

/**
 * The expression a compile-time-unrolled loop row lowers, with every part
 * that reads the row replaced by its value (#3798). `bindings` maps the
 * unrolled loop parameters (outer to inner) to the row values the caller
 * already resolved. Each maximal subtree that reads a bound name and
 * evaluates ({@link evaluateStaticLiteral}) to a scalar becomes a `literal`
 * node: `q` becomes `'x'` and `item.label` the label. A template literal keeps
 * its shape and folds the parts inside its `${}`.
 * The rest of the tree is left as is, so a backend lowers it through its
 * ordinary path: `q === 'x' ? props.label : '0'` becomes
 * `'x' === 'x' ? props.label : '0'`, which reads the component's own
 * scope as it does outside a loop.
 *
 * Returns `null` when a bound name remains in the result: a row value that
 * is not a scalar (an object read by something other than a static member
 * chain), or a bound name the evaluator cannot resolve. The caller refuses
 * rather than lower a name that has no `{{range}}` behind it. An arrow
 * parameter named like a bound name shadows it.
 */
export function foldStaticBindings(
  expr: ParsedExpr,
  bindings: ReadonlyMap<string, unknown>,
): ParsedExpr | null {
  if (bindings.size === 0) return expr
  const folded = mapParsedExpr(expr, (e, enclosing) => {
    // A template literal keeps its node (only its `${}` parts fold): a
    // backend lowers it to text interleaved with actions, not to one value.
    if (e.kind === 'literal' || e.kind === 'unsupported' || e.kind === 'template-literal') return null
    const visible = new Map([...bindings].filter(([name]) => !enclosing.has(name)))
    const free = freeIdentifiers(e)
    if (free === null || ![...free].some(name => visible.has(name))) return null
    const resolved = evaluateStaticLiteral(e, visible)
    return resolved === null ? null : scalarToLiteral(resolved.value)
  })
  const remaining = freeIdentifiers(folded)
  if (remaining === null || [...remaining].some(name => bindings.has(name))) return null
  return folded
}

/** A string, number, boolean or `null` value as a `literal` node, or `null` for anything else (an absent member reads `undefined`, which a backend lowers differently, so it is refused). */
function scalarToLiteral(value: unknown): ParsedExpr | null {
  if (value === null) return { kind: 'literal', value: null, literalType: 'null' }
  switch (typeof value) {
    case 'string':
      return { kind: 'literal', value, literalType: 'string' }
    case 'boolean':
      return { kind: 'literal', value, literalType: 'boolean' }
    case 'number':
      return Number.isFinite(value) ? { kind: 'literal', value, literalType: 'number' } : null
    default:
      return null
  }
}

/** Convert a proven render value to the expression tree used by the emitters. */
export function toRenderLiteral(value: unknown): ParsedExpr | null {
  if (value === undefined) return { kind: 'identifier', name: 'undefined', generatedUndefined: true }
  if (Object.is(value, -0)) return { kind: 'unary', op: '-', argument: { kind: 'literal', literalType: 'number', value: 0 } }
  if (Array.isArray(value)) {
    const elements = value.map(toRenderLiteral)
    return elements.every(e => e !== null) ? { kind: 'array-literal', elements } : null
  }
  if (value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const properties = Object.entries(value).map(([key, member]) => {
      const expr = toRenderLiteral(member)
      return expr && { kind: 'prop' as const, key, shorthand: false, value: expr }
    })
    return properties.every(p => p !== null) ? { kind: 'object-literal', properties } : null
  }
  return scalarToLiteral(value)
}

const renderLiteralBindings = new Map([['undefined', undefined]])

/** Read the value of a compiler-produced render literal. */
export function evaluateRenderLiteral(expr: ParsedExpr): { value: unknown } | null {
  return evaluateStaticLiteral(expr, renderLiteralBindings)
}

/** JS spelling of a render literal, where an identifier can capture a user binding. */
export function stringifyRenderLiteral(expr: ParsedExpr): string {
  return stringifyParsedExpr(mapParsedExpr(expr, node => {
    if (node.kind !== 'identifier' || !node.generatedUndefined) return null
    return { kind: 'unary', op: 'void', argument: { kind: 'literal', literalType: 'number', value: 0 } }
  }))
}

/** `true` iff {@link evaluateStaticLiteral} resolves `expr` with no bindings. */
export function isFullyStaticLiteral(expr: ParsedExpr): boolean {
  return evaluateStaticLiteral(expr) !== null
}

/**
 * Shared loop-source resolution for `renderLoop` across adapters: the loop
 * array is either an inline array literal or a bare identifier naming a
 * stable module or component binding (#2946) with a static initializer.
 * The binding lookup excludes names the enclosing loop scope shadows and
 * bindings whose initializer cannot describe their current value (#2910).
 *
 * Module-scope consts used to be excluded outright on the theory that an
 * existing, separate seeding path already handled them — but that path
 * (`ssr-defaults.ts`'s `tryStaticEval`/`bindings`, and Go's
 * `convertInitialValue`) only ever sees a module const through a
 * `createSignal(...)` argument. A module const `.map()`'d directly, with no
 * signal in between, was never seeded by anything and silently rendered
 * empty (ERB/Jinja/Twig/Blade/Xslate/minijinja), failed to compile
 * (Mojolicious), or failed at execution time (Go) — see #2946.
 *
 * The source may also be a chain of copying array methods over such a
 * binding (`L.slice(0, 2)`, `L.toReversed()`, `L.concat(M)`): no template
 * binds the array const, so the chain is folded here too.
 *
 * Returns the evaluated items, or `null` if the source isn't resolvable this
 * way (including when it resolves to something other than an array).
 */
export function resolveStaticLoopSource(
  arrayParsed: ParsedExpr | undefined,
  localConstants: ReadonlyArray<ConstantInfo> | undefined,
  opts?: { isNameShadowed?: (name: string) => boolean },
): unknown[] | null {
  if (!arrayParsed) return null
  const isShadowed = opts?.isNameShadowed ?? (() => false)
  const resolved = evaluateOverConsts(arrayParsed, localConstants, isShadowed)
    ?? evaluateStaticLiteral(arrayParsed)
  if (!resolved || !Array.isArray(resolved.value)) return null
  return resolved.value
}

/**
 * The static array const a loop source reads through method calls
 * (`L.slice(0, props.n)`, `L.map(f)`), or `null`. No template binds that
 * const, so a source {@link resolveStaticLoopSource} cannot fold would read
 * an unbound name and render no rows: the caller refuses it.
 */
export function chainedStaticArrayConst(
  arrayParsed: ParsedExpr | undefined,
  localConstants: ReadonlyArray<ConstantInfo> | undefined,
  isShadowed: (name: string) => boolean,
): string | null {
  let expr = arrayParsed
  let chained = false
  while (expr) {
    const receiver = methodReceiver(expr)
    if (!receiver) break
    expr = receiver
    chained = true
  }
  if (!chained || expr?.kind !== 'identifier') return null
  return Array.isArray(evaluateOverConsts(expr, localConstants, isShadowed)?.value) ? expr.name : null
}

function methodReceiver(expr: ParsedExpr): ParsedExpr | null {
  if (expr.kind === 'array-method') return expr.object
  return expr.kind === 'call' && expr.callee.kind === 'member' ? expr.callee.object : null
}

/**
 * The value of a static const, or of a copying array method over one. `null`
 * for anything else, a chain rooted at an inline literal included (the
 * backends lower that one as written).
 */
function evaluateOverConsts(
  expr: ParsedExpr,
  constants: ReadonlyArray<ConstantInfo> | undefined,
  isShadowed: (name: string) => boolean,
): { value: unknown } | null {
  if (expr.kind === 'array-method') return evaluateArrayCopy(expr, constants, isShadowed)
  if (expr.kind !== 'identifier') return null
  const binding = resolveStaticConstBinding(expr.name, constants, isShadowed)
  if (!binding) return null
  if (binding.renderValue) return evaluateRenderLiteral(binding.renderValue)
  if (!binding.parsed) return null
  // An initializer reads its own declaration scope, where no loop binding
  // applies, and a module one reads module names only.
  const visible = binding.isModule ? constants?.filter(c => c.isModule) : constants
  return evaluateStaticLiteral(binding.parsed) ?? evaluateOverConsts(binding.parsed, visible, () => false)
}

function evaluateArrayCopy(
  expr: Extract<ParsedExpr, { kind: 'array-method' }>,
  constants: ReadonlyArray<ConstantInfo> | undefined,
  isShadowed: (name: string) => boolean,
): { value: unknown } | null {
  const source = evaluateOverConsts(expr.object, constants, isShadowed)?.value
  if (!Array.isArray(source)) return null
  if (expr.method === 'flat') {
    if (expr.depthExpr) return null
    return { value: source.flat(expr.flatDepth === 'infinity' ? Infinity : expr.flatDepth) }
  }
  const args: unknown[] = []
  for (const arg of expr.args) {
    const resolved = evaluateStaticLiteral(arg) ?? evaluateOverConsts(arg, constants, isShadowed)
    if (!resolved) return null
    args.push(resolved.value)
  }
  switch (expr.method) {
    case 'slice':
      return args.every(a => typeof a === 'number') ? { value: source.slice(...(args as number[])) } : null
    case 'concat':
      return { value: source.concat(...args) }
    case 'toReversed':
      return { value: [...source].reverse() }
    case 'reverse':
      // In place: folded only over the fresh copy an earlier method returned,
      // never over the const itself.
      return expr.object.kind === 'array-method' ? { value: [...source].reverse() } : null
    default:
      return null
  }
}
