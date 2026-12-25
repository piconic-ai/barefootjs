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

import { asCallbackMethodCall, bareGetterCallName, isBooleanAttr, isEventHandlerName } from '@barefootjs/jsx'
import type { AttrValue, IRNode, IRTemplatePart, MemoInfo, ParsedExpr } from '@barefootjs/jsx'

import type { GoEmitContext } from '../emit-context.ts'
import { isGoUrlAttrName } from '../lib/go-emit.ts'
import { areArrays, areOfKind, areScalars, areScalarsOrNil, areTextChildren, knownValues, valuesAt, type KnownValues } from './known-values.ts'

type Loop = Extract<IRNode, { type: 'loop' }>

/** What a position does with a value: print it as text, print it in a string, test it, or loop over it. */
type Sink = (values: KnownValues) => boolean

/** The names of enclosing loop rows and callbacks: what each can be, null for one that reads no part of the memo. */
type Names = ReadonlyMap<string, KnownValues | undefined>

const STRING: KnownValues = [{ kind: 'string' }]
/** The kinds a child takes into a prop it declares with this Go type. */
const CHILD_KINDS: ReadonlyMap<string, 'string' | 'number' | 'boolean'> = new Map([['string', 'string'], ['float64', 'number'], ['bool', 'boolean']])
const areBooleans: Sink = values => areOfKind(values, ['boolean', 'nil'])
const isKnown: Sink = values => values !== null

const SAME_ROWS = new Set(['slice', 'toReversed', 'reverse'])
const COMPARISONS = new Set(['===', '!==', '<', '<=', '>', '>='])
const ARITHMETIC = new Set(['+', '-', '*', '/'])
const STRING_METHODS = new Set(['toUpperCase', 'toLowerCase', 'trim', 'includes', 'startsWith', 'endsWith', 'localeCompare'])
const LIST_METHODS = new Set(['join', 'includes', 'indexOf'])

/** `html/template` rewrites a dynamic URL or style, and raw HTML takes a route of its own. */
function attributeSink(name: string): Sink {
  if (isGoUrlAttrName(name) || ['style', 'dangerouslySetInnerHTML'].includes(name)) return () => false
  return isBooleanAttr(name) ? areBooleans : areScalarsOrNil
}

/** `isFollowed`: whether a template reads another memo by source keys too. */
export function readsAreProven(ctx: GoEmitContext, memo: string, isFollowed: (other: MemoInfo) => boolean): boolean {
  const { currentRoot, currentMemos, currentSignals } = ctx.state
  const reads = new MemoReads(ctx, memo)
  return currentRoot !== null &&
    currentSignals.every(signal => signal.parsed !== undefined && !reads.reads(signal.parsed, new Map())) &&
    currentMemos.every(other => other.name === memo || !reads.reach(other) || isFollowed(other) ||
      (reads.isScalar(other) && readsAreProven(ctx, other.name, isFollowed))) &&
    reads.node(currentRoot, new Map())
}

class MemoReads {
  constructor(private readonly ctx: GoEmitContext, private readonly memo: string) {}

  /** Whether another memo is built from this one. Its own reads then have to be proven too. */
  reach(other: MemoInfo): boolean {
    const body = this.bodyOf(other)
    return other.deps.includes(this.memo) || (body !== undefined && this.reads(body, new Map()))
  }

  isScalar(other: MemoInfo): boolean {
    const body = this.bodyOf(other)
    return body !== undefined && areScalarsOrNil(this.values(body, new Map()))
  }

  private bodyOf(memo: MemoInfo): ParsedExpr | undefined {
    const step = this.ctx.state.seedStep('memo', memo.name)
    return step?.kind === 'derived' ? step.parsed : memo.parsed
  }

  node(node: IRNode, names: Names): boolean {
    if ('clientOnly' in node && node.clientOnly) return true
    const children = (list: readonly IRNode[]) => list.every(child => this.node(child, names))
    switch (node.type) {
      case 'text':
      case 'slot':
        return true
      case 'expression':
        return node.parsed !== undefined && this.expression(node.parsed, areTextChildren, names)
      case 'fragment':
        return children(node.children)
      case 'async':
        return this.node(node.fallback, names) && children(node.children)
      case 'conditional':
        return this.condition(node.parsedCondition, names) && children([node.whenTrue, node.whenFalse])
      case 'if-statement':
        return node.scopeVariables.length === 0 && this.condition(node.parsedCondition, names) &&
          children(node.alternate ? [node.consequent, node.alternate] : [node.consequent])
      case 'element':
        if (node.rawTextHost && this.reads(node.children, names)) return false
        return node.attrs.every(attr => this.attribute(attr, names, attributeSink(attr.name))) && children(node.children)
      case 'component':
        return node.props.every(prop => this.attribute(prop, names, this.childSink(node.name, prop.name))) && children(node.children)
      case 'provider':
        return !this.reads(node.valueProp, names) && children(node.children)
      case 'loop':
        return this.loop(node, names)
    }
  }

