/**
 * Rows of a `.filter()` / `.slice()` memo as the Go struct the template reads.
 *
 * The evaluator builds object rows as maps keyed by the source spelling
 * (`id`), which the template's field reads (`.ID`) miss. The memo is computed
 * over the maps, so only its result is converted.
 */

import type { ComponentIR, MemoInfo, ParsedExpr, TypeInfo } from '@barefootjs/jsx'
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

/**
 * Whether the component reads any value by a key only known at run time. Such
 * a read of a struct row matches the key case-insensitively, where the map row
 * matches it exactly, so no rows are converted then. A lookup into a module
 * object const (`styles[row.kind]`) reads the const, not a row.
 */
export function readsByDynamicKey(ir: ComponentIR): boolean {
  const lookupTables = new Set(
    (ir.metadata.localConstants ?? [])
      .filter(c => c.isModule && c.parsed?.kind === 'object-literal')
      .map(c => c.name),
  )
  const seen = new Set<object>()
  const visit = (node: unknown): boolean => {
    if (typeof node !== 'object' || node === null || seen.has(node)) return false
    seen.add(node)
    const expr = node as ParsedExpr
    if (expr.kind === 'index-access' && expr.index.kind !== 'literal' &&
        !(expr.object.kind === 'identifier' && lookupTables.has(expr.object.name))) return true
    return Object.values(node).some(visit)
  }
  return visit(ir.root) || visit(ir.metadata)
}

/**
 * `value`, the constructor seed of `memo`, with its rows converted to their
 * struct. `bf.Coerce` cannot take every value (a caller's `NaN` panics), so
 * this is limited to rows written as literals that the struct reproduces key
 * for key; anything else is returned as is.
 */
export function asTypedRows(ctx: GoEmitContext, memo: AuthoredMemo, fieldGoType: string, value: string | null): string | null {
  if (value === null || value === 'nil' || ctx.state.readsByDynamicKey) return value
  if (fieldGoType !== '[]any' && fieldGoType !== 'interface{}') return value
  const rowType = literalRowType(ctx, memo.authoredParsed ?? memo.parsed)
  return rowType ? `bf.ToSlice(bf.Coerce([]${rowType}{}, ${value}))` : value
}

function literalRowType(ctx: GoEmitContext, body: ParsedExpr | undefined): string | null {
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
  return fields?.length && rows.elements.every(row => isStructShapedRow(row, fields)) ? rowType : null
}

/**
 * The array literal behind a module const, or behind a signal seeded with one
 * or with such a const, and its declared type: the signal's when it names a
 * row type, else the const's. Null for any other source, a prop above all.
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
  const named = /^\[\]\w+$/.test(typeInfoToGo(ctx, signal.type))
  return { type: named ? signal.type : constant?.type ?? null, elements: seed.elements }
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
