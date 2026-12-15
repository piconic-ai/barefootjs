/**
 * Spread-bag codegen: lower JSX `{...spread}` attributes to Go.
 *
 * Free functions over a {@link GoEmitContext}. Two entry points:
 *   - `collectSpreadSlots` walks the IR (stopping at loop bodies) to gather the
 *     `SpreadSlotInfo` entries plumbed onto the Input/Props structs.
 *   - `buildSpreadInitializer` builds the Go expression for a spread bag's
 *     initial value placed inside `NewXxxProps`: signal-getter object literals,
 *     destructured / SolidJS-style / rest props, and conditional inline-object
 *     spreads.
 */

import ts from 'typescript'

import { inlineIntersectionMembers, parseExpression, parseRecordIndexAccess } from '@barefootjs/jsx'
import type {
  ComponentIR,
  IRNode,
  IRElement,
  IRFragment,
  IRConditional,
  IRIfStatement,
  IRComponent,
  IRProvider,
  IRAsync,
  ParsedExpr,
  JsSourceText,
} from '@barefootjs/jsx'

import type { GoEmitContext } from '../emit-context.ts'
import { restBagBinding, restBagField, type SpreadSlotInfo } from '../lib/types.ts'
import { capitalizeFieldName } from '../lib/go-naming.ts'
import { resolvePropGoType } from '../props/prop-types.ts'
import { getterCallName } from '../memo/memo-seed-shape.ts'
import { signalConstructorSeed } from '../type/state-fields.ts'

/** A raw top-level intrinsic-element spread attr, before bag-source classification. */
interface RawSpreadAttr {
  slotId: string
  expr: string
  parsed: ParsedExpr | undefined
  templateExpr: JsSourceText | undefined
}

/**
 * Walk the IR (elements, fragments, conditionals, providers, async, components)
 * but stop at loop bodies. Each `'spread'` attr value with a `slotId` becomes
 * one entry. Shared by `collectSpreadSlots` (classifies each into
 * `SpreadSlotInfo`) and `collectRestBagSpreadFields` (picks out the ones fed
 * by a specific rest binding) — the SAME traversal answers both questions, so
 * it lives once here rather than twice.
 */
function collectRawSpreadAttrs(node: IRNode, result: RawSpreadAttr[]): void {
  if (node.type === 'element') {
    const element = node as IRElement
    for (const attr of element.attrs) {
      if (attr.value.kind !== 'spread') continue
      if (!attr.value.slotId) continue
      result.push({
        slotId: attr.value.slotId,
        expr: attr.value.expr,
        parsed: attr.value.parsed,
        templateExpr: attr.value.templateExpr,
      })
    }
    for (const child of element.children) {
      collectRawSpreadAttrs(child, result)
    }
    return
  }
  if (node.type === 'fragment') {
    const fragment = node as IRFragment
    for (const child of fragment.children) {
      collectRawSpreadAttrs(child, result)
    }
    return
  }
  if (node.type === 'conditional') {
    const cond = node as IRConditional
    collectRawSpreadAttrs(cond.whenTrue, result)
    if (cond.whenFalse) collectRawSpreadAttrs(cond.whenFalse, result)
    return
  }
  if (node.type === 'if-statement') {
    const stmt = node as IRIfStatement
    collectRawSpreadAttrs(stmt.consequent, result)
    if (stmt.alternate) collectRawSpreadAttrs(stmt.alternate, result)
    return
  }
  if (node.type === 'component') {
    const comp = node as IRComponent
    // `IRComponent.children` are the JSX children passed to *this* instance at
    // the call site (`<Child>...</Child>`) — part of the PARENT's IR, evaluated
    // in the parent's render scope, so spreads inside them belong on the
    // parent's Props struct. The child's own template body is a separate
    // `ComponentIR` compiled in a separate `generate()` pass, so the recursion
    // never crosses a component boundary and per-component `spreadIdCounter`
    // can't collide across unrelated components.
    for (const child of comp.children) {
      collectRawSpreadAttrs(child, result)
    }
    return
  }
  if (node.type === 'provider') {
    const p = node as IRProvider
    for (const child of p.children) {
      collectRawSpreadAttrs(child, result)
    }
    return
  }
  if (node.type === 'async') {
    const a = node as IRAsync
    collectRawSpreadAttrs(a.fallback, result)
    for (const child of a.children) {
      collectRawSpreadAttrs(child, result)
    }
    return
  }
  // Loops are intentionally not descended — loop-internal spreads emit
  // `{{bf_spread_attrs <go-expr>}}` inline from `elementAttrEmitter.emitSpread`
  // instead of plumbing through a Props struct field.
}

