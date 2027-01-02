/**
 * Rows of a `.filter()` / `.slice()` memo as the Go struct the template reads.
 *
 * The evaluator builds object rows as maps keyed by the source spelling
 * (`id`), which the template's field reads (`.ID`) miss. The memo is computed
 * over the maps, so only its result is converted.
 */

import type { ComponentIR, IRElement, IRNode, MemoInfo, ParsedExpr, TypeInfo } from '@barefootjs/jsx'
import { asCallbackMethodCall } from '@barefootjs/jsx'

import type { GoEmitContext } from '../emit-context.ts'
import { isSynthStructFieldKey, toJsonTag } from '../lib/go-naming.ts'
import { structFieldsFor } from '../type/struct-decls.ts'
import { typeInfoToGo } from '../type/type-codegen.ts'
import { getterCallName } from './memo-seed-shape.ts'

/**
 * A memo whose body had consts inlined keeps the body as written: the one
 * place its source const, and so the rows' type, is still named. It travels
 * on the IR because `generateTypes` primes the inlined IR a second time.
 */
export type AuthoredMemo = MemoInfo & { authoredParsed?: ParsedExpr }

type Fields = NonNullable<ReturnType<typeof structFieldsFor>>

/** A loop that only maps each row to markup: nothing filters, sorts, destructures or passes rows on. */
const PLAIN_LOOP_PROPERTIES: ReadonlySet<string> = new Set([
  'type', 'array', 'arrayParsed', 'templateArray', 'arrayType', 'itemType', 'param', 'index', 'key',
  'keyReadsIndex', 'children', 'slotId', 'markerId', 'passedAsChildren', 'loc', 'isStaticArray', 'isPropDerivedArray',
  'callsReactiveGetters', 'hasFunctionCalls', 'nestedComponents', 'depth', 'arrayFreeIdentifiers',
])

/**
 * Whether the component does nothing with `memo`'s rows but read their declared
 * fields in a plain loop (and count them). A struct differs from a map to any
 * other read: `Object.entries` or an undeclared field (which a cast hides from
 * the types) fails the render, and another spelling or a run-time key matches
 * it case-insensitively. So this allows the shapes it knows and refuses all
 * others, a child component or a spread included.
 */
function rowsOnlyReadByField(ir: ComponentIR, memo: string, fields: ReadonlySet<string>): boolean {
  const { memos, signals, localConstants, localFunctions } = ir.metadata
  if (localFunctions?.some(f => !f.isModule)) return false

  /** `row` is the loop param in scope, whose only use may be `row.<field>`. */
  const safeExpr = (node: unknown, row: string | null): boolean => {
    if (typeof node !== 'object' || node === null) return true
    if (Array.isArray(node)) return node.every(child => safeExpr(child, row))
    const expr = node as ParsedExpr
    if (expr.kind === 'unsupported') return false
    if (expr.kind === 'identifier') return expr.name !== memo && expr.name !== row
    if (expr.kind === 'member') {
      if (expr.property === 'length' && getterCallName(expr.object) === memo) return true
      if (isRowRead(expr.object, row)) return false
      if (isRowRead(expr, row)) return fields.has(expr.property) && !expr.computed
    }
    // A further read off a field (`row.id.x`) fails on a string where it was
    // `undefined` on the map row's missing field.
    if (expr.kind === 'index-access' && isRowRead(expr.object, row)) return false
    if (expr.kind === 'array-method' && isRowRead(expr.object, row)) return false
    return Object.values(node).every(child => safeExpr(child, row))
  }
  const isRowRead = (expr: ParsedExpr, row: string | null): boolean =>
    row !== null && expr.kind === 'member' && expr.object.kind === 'identifier' && expr.object.name === row

  // The caller's own bag holds no row of this component.
  const isCallerBag = (expr: ParsedExpr | undefined, row: string | null): boolean =>
    expr?.kind === 'identifier' && expr.name !== row &&
    (expr.name === ir.metadata.propsObjectName || expr.name === ir.metadata.restPropsName)

  const safeAttr = ({ value }: IRElement['attrs'][number], row: string | null): boolean => {
    if (value.kind === 'spread') return isCallerBag(value.parsed, row)
    if (value.kind === 'expression') return value.parsed !== undefined && safeExpr(value.parsed, row)
    return value.kind === 'literal' || value.kind === 'boolean-attr' || value.kind === 'boolean-shorthand'
  }

  const safeNode = (node: IRNode, row: string | null): boolean => {
    switch (node.type) {
      case 'text':
        return true
      case 'expression':
        return node.parsed !== undefined && safeExpr(node.parsed, row)
      case 'conditional':
        return node.parsedCondition !== undefined && safeExpr(node.parsedCondition, row) &&
          safeNode(node.whenTrue, row) && safeNode(node.whenFalse, row)
      case 'element':
        return node.attrs.every(attr => safeAttr(attr, row)) && node.children.every(child => safeNode(child, row))
      case 'fragment':
        return node.children.every(child => safeNode(child, row))
      case 'loop': {
        const overMemo = node.arrayParsed !== undefined && getterCallName(node.arrayParsed) === memo
        // One row name at a time: a loop inside a row is refused.
        return row === null && node.arrayParsed !== undefined && !node.nestedComponents?.length &&
          Object.entries(node).every(([name, v]) => v === undefined || PLAIN_LOOP_PROPERTIES.has(name)) &&
          (overMemo || safeExpr(node.arrayParsed, null)) &&
          node.children.every(child => safeNode(child, overMemo ? node.param : null))
      }
      default:
        return false
    }
  }

  return safeNode(ir.root, null) &&
    memos.every(m => (m.parsed || m.parsedBlock) && safeExpr([m.parsed, m.parsedBlock], null)) &&
    safeExpr([signals.map(s => s.parsed), (localConstants ?? []).map(c => c.parsed)], null)
}

