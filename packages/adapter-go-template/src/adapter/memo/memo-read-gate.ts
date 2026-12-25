/**
 * The one gate where the source keys of an evaluated object memo are handed
 * out. {@link readsAreProven} answers for the whole component: every server
 * read of the memo is in a form this module follows, and {@link knownValues}
 * proves that its value prints there as it does in JSX. One read it cannot
 * prove leaves the memo as it was, refused or read by Go field name.
 *
 * It lists what it accepts. A form, an IR field or a name it does not know is
 * a read it cannot prove.
 */

import { asCallbackMethodCall, bareGetterCallName, BindingScope, isBooleanAttr, isEventHandlerName } from '@barefootjs/jsx'
import type { AttrValue, IRNode, IRTemplatePart, MemoInfo, ParsedExpr, ScopeFrame } from '@barefootjs/jsx'

import type { GoEmitContext } from '../emit-context.ts'
import { isGoContextAttrName } from '../lib/go-emit.ts'
import { areArrays, areOfKind, areScalars, areScalarsOrNil, areTextChildren, knownValues, valuesAt, type KnownValues } from './known-values.ts'

type Loop = Extract<IRNode, { type: 'loop' }>

/** What a position does with a value: print it as text, print it in a string, test it, or loop over it. */
type Sink = (values: KnownValues) => boolean

const STRING: KnownValues = [{ kind: 'string' }]
/** The kinds a child takes into a prop it declares with this Go type. */
const CHILD_KINDS: ReadonlyMap<string, 'string' | 'number' | 'boolean'> = new Map([['string', 'string'], ['float64', 'number'], ['bool', 'boolean']])
const areBooleans: Sink = values => areOfKind(values, ['boolean', 'nil'])
const isKnown: Sink = values => values !== null
const mayBeNil: Sink = values => values === null || values.some(value => value.kind === 'nil')

const SAME_ROWS = new Set(['slice', 'toReversed', 'reverse'])
const COMPARISONS = new Set(['===', '!==', '<', '<=', '>', '>='])
const ARITHMETIC = new Set(['+', '-', '*', '/'])
const STRING_METHODS = new Set(['toUpperCase', 'toLowerCase', 'trim', 'includes', 'startsWith', 'endsWith', 'localeCompare'])
const LIST_METHODS = new Set(['join', 'includes', 'indexOf'])

/** `html/template` escapes a value in a URL, a style or a handler by its place, and raw HTML takes a route of its own. */
function attributeSink(name: string): Sink {
  if (isGoContextAttrName(name) || name === 'dangerouslySetInnerHTML') return () => false
  return isBooleanAttr(name) ? areBooleans : areScalarsOrNil
}

/** `isFollowed`: whether a template reads another memo by source keys too. */
export function readsAreProven(ctx: GoEmitContext, memo: string, isFollowed: (other: MemoInfo) => boolean): boolean {
  const { currentRoot, currentMemos, currentSignals } = ctx.state
  const reads = new MemoReads(ctx, memo)
  const component = BindingScope.forComponent(ctx.state.propsObjectName)
  return currentRoot !== null &&
    currentSignals.every(signal => signal.parsed !== undefined && !reads.reads(signal.parsed, component)) &&
    currentMemos.every(other => other.name === memo || !reads.reach(other, component) || isFollowed(other) ||
      (reads.isScalar(other, component) && readsAreProven(ctx, other.name, isFollowed))) &&
    reads.node(currentRoot, component)
}

class MemoReads {
  /** What each row name that holds a part of the memo can be, by the frame that binds it. */
  private readonly rowValues = new WeakMap<ScopeFrame, ReadonlyMap<string, KnownValues>>()

  constructor(private readonly ctx: GoEmitContext, private readonly memo: string) {}

  /** Whether another memo is built from this one. Its own reads then have to be proven too. */
  reach(other: MemoInfo, component: BindingScope): boolean {
    const body = this.bodyOf(other)
    return other.deps.includes(this.memo) || (body !== undefined && this.reads(body, component))
  }

  isScalar(other: MemoInfo, component: BindingScope): boolean {
    const body = this.bodyOf(other)
    return body !== undefined && areScalarsOrNil(this.values(body, component))
  }