/**
 * Walk the IR (elements, fragments, conditionals, providers, async, components)
 * but stop at loop bodies. Each `'spread'` attr value with a `slotId` becomes
 * one `SpreadSlotInfo` entry.
 */
export function collectSpreadSlots(ctx: GoEmitContext, node: IRNode): SpreadSlotInfo[] {
  const raw: RawSpreadAttr[] = []
  collectRawSpreadAttrs(node, raw)
  return raw.map(r => ({ ...r, bagSource: classifySpreadBagSource(ctx, r.expr) }))
}

/**
 * The `Spread_<slotId>` field name(s) an element spread of `restPropsName`
 * (`{...rest}` on some element in the tree, as opposed to a member read like
 * `rest.header`) renders from — see `ChildComponentShape.restBagSpreadFields`
 * and `restBagOverrideFields` (`lib/types.ts`) for why a dynamic per-instance
 * rest-bag override needs this IN ADDITION TO `restBagField`. No `GoEmitContext`
 * needed: `restPropsName` is passed directly (a REGISTRATION-time caller, like
 * `registerChildComponentShape`, has the child's `ir.metadata.restPropsName`
 * but no live emit context bound to that child yet — the child's own
 * `generate()` pass hasn't run).
 */
export function collectRestBagSpreadFields(root: IRNode, restPropsName: string): string[] {
  const raw: RawSpreadAttr[] = []
  collectRawSpreadAttrs(root, raw)
  return raw.filter(r => r.expr.trim() === restPropsName).map(r => r.slotId)
}

/**
 * Decide how a spread bag is plumbed onto the Input/Props structs. A
 * bare-identifier spread matching `restPropsName` is open-ended (Go can't
 * enumerate the keys), so the caller supplies the bag via an Input-side
 * `map[string]any` field (`input-bag`). Every other shape — signal getter,
 * `propsObjectName`, plain propsParam, object literal — is built inline in
 * `NewXxxProps` from compile-time-known data (`inline`).
 */
function classifySpreadBagSource(ctx: GoEmitContext, spreadExpr: string): 'input-bag' | 'inline' {
  const trimmed = spreadExpr.trim()
  if (/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(trimmed)
    && ctx.state.restPropsName === trimmed) {
    return 'input-bag'
  }
  return 'inline'
}

/**
 * A SolidJS-style props object's `{...props}` bag: every Input field as a
 * bag key (caller-facing name, as the spread's external shape has it; the
 * props-object pattern has no aliasing). A props object read as a whole
 * also carries the caller's undeclared keys, in its rest bag
 * (`restBagBinding`, field `restBagField`). The two key sets are disjoint, so the merge order only
 * fixes which map wins a key neither should hold: the declared one, as
 * written last.
 */
function propsObjectSpreadInitializer(ir: ComponentIR, propsObject: string): string {
  const entries = ir.metadata.propsParams.map(p =>
    `${JSON.stringify(p.sourceName ?? p.name)}: in.${capitalizeFieldName(p.sourceName ?? p.name)}`,
  )
  const declared = `map[string]any{${entries.join(', ')}}`
  const bag = restBagBinding(ir.metadata) === propsObject ? restBagField(ir.metadata) : null
  return bag ? `bf.Merge(in.${bag}, ${declared})` : declared
}

/**
 * Lower a signal's carried object-literal initial value into a Go
 * `map[string]any{...}` literal. Conservative subset: string/number/boolean/null
 * values (and a signed-number `{count: -1}`) keyed by identifier or
 * string-literal keys.
 *
 * @returns `null` (→ caller falls back to BF101) for any other shape — a
 *   non-object init, or a shorthand / nested-object / computed / call value.
 */