  private condition(test: ParsedExpr | undefined, names: Names): boolean {
    return test !== undefined && this.expression(test, areScalarsOrNil, names)
  }

  private attribute(attr: { name: string; value: AttrValue; clientOnly?: boolean }, names: Names, sink: Sink): boolean {
    const { name, value, clientOnly, ...rest } = attr
    if (clientOnly || isEventHandlerName(name) || name === 'ref') return true
    if (value.kind === 'jsx-children') return value.children.every(child => this.node(child, names))
    if (value.kind === 'template') {
      return !this.reads(rest, names) && (sink(STRING) || !this.reads(value, names)) && value.parts.every(part => this.templatePart(part, names))
    }
    if (value.kind === 'expression') {
      if (!value.parsed) return false
      if (!this.reads([value.parsed, rest], names)) return true
      if (value.presenceOrUndefined || this.reads(rest, names)) return false
      return this.expression(value.parsed, sink, names)
    }
    return value.kind === 'spread' ? value.parsed !== undefined && !this.reads(value, names) : true
  }

  /** A child takes a string, a number or a boolean into a prop it declares as one. A prop of any other type may be read by member there. */
  private childSink(child: string, prop: string): Sink {
    const shape = this.ctx.childShape(child)
    const kind = prop.includes('-') ? undefined : CHILD_KINDS.get(shape?.paramGoTypes.get(prop) ?? '')
    return values => kind !== undefined && areOfKind(values, shape?.optParamNames.has(prop) ? [kind, 'nil'] : [kind])
  }

  private templatePart(part: IRTemplatePart, names: Names): boolean {
    if (part.type === 'string') return true
    if (part.type === 'expression') return this.expression(part.parsed, areScalars, names)
    // The branches of a ternary part and the cases of a lookup are literal text.
    if (part.type === 'ternary') return this.condition(part.parsedCondition, names)
    const { currentPropsParams, propsObjectName } = this.ctx.state
    return currentPropsParams.some(({ name, sourceName = name }) => part.key === name || part.key === `${propsObjectName}.${sourceName}`)
  }

  private loop(loop: Loop, names: Names): boolean {
    if (loop.childComponent || loop.flatMapCallback || loop.iterationShape || loop.objectIteration || loop.method) return !this.reads(loop, names)
    const { arrayParsed: array, filterPredicate: filter, sortComparator: sort } = loop
    if (!array || !this.expression(array, areArrays, names)) return false
    const rows = this.reads(array, names) ? this.values(array, names) : undefined
    const row = rows === undefined ? undefined : valuesAt(this.ctx, rows, ['0'])
    if (filter && !(filter.predicate && this.expression(filter.predicate, areScalarsOrNil, new Map([...names, [filter.param, row]])))) return false
    if (sort && !this.callback(sort.arrow, [row, row], names)) return false
    const inRow = this.withLocals(loop.preamble, new Map([...names, ...this.rowNames(loop, rows)]))
    return inRow !== null && loop.children.every(child => this.node(child, inRow))
  }

  /** What each name the row binds can be, for the rows `rows`. */
  private rowNames(loop: Loop, rows: KnownValues | undefined): [string, KnownValues | undefined][] {
    const at = (path: readonly string[]) => rows === undefined ? undefined : valuesAt(this.ctx, rows, ['0', ...path])
    const bindings = (loop.paramBindings ?? []).map((binding): [string, KnownValues | undefined] => {
      const path = binding.rest ? undefined : binding.segments?.map(segment => segment.kind === 'field' ? segment.key : String(segment.index))
      return [binding.name, path || rows === undefined ? at(path ?? []) : null]
    })
    const param: [string, KnownValues | undefined][] = bindings.length ? bindings : [[loop.param, at([])]]
    return loop.index ? [...param, [loop.index, undefined]] : param
  }

  /** `names` with the locals of a loop body's statements, null when one of them can't be told. */
  private withLocals(preamble: Loop['preamble'], names: Names): Names | null {
    if (!preamble) return names
    if (!preamble.declarations || preamble.segments.some(segment => segment.kind !== 'js')) return null
    const inRow = new Map(names)
    for (const { name, valueParsed } of preamble.declarations) {
      if (!this.expression(valueParsed, isKnown, inRow)) return null
      inRow.set(name, this.reads(valueParsed, inRow) ? this.values(valueParsed, inRow) : undefined)
    }
    return inRow
  }