  private bodyOf(memo: MemoInfo): ParsedExpr | undefined {
    const step = this.ctx.state.seedStep('memo', memo.name)
    return step?.kind === 'derived' ? step.parsed : memo.parsed
  }

  node(node: IRNode, scope: BindingScope): boolean {
    if ('clientOnly' in node && node.clientOnly) return true
    const children = (list: readonly IRNode[]) => list.every(child => this.node(child, scope))
    switch (node.type) {
      case 'text':
      case 'slot':
        return true
      case 'expression':
        return node.parsed !== undefined && this.expression(node.parsed, areTextChildren, scope)
      case 'fragment':
        return children(node.children)
      case 'async':
        return this.node(node.fallback, scope) && children(node.children)
      case 'conditional':
        return this.condition(node.parsedCondition, scope) && children([node.whenTrue, node.whenFalse])
      case 'if-statement':
        return node.scopeVariables.length === 0 && this.condition(node.parsedCondition, scope) &&
          children(node.alternate ? [node.consequent, node.alternate] : [node.consequent])
      case 'element':
        if (node.rawTextHost && this.reads(node.children, scope)) return false
        return node.attrs.every(attr => this.attribute(attr, scope, attributeSink(attr.name))) && children(node.children)
      case 'component':
        return node.props.every(prop => this.attribute(prop, scope, this.childSink(node.name, prop.name))) && children(node.children)
      case 'provider':
        return !this.reads(node.valueProp, scope) && children(node.children)
      case 'loop':
        return this.loop(node, scope)
    }
  }

  private condition(test: ParsedExpr | undefined, scope: BindingScope): boolean {
    return test !== undefined && this.expression(test, areScalarsOrNil, scope)
  }

  private attribute(attr: { name: string; value: AttrValue; clientOnly?: boolean }, scope: BindingScope, sink: Sink): boolean {
    const { name, value, clientOnly, ...rest } = attr
    if (clientOnly || isEventHandlerName(name) || name === 'ref') return true
    if (value.kind === 'jsx-children') return value.children.every(child => this.node(child, scope))
    if (value.kind === 'template') {
      return !this.reads(rest, scope) && (sink(STRING) || !this.reads(value, scope)) && value.parts.every(part => this.templatePart(part, scope))
    }
    if (value.kind === 'expression') {
      if (!value.parsed) return false
      if (!this.reads([value.parsed, rest], scope)) return true
      if (value.presenceOrUndefined || this.reads(rest, scope)) return false
      return this.expression(value.parsed, sink, scope)
    }
    return value.kind === 'spread' ? value.parsed !== undefined && !this.reads(value, scope) : true
  }

  /** A child takes a string, a number or a boolean into a prop it declares as one. A prop of any other type may be read by member there. */
  private childSink(child: string, prop: string): Sink {
    const shape = this.ctx.childShape(child)
    const kind = prop.includes('-') ? undefined : CHILD_KINDS.get(shape?.paramGoTypes.get(prop) ?? '')
    return values => kind !== undefined && areOfKind(values, shape?.optParamNames.has(prop) ? [kind, 'nil'] : [kind])
  }

  private templatePart(part: IRTemplatePart, scope: BindingScope): boolean {
    if (part.type === 'string') return true
    if (part.type === 'expression') return this.expression(part.parsed, areScalars, scope)
    // The branches of a ternary part and the cases of a lookup are literal text.
    if (part.type === 'ternary') return this.condition(part.parsedCondition, scope)
    const { currentPropsParams, propsObjectName } = this.ctx.state
    return currentPropsParams.some(({ name, sourceName = name }) => part.key === name || part.key === `${propsObjectName}.${sourceName}`)
  }