function parsedObjectLiteralToGoMap(parsed: ParsedExpr | undefined): string | null {
  if (!parsed || parsed.kind !== 'object-literal') return null
  const entries: string[] = []
  for (const prop of parsed.properties) {
    // A spread (`{ ...t }`, #2696 Step 2) has no static key/value pair this
    // conservative Go-map bake can express — bail, same as any other
    // unsupported shape.
    if (prop.kind === 'spread') return null
    // Reject a numeric key (`{ 1: 'a' }`); `keyKind` distinguishes it from a
    // string `'1'` key.
    if (prop.keyKind === 'numeric') return null
    const v = prop.value
    let goVal: string
    if (v.kind === 'literal' && v.literalType === 'string') {
      goVal = JSON.stringify(v.value)
    } else if (v.kind === 'literal' && v.literalType === 'number') {
      // `raw` is the exact numeric token; `value` is the fallback.
      goVal = v.raw ?? String(v.value)
    } else if (
      // `-1` / `+1` parse as a unary over a numeric literal — accept both signs.
      v.kind === 'unary'
      && (v.op === '-' || v.op === '+')
      && v.argument.kind === 'literal'
      && v.argument.literalType === 'number'
    ) {
      const sign = v.op === '-' ? '-' : ''
      goVal = `${sign}${v.argument.raw ?? String(v.argument.value)}`
    } else if (v.kind === 'literal' && v.literalType === 'boolean') {
      goVal = v.value ? 'true' : 'false'
    } else if (v.kind === 'literal' && v.literalType === 'null') {
      goVal = 'nil'
    } else {
      return null
    }
    entries.push(`${JSON.stringify(prop.key)}: ${goVal}`)
  }
  return `map[string]any{${entries.join(', ')}}`
}

/**
 * Build a Go expression for a JSX spread bag's initial value, placed inside
 * `NewXxxProps`'s return literal.
 *
 * Supported shapes:
 *   - Signal-getter call (`attrs()`): emit the signal's object literal as a Go
 *     `map[string]any{...}`.
 *   - Bare identifier matching a destructured `propsParam`: emit `in.<Field>`.
 *   - Bare identifier matching `propsObjectName` (SolidJS-style `props`):
 *     enumerate `propsParams` into an inline `map[string]any{...}` (each Input
 *     field becomes a bag key).
 *   - Bare identifier matching `restPropsName` (destructured rest): emit
 *     `in.<Field>` against the `map[string]any` Input field added for
 *     `input-bag` slots; the caller populates the open-ended rest values.
 *
 * @returns `null` for unsupported shapes so the caller can raise a narrowed
 *   BF101 with the offending expression.
 */