/**
 * `value`, the constructor seed of `memo`, with its rows converted to their
 * struct. `bf.Coerce` cannot take every value (a caller's `NaN` panics), so
 * this is limited to rows written as literals that the struct reproduces key
 * for key; anything else is returned as is.
 */
export function asTypedRows(ctx: GoEmitContext, memo: AuthoredMemo, fieldGoType: string, value: string | null): string | null {
  if (value === null || value === 'nil') return value
  if (fieldGoType !== '[]any' && fieldGoType !== 'interface{}') return value
  const rows = literalRowType(ctx, memo.authoredParsed ?? memo.parsed)
  const { ir } = ctx.state
  if (!rows || !ir || !rowsOnlyReadByField(ir, memo.name, rows.fields)) return value
  return `bf.ToSlice(bf.Coerce([]${rows.type}{}, ${value}))`
}

function literalRowType(ctx: GoEmitContext, body: ParsedExpr | undefined): { type: string; fields: Set<string> } | null {
  if (!body) return null
  const filter = asCallbackMethodCall(body)
  const source = filter?.method === 'filter'
    ? filter.object
    : body.kind === 'array-method' && body.method === 'slice' ? body.object : null
  const rows = source && literalRows(ctx, source)
  if (!rows?.type) return null
  const rowType = typeInfoToGo(ctx, rows.type).match(/^\[\](\w+)$/)?.[1]
  const definition = ctx.state.currentTypeDefinitions.find(td => td.name === rowType)
  if (!rowType || !definition) return null
  const fields = structFieldsFor(ctx, rowType, definition)
  if (!fields?.length || !rows.elements.every(row => isStructShapedRow(row, fields))) return null
  return { type: rowType, fields: new Set(fields.map(f => f.tsName)) }
}

/**
 * The array literal behind a module const, or behind a signal seeded with one
 * or with such a const, and its row type: the one synthesized for the signal,
 * else the signal's declared type when it names one, else the const's. Null for any other source, a prop above all.
 */
function literalRows(ctx: GoEmitContext, source: ParsedExpr): { type: TypeInfo | null; elements: readonly ParsedExpr[] } | null {
  const getter = getterCallName(source)
  if (!getter) {
    const constant = moduleConst(ctx, source)
    return constant?.parsed?.kind === 'array-literal'
      ? { type: constant.type, elements: constant.parsed.elements }
      : null
  }
  const signal = ctx.state.currentSignals.find(s => s.getter === getter)
  if (!signal?.parsed) return null
  const constant = moduleConst(ctx, signal.parsed)
  const seed = constant?.parsed ?? signal.parsed
  if (seed.kind !== 'array-literal') return null
  // An untyped object-array signal has a struct synthesized for its rows.
  const synthesized = ctx.state.synthStructTypes.get(getter)
  const named = /^\[\]\w+$/.test(typeInfoToGo(ctx, signal.type))
  return { type: synthesized ?? (named ? signal.type : constant?.type ?? null), elements: seed.elements }
}

/** The module const `expr` names, unless a prop or another const shares the name. */
function moduleConst(ctx: GoEmitContext, expr: ParsedExpr) {
  if (expr.kind !== 'identifier') return undefined
  // A destructured prop binds its own name; `props.x` leaves `x` to the module.
  if (!ctx.state.propsObjectName && ctx.state.currentPropsParams.some(p => p.name === expr.name)) return undefined
  const named = ctx.state.localConstants.filter(c => c.name === expr.name)
  return named.length === 1 && named[0].isModule ? named[0] : undefined
}

/** Whether `row` is an object literal that `fields`' struct reproduces key for key, in order. */
function isStructShapedRow(row: ParsedExpr, fields: Fields): boolean {
  return row.kind === 'object-literal' && row.properties.length === fields.length &&
    fields.every((field, i) => {
      const prop = row.properties[i]
      return prop.kind !== 'spread' && prop.key === field.tsName &&
        isSynthStructFieldKey(prop.key) && toJsonTag(prop.key) === prop.key &&
        prop.value.kind === 'literal' && holdsLiteral(field.goType, prop.value.value)
    })
}

function holdsLiteral(goType: string, value: unknown): boolean {
  switch (goType) {
    case 'string': return typeof value === 'string'
    case 'bool': return typeof value === 'boolean'
    case 'int': return Number.isSafeInteger(value)
    case 'float64': return Number.isFinite(value)
    default: return false
  }
}