  private loop(loop: Loop, scope: BindingScope): boolean {
    if (loop.childComponent || loop.flatMapCallback || loop.iterationShape || loop.objectIteration || loop.method) return !this.reads(loop, scope)
    const { arrayParsed: array, filterPredicate: filter, sortComparator: sort, preamble } = loop
    if (!array || !this.expression(array, areArrays, scope)) return false
    const rows = this.reads(array, scope) ? this.values(array, scope) : undefined
    if (filter && !(filter.predicate && this.expression(filter.predicate, areScalarsOrNil, this.enterCallback(scope, [filter.param], rows)))) return false
    if (sort && !this.callback(sort.arrow, 2, rows, scope)) return false
    const inRow = scope.enterLoopRow(loop)
    if (rows !== undefined) this.bindRow(loop, rows, inRow)
    return (!preamble || this.bindLocals(preamble, inRow)) && loop.children.every(child => this.node(child, inRow))
  }

  private bindRow(loop: Loop, rows: KnownValues, scope: BindingScope): void {
    if (!loop.paramBindings?.length) this.bind(loop.param, valuesAt(this.ctx, rows, ['0']), scope)
    for (const binding of loop.paramBindings ?? []) {
      const path = binding.rest ? undefined : binding.segments?.map(segment => segment.kind === 'field' ? segment.key : String(segment.index))
      this.bind(binding.name, path ? valuesAt(this.ctx, rows, ['0', ...path]) : null, scope)
    }
  }

  /** Bind the locals of a loop body's statements. False when one of them can't be told. */
  private bindLocals(preamble: NonNullable<Loop['preamble']>, scope: BindingScope): boolean {
    if (!preamble.declarations || preamble.segments.some(segment => segment.kind !== 'js')) return false
    return preamble.declarations.every(({ name, valueParsed }) => {
      if (this.reads(valueParsed, scope)) this.bind(name, this.values(valueParsed, scope), scope)
      return this.expression(valueParsed, isKnown, scope)
    })
  }

  private bind(name: string, values: KnownValues, scope: BindingScope): void {
    const frame = scope.lookup(name)?.frame
    if (frame) this.rowValues.set(frame, new Map([...(this.rowValues.get(frame) ?? []), [name, values]]))
  }

  /** The scope of a callback whose parameters are each one of `rows`, undefined for rows that are no part of the memo. */
  private enterCallback(scope: BindingScope, params: readonly string[], rows: KnownValues | undefined): BindingScope {
    const inner = scope.enterCallback(params)
    if (rows !== undefined) for (const name of params) this.bind(name, valuesAt(this.ctx, rows, ['0']), inner)
    return inner
  }

  private rowValuesOf(name: string, scope: BindingScope): KnownValues | undefined {
    const hit = scope.lookup(name)
    return hit ? this.rowValues.get(hit.frame)?.get(name) : undefined
  }

  /** Whether `expr` reads the memo only in forms the template follows, and every value it can have suits `sink`. */
  private expression(expr: ParsedExpr, sink: Sink, scope: BindingScope): boolean {
    return !this.reads(expr, scope) || (sink(this.values(expr, scope)) && this.armsPrint(expr, true, scope) && this.isForm(expr, sink, scope))
  }

  /**
   * Whether no ternary in `value` has a nullish arm the template would print as
   * empty text. JSX omits an attribute for it, and the template does so only
   * for the last arm of a ternary that is the whole value.
   */
  private armsPrint(value: unknown, isWhole: boolean, scope: BindingScope): boolean {
    if (typeof value !== 'object' || value === null) return true
    const expr = value as ParsedExpr
    if (expr.kind === 'arrow') return true
    if (expr.kind === 'conditional' && [expr.consequent, ...(isWhole ? [] : [expr.alternate])].some(arm => mayBeNil(this.values(arm, scope)))) return false
    return Object.values(value).every(part => this.armsPrint(part, false, scope))
  }

  private isForm(expr: ParsedExpr, sink: Sink, scope: BindingScope): boolean {
    const every = (parts: readonly ParsedExpr[], partSink: Sink) => parts.every(part => this.expression(part, partSink, scope))
    switch (expr.kind) {
      case 'conditional':
        return sink !== areArrays && every([expr.test], areScalarsOrNil) && every([expr.consequent, expr.alternate], isKnown)
      case 'logical':
        if (sink === areArrays) return expr.op !== '&&' && every([expr.left], areArrays)
        return every([expr.left], areScalarsOrNil) && every([expr.right], isKnown)
      case 'unary':
        return expr.op === '!' && every([expr.argument], areScalarsOrNil)
      case 'binary':
        return every([expr.left, expr.right], COMPARISONS.has(expr.op) ? areScalarsOrNil : ARITHMETIC.has(expr.op) ? areScalars : () => false)
      case 'template-literal':
        return every(expr.parts.flatMap(part => part.type === 'expression' ? [part.expr] : []), areScalars)
      default:
        return this.isChain(expr, scope)
    }
  }