export function buildSpreadInitializer(
  ctx: GoEmitContext,
  spreadExpr: string,
  ir: ComponentIR,
  parsed?: ParsedExpr,
): string | null {
  const trimmed = spreadExpr.trim()
  // Conditional inline-object spread `{...(COND ? { 'k': v } : {})}` (either
  // branch possibly `{}`). The falsy branch yields an empty map so the key is
  // OMITTED rather than rendered as `k=""` (`SpreadAttrs` does NOT filter empty
  // strings). Consume the carried `parsed` tree; when absent (older/hand-built
  // IR), parse `trimmed` once as a fallback.
  const conditionalTree = parsed ?? parseExpression(trimmed)
  const conditional = buildConditionalSpreadInitializer(ctx, conditionalTree, ir)
  if (conditional !== undefined) return conditional
  const getter = getterCallName(conditionalTree)
  if (getter) {
    const signal = ir.metadata.signals.find(s => s.getter === getter)
    // A generic settled map does not implement intrinsic spread semantics.
    // Leave unsupported bags to the caller's BF101.
    if (signal && signal.initialValue) {
      const goMap = parsedObjectLiteralToGoMap(signal.parsed)
      if (goMap) return signalConstructorSeed(ctx, signal, ir.metadata.propsParams, new Map(), {
        kind: 'field', goType: 'map[string]any',
      }, { literalOnly: true, lower: () => goMap })
    }
    return null
  }
  // Bare-identifier paths.
  if (/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(trimmed)) {
    // 1. Destructured-from-props parameter `function({ extras }: P)` →
    //    `{...extras}` resolves to `in.Extras`.
    const param = ir.metadata.propsParams.find(p => p.name === trimmed)
    if (param) return destructuredPropBag(ctx, param, ir)
    // 2. SolidJS-style props object: `function(props: P)` → spread
    //    `{...props}` enumerates all propsParams into a `map[string]any`
    //    literal; every Input field becomes a bag key. When `propsParams` is
    //    empty (analyzer couldn't enumerate the type), the literal is
    //    `map[string]any{}`: SSR renders no spread attrs, but the CSR
    //    `applyRestAttrs` hydrate path still applies them — worse than full
    //    enumeration, better than BF101 blocking the build.
    if (ir.metadata.propsObjectName === trimmed) return propsObjectSpreadInitializer(ir, trimmed)
    // 3. Destructured-rest identifier `function({a, ...rest}: P)`. The rest's
    //    key set is open-ended, so `generateInputStruct` added an Input field
    //    named after the rest binding (`rest` → `Rest`); callers write
    //    `XxxInput{Rest: ...}` with the same identifier they saw in source.
    //    Forward it through.
    if (ir.metadata.restPropsName === trimmed) {
      return `in.${restBagField(ir.metadata)!}`
    }
    // 4. Function-scope local const holding a conditional inline-object spread:
    //    `const sizeAttrs = size ? {…} : {}` then `{...sizeAttrs}`. Resolve to
    //    its initializer text and route through the conditional-spread lowering.
    //    Only function-scope (`!isModule`) consts qualify, and the initializer
    //    must itself be a conditional-of-object-literals (else fall through to
    //    BF101).
    const localConst = (ir.metadata.localConstants ?? []).find(
      c => c.name === trimmed && !c.isModule,
    )
    if (localConst?.value !== undefined) {
      const initTrimmed = localConst.value.trim()
      // Reject a const resolving to a bare identifier to avoid an unbounded
      // resolution loop / non-literal forwarding.
      if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(initTrimmed)) {
        const resolved = buildConditionalSpreadInitializer(ctx, parseExpression(initTrimmed), ir)
        // `undefined` → not a conditional-spread shape; fall through to
        // BF101. `null` → that shape but unconvertible; also BF101.
        if (resolved) return resolved
        if (resolved === null) return null
      }
    }
  }
  return null
}

/**
 * The `map[string]any` bag a spread of the destructured prop `param`
 * (`{ bag }: P` with `{...bag}`) reads: its input field, as it is when the
 * field is typed so, else through `bf.Omit` with no excluded key, which
 * copies a map's keys and a struct's members under their JS names, and
 * reads nil or an omitted prop as an empty bag, as JSX spreads it.
 *
 * An `interface{}` field (a record, an optional object prop) holds the
 * caller's JS value, so any key reaches it. A struct field holds only the
 * members its type declares: it is read only for a closed object type
 * ({@link isClosedObjectType}). Null (BF101) for any other field, whose
 * keys the Go value does not carry.
 */
function destructuredPropBag(
  ctx: GoEmitContext,
  param: ComponentIR['metadata']['propsParams'][number],
  ir: ComponentIR,
): string | null {
  const field = `in.${capitalizeFieldName(param.sourceName ?? param.name)}`
  const goType = resolvePropGoType(ctx, param, ctx.state.propTypeOverrides)
  if (goType === 'map[string]any' || goType === 'map[string]interface{}') return field
  if (goType === 'interface{}' || (param.type !== undefined && isClosedObjectType(param.type, ir))) return `bf.Omit(${field})`
  return null
}

/**
 * Whether `type` is an object type whose declared properties are its whole
 * key set: an inline object type with only plain properties, an inline
 * intersection whose members are all known (`inlineIntersectionMembers`,
 * which the struct is synthesized from), or a named type declared in this
 * file as one, inheriting nothing.
 */
function isClosedObjectType(type: NonNullable<ComponentIR['metadata']['propsParams'][number]['type']>, ir: ComponentIR): boolean {
  if (type.kind === 'object') return !type.openMembers && !type.inherits
  if (type.inherits) return inlineIntersectionMembers(type, ir.metadata) !== null
  if (type.kind !== 'interface') return false
  const def = (ir.metadata.typeDefinitions ?? []).find(d => d.name === type.raw)
  return def !== undefined && def.properties !== undefined && !def.openMembers && !def.inherits
}