  /** Whether `expr` reads the memo only in forms the template follows, and every value it can have suits `sink`. */
  private expression(expr: ParsedExpr, sink: Sink, names: Names): boolean {
    return !this.reads(expr, names) || (sink(this.values(expr, names)) && this.isForm(expr, sink, names))
  }

  private isForm(expr: ParsedExpr, sink: Sink, names: Names): boolean {
    const every = (parts: readonly ParsedExpr[], partSink: Sink) => parts.every(part => this.expression(part, partSink, names))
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
        return this.isChain(expr, names)
    }
  }

  /** A member read, an index or an array method, down to the memo or a row of it. */
  private isChain(expr: ParsedExpr, names: Names): boolean {
    if (bareGetterCallName(expr) === this.memo) return true
    if (expr.kind === 'identifier') return names.get(expr.name) !== undefined
    if (expr.kind === 'member') return this.isChain(expr.object, names)
    if (expr.kind === 'index-access') return expr.index.kind === 'literal' && this.isChain(expr.object, names)
    if (expr.kind === 'array-method') return this.isMethod(expr.method, expr.object, expr.args, names)
    const callback = asCallbackMethodCall(expr)
    if (callback) return this.isRowCallback(callback, names)
    return expr.kind === 'call' && expr.callee.kind === 'member' && !expr.callee.computed &&
      this.isMethod(expr.callee.property, expr.callee.object, expr.args, names)
  }

  private isMethod(method: string, receiver: ParsedExpr, args: readonly ParsedExpr[], names: Names): boolean {
    if (!this.isChain(receiver, names) || !args.every(arg => this.expression(arg, areScalars, names))) return false
    const values = this.values(receiver, names)
    if (SAME_ROWS.has(method) || method === 'at') return areArrays(values)
    return (LIST_METHODS.has(method) && areArrays(values) && areScalars(valuesAt(this.ctx, values, ['0']))) ||
      (STRING_METHODS.has(method) && areScalars(values))
  }

  private isRowCallback({ method, object, arrow }: NonNullable<ReturnType<typeof asCallbackMethodCall>>, names: Names): boolean {
    if (!this.isChain(object, names)) return false
    const rows = this.values(object, names)
    const row = valuesAt(this.ctx, rows, ['0'])
    if (!areArrays(rows)) return false
    if (method === 'sort' || method === 'toSorted') return this.callback(arrow, [row, row], names)
    return ['filter', 'find', 'findLast', 'some', 'every'].includes(method) && this.callback(arrow, [row], names)
  }

  /** A callback whose own names are its parameters, each a row of the memo. */
  private callback(arrow: ParsedExpr, params: readonly (KnownValues | undefined)[], names: Names): boolean {
    if (arrow.kind !== 'arrow' || arrow.params.length > params.length) return false
    return this.expression(arrow.body, areScalarsOrNil, new Map([...names, ...arrow.params.map((name, i) => [name, params[i]] as const)]))
  }

  private values(expr: ParsedExpr, names: Names): KnownValues {
    return knownValues(this.ctx, expr, name => names.has(name) ? names.get(name) ?? null : undefined)
  }

  /** Whether any part of `value`, an expression or an IR subtree, reads the memo, a row of it, or a local that may hold a read. */
  reads(value: unknown, names: Names, seen: ReadonlySet<string> = new Set()): boolean {
    if (Array.isArray(value)) return value.some(item => this.reads(item, names, seen))
    if (typeof value !== 'object' || value === null) return false
    const expr = value as ParsedExpr
    if (expr.kind === 'identifier') return names.has(expr.name) ? names.get(expr.name) !== undefined : this.localReads(expr.name, seen)
    const inner = expr.kind === 'arrow' ? new Map([...names, ...expr.params.map(name => [name, undefined] as const)]) : names
    return Object.values(value).some(item => this.reads(item, inner, seen))
  }

  /** A local whose value is not in the tree may hold any read. */
  private localReads(name: string, seen: ReadonlySet<string>): boolean {
    if (name === this.memo) return true
    if (seen.has(name)) return false
    const { localConstants, localFunctionNames } = this.ctx.state
    const local = localConstants.find(constant => constant.name === name && !constant.isModule)
    if (!local) return localFunctionNames.has(name)
    return !local.parsed || local.parsed.kind === 'unsupported' || this.reads(local.parsed, new Map(), new Set([...seen, name]))
  }
}