  /** A member read, an index or an array method, down to the memo or a row of it. */
  private isChain(expr: ParsedExpr, scope: BindingScope): boolean {
    if (bareGetterCallName(expr) === this.memo) return true
    if (expr.kind === 'identifier') return this.rowValuesOf(expr.name, scope) !== undefined
    if (expr.kind === 'member') return this.isChain(expr.object, scope)
    if (expr.kind === 'index-access') return expr.index.kind === 'literal' && this.isChain(expr.object, scope)
    if (expr.kind === 'array-method') return this.isMethod(expr.method, expr.object, expr.args, scope)
    const callback = asCallbackMethodCall(expr)
    if (callback) return this.isRowCallback(callback, scope)
    return expr.kind === 'call' && expr.callee.kind === 'member' && !expr.callee.computed &&
      this.isMethod(expr.callee.property, expr.callee.object, expr.args, scope)
  }

  private isMethod(method: string, receiver: ParsedExpr, args: readonly ParsedExpr[], scope: BindingScope): boolean {
    if (!this.isChain(receiver, scope) || !args.every(arg => this.expression(arg, areScalars, scope))) return false
    const values = this.values(receiver, scope)
    if (SAME_ROWS.has(method) || method === 'at') return areArrays(values)
    return (LIST_METHODS.has(method) && areArrays(values) && areScalars(valuesAt(this.ctx, values, ['0']))) ||
      (STRING_METHODS.has(method) && areScalars(values))
  }

  private isRowCallback({ method, object, arrow }: NonNullable<ReturnType<typeof asCallbackMethodCall>>, scope: BindingScope): boolean {
    if (!this.isChain(object, scope)) return false
    const rows = this.values(object, scope)
    if (!areArrays(rows)) return false
    if (method === 'sort' || method === 'toSorted') return this.callback(arrow, 2, rows, scope)
    return ['filter', 'find', 'findLast', 'some', 'every'].includes(method) && this.callback(arrow, 1, rows, scope)
  }

  /** A callback of at most `arity` parameters, each one of `rows`. */
  private callback(arrow: ParsedExpr, arity: number, rows: KnownValues | undefined, scope: BindingScope): boolean {
    return arrow.kind === 'arrow' && arrow.params.length <= arity &&
      this.expression(arrow.body, areScalarsOrNil, this.enterCallback(scope, arrow.params, rows))
  }

  private values(expr: ParsedExpr, scope: BindingScope): KnownValues {
    return knownValues(this.ctx, expr, name => scope.isBound(name) ? this.rowValuesOf(name, scope) ?? null : undefined)
  }

  /** Whether any part of `value`, an expression or an IR subtree, reads the memo, a row of it, or a local that may hold a read. */
  reads(value: unknown, scope: BindingScope, seen: ReadonlySet<string> = new Set()): boolean {
    if (Array.isArray(value)) return value.some(item => this.reads(item, scope, seen))
    if (typeof value !== 'object' || value === null) return false
    const expr = value as ParsedExpr
    if (expr.kind === 'identifier') return scope.isBound(expr.name) ? this.rowValuesOf(expr.name, scope) !== undefined : this.localReads(expr.name, scope, seen)
    const inner = expr.kind === 'arrow' ? scope.enterCallback(expr.params) : scope
    return Object.values(value).some(item => this.reads(item, inner, seen))
  }

  /** A local of the component whose value is not in the tree may hold any read. */
  private localReads(name: string, scope: BindingScope, seen: ReadonlySet<string>): boolean {
    if (name === this.memo) return true
    const local = this.ctx.state.componentLocals.get(name)
    if (local === undefined || seen.has(name)) return false
    return local === null || this.reads(local, scope, new Set([...seen, name]))
  }
}