/**
 * Lower a conditional inline-object spread `(COND ? { 'aria-describedby':
 * describedBy } : {})` into a Go IIFE that conditionally builds the map (the
 * falsy branch OMITS the key rather than rendering it as an empty string, which
 * `SpreadAttrs` does not filter):
 *
 *   func() map[string]any {
 *     if bf.Truthy(in.DescribedBy) {
 *       return map[string]any{"aria-describedby": in.DescribedBy}
 *     }
 *     return map[string]any{}
 *   }()
 *
 * @returns `undefined` when the expression is NOT a ternary of object literals
 *   (caller tries other shapes); `null` when it IS that shape but a part can't
 *   be converted (non-static key, unsupported condition) → caller raises BF101;
 *   the Go IIFE string when fully convertible.
 */
function buildConditionalSpreadInitializer(
  ctx: GoEmitContext,
  expr: ParsedExpr | undefined,
  ir: ComponentIR,
): string | null | undefined {
  // `parseExpression` already unwraps redundant parentheses.
  if (!expr || expr.kind !== 'conditional') return undefined
  const whenTrue = expr.consequent
  const whenFalse = expr.alternate
  if (whenTrue.kind !== 'object-literal' || whenFalse.kind !== 'object-literal') {
    return undefined
  }
  // Condition → Go bool against `in.`, type-aware on the prop.
  const goCond = conditionToGoBool(expr.test, ir)
  if (goCond === null) return null
  const trueMap = objectLiteralToGoSpreadMap(ctx, whenTrue, ir)
  const falseMap = objectLiteralToGoSpreadMap(ctx, whenFalse, ir)
  if (trueMap === null || falseMap === null) return null
  return (
    `func() map[string]any {\n` +
    `\t\tif ${goCond} {\n` +
    `\t\t\treturn ${trueMap}\n` +
    `\t\t}\n` +
    `\t\treturn ${falseMap}\n` +
    `\t}()`
  )
}

/**
 * Convert a conditional-spread condition to a Go bool in the `in.` context.
 * Supports a bare prop identifier (`describedBy`) and its negation, type-aware:
 *   string  → `in.X != ""`
 *   boolean → `in.X`
 *   number  → `in.X != 0`
 *   unknown / interface{} → `bf.Truthy(in.X)`
 * For interface{}, `bf.Truthy` gives faithful JS truthiness; a string-biased
 * `!= ""` test would misread an interface holding `0` / `false` as truthy.
 *
 * @returns `null` for any other shape (caller → BF101).
 */
function conditionToGoBool(
  condition: ParsedExpr,
  ir: ComponentIR,
): string | null {
  let node = condition
  let negate = false
  if (node.kind === 'unary' && node.op === '!') {
    negate = true
    node = node.argument
  }
  if (node.kind !== 'identifier') return null
  const param = ir.metadata.propsParams.find(p => p.name === node.name)
  if (!param) return null
  const field = `in.${capitalizeFieldName(param.sourceName ?? param.name)}`
  const prim = param.type.kind === 'primitive' ? param.type.primitive : undefined
  let truthy: string
  if (prim === 'boolean') {
    truthy = field
  } else if (prim === 'number') {
    truthy = `${field} != 0`
  } else if (prim === 'string') {
    truthy = `${field} != ""`
  } else {
    // unknown / interface{}: route through `bf.Truthy` (the `Boolean(x)`
    // equivalent) for faithful JS truthiness; `!= ""` would misread an
    // interface holding `0` / `false`.
    truthy = `bf.Truthy(${field})`
  }
  if (!negate) return truthy
  // Negation: `!` applies to the whole truthiness test.
  if (prim === 'boolean') return `!${field}`
  if (prim === 'number') return `${field} == 0`
  if (prim === 'string') return `${field} == ""`
  return `!bf.Truthy(${field})`
}

/**
 * Convert a static object literal (`{ 'aria-describedby': describedBy }`) into a
 * Go `map[string]any{...}` for a conditional spread. Only static
 * string/identifier keys; values resolve prop identifiers to `in.Field` and
 * string literals to Go string literals. Empty object → `map[string]any{}`.
 *
 * @returns `null` for any computed/spread/dynamic key or unsupported value
 *   (caller → BF101).
 */
function objectLiteralToGoSpreadMap(
  ctx: GoEmitContext,
  obj: Extract<ParsedExpr, { kind: 'object-literal' }>,
  ir: ComponentIR,
): string | null {
  const entries: string[] = []
  for (const prop of obj.properties) {
    // A spread (`{ ...t }`, #2696 Step 2) isn't a per-key entry this
    // conditional-spread inline lowering can express — bail (the docstring
    // already declares spread out-of-scope for this function).
    if (prop.kind === 'spread') return null
    // Shorthand (`{ describedBy }`) is unsupported.
    if (prop.shorthand) return null
    // Reject a numeric key (`{ 1: x }`); `keyKind` distinguishes it from a
    // string `'1'` key.
    if (prop.keyKind === 'numeric') return null
    const key = prop.key
    const val = prop.value
    let goVal: string
    if (val.kind === 'literal' && val.literalType === 'string') {
      goVal = JSON.stringify(val.value)
    } else if (val.kind === 'identifier') {
      const param = ir.metadata.propsParams.find(p => p.name === val.name)
      if (!param) return null
      goVal = `in.${capitalizeFieldName(param.sourceName ?? param.name)}`
    } else {
      const indexed = recordIndexAccessToGoMap(ctx, val, ir)
      if (indexed === null) return null
      goVal = indexed
    }
    entries.push(`${JSON.stringify(key)}: ${goVal}`)
  }
  return `map[string]any{${entries.join(', ')}}`
}

/**
 * Lower a spread-object VALUE of the form `IDENT[KEY]` where:
 *   - `IDENT` resolves via `localConstants` to a MODULE-scope object literal
 *     whose property values are all scalar literals under static keys (a
 *     `Record<staticKeys, scalar>` map like `sizeMap`), AND
 *   - `KEY` is a bare identifier that is a prop.
 * Emits an inline indexed Go map:
 *   `map[string]any{"sm": 16, ...}[fmt.Sprint(in.Size)]`
 * (`fmt.Sprint` coerces the prop to the map's string key space — sets `usesFmt`
 * so the `"fmt"` import is added).
 *
 * @returns the Go string, else `null` (caller → BF101) for any non-scalar
 *   value, non-static key, or non-prop index.
 */
function recordIndexAccessToGoMap(
  ctx: GoEmitContext,
  val: ParsedExpr,
  ir: ComponentIR,
): string | null {
  // `parseRecordIndexAccess` (shared parser) takes a `ts.Expression` and only
  // accepts `IDENT[KEY]` with identifier object and index, so rebuild exactly
  // that node from the carried tree via `ts.factory`. Any other shape
  // short-circuits to `null` here.
  if (
    val.kind !== 'index-access'
    || val.object.kind !== 'identifier'
    || val.index.kind !== 'identifier'
  ) {
    return null
  }
  const tsVal = ts.factory.createElementAccessExpression(
    ts.factory.createIdentifier(val.object.name),
    ts.factory.createIdentifier(val.index.name),
  )
  // Shared structural parse; this wrapper only does the Go-specific emit.
  const parsed = parseRecordIndexAccess(
    tsVal,
    ir.metadata.localConstants ?? [],
    ir.metadata.propsParams,
  )
  if (!parsed) return null
  const entries = parsed.entries.map(e => {
    const mapVal = e.value.kind === 'number' ? e.value.text : JSON.stringify(e.value.text)
    return `${JSON.stringify(e.key)}: ${mapVal}`
  })
  ctx.state.usesFmt = true
  // `parsed.indexPropName` is the LOCAL binding (`parseRecordIndexAccess` is
  // shared with other adapters and stays name-agnostic); resolve the Input
  // field caller-facing here (#2525) rather than in the shared parser.
  const indexParam = ir.metadata.propsParams.find(p => p.name === parsed.indexPropName)
  const field = `in.${capitalizeFieldName(indexParam?.sourceName ?? parsed.indexPropName)}`
  return `map[string]any{${entries.join(', ')}}[fmt.Sprint(${field})]`
}
