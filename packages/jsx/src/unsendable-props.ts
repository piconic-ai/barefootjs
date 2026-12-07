/**
 * Which props of a component call cannot be sent to the browser.
 *
 * A function, a signal, a memo, or a value read from one of them is live: it
 * belongs to the instance that created it, and serializing it (`bf-p`) loses
 * that. Two checks ask the same question and share this answer: a server
 * component passing such a prop to a `"use client"` child
 * (`server-component-boundary.ts`), and a call that crosses a scope unit
 * (`scope-units.ts`), where the child is an independent root that takes
 * serializable props only (spec/scope-ids.md "Ownership across units").
 *
 * The answer is what the IR shows: the written value, the component's own
 * declarations, and the enclosing loop rows' bindings (`BindingScope`), which
 * shadow a name.
 */

import { isEventHandlerName } from './event-handler-name.ts'
import { parseExpression, type ParsedExpr } from './expression-parser.ts'
import type { BindingScope } from './scope/binding-scope.ts'
import type { IRComponent, IRMetadata, IRProp, IRUnsendableProp } from './types.ts'

/** Component-scope and module-scope names bound to a function. */
export function localFunctionNames(metadata: IRMetadata): Set<string> {
  const names = new Set<string>()
  for (const fn of metadata.localFunctions) names.add(fn.name)
  for (const constant of metadata.localConstants) {
    if (constant.parsed?.kind === 'arrow') names.add(constant.name)
  }
  return names
}

/**
 * The parse of an expression-valued prop. Phase 1 attaches `parsed` to the calls
 * it walks; a call inside a JSX-valued prop (`pane={<Counter onSave={...} />}`)
 * is not walked, so it is parsed here instead of being taken for a plain value.
 */
function parsedValueOf(prop: IRProp): ParsedExpr | undefined {
  if (prop.value.kind !== 'expression') return undefined
  if (prop.value.parsed) return prop.value.parsed
  const text = prop.value.expr.trim()
  return text ? parseExpression(text) : undefined
}

/**
 * Whether `prop` hands the child a function: an `on*` handler name, an
 * arrow written in place, or a bare read of a local function.
 */
export function isFunctionProp(prop: IRProp, functionNames: ReadonlySet<string>): boolean {
  if (prop.value.kind !== 'expression') return false
  if (isEventHandlerName(prop.name)) return true
  const parsed = parsedValueOf(prop)
  if (!parsed) return false
  if (parsed.kind === 'arrow') return true
  return parsed.kind === 'identifier' && functionNames.has(parsed.name)
}

/** The reactive names a bare read can hand over: a signal getter, a setter (a function), a memo. */
function reactiveNameKinds(metadata: IRMetadata): ReadonlyMap<string, IRUnsendableProp['why']> {
  const kinds = new Map<string, IRUnsendableProp['why']>()
  for (const signal of metadata.signals) {
    kinds.set(signal.getter, 'signal')
    if (signal.setter) kinds.set(signal.setter, 'function')
  }
  for (const memo of metadata.memos) kinds.set(memo.name, 'memo')
  return kinds
}

/** Why `prop` cannot reach an independent root, or null when it can. */
function unsendableReason(
  prop: IRProp,
  functionNames: ReadonlySet<string>,
  reactiveNames: ReadonlyMap<string, IRUnsendableProp['why']>,
  scope: BindingScope,
): IRUnsendableProp['why'] | null {
  const value = prop.value
  if (value.kind === 'jsx-children' || value.kind === 'spread') return null
  const parsed = parsedValueOf(prop)
  if (parsed?.kind === 'identifier' && !scope.isBound(parsed.name)) {
    const reactive = reactiveNames.get(parsed.name)
    if (reactive) return reactive
  }
  if (isFunctionProp(prop, functionNames) && !(parsed?.kind === 'identifier' && scope.isBound(parsed.name))) {
    return 'function'
  }
  return prop.callsReactiveGetters ? 'reactive-read' : null
}

/** What a component's declarations say about its names, read once and used for every call in its body. */
export interface UnsendableContext {
  functionNames: ReadonlySet<string>
  reactiveNames: ReadonlyMap<string, IRUnsendableProp['why']>
}

export function unsendableContext(metadata: IRMetadata): UnsendableContext {
  return { functionNames: localFunctionNames(metadata), reactiveNames: reactiveNameKinds(metadata) }
}

/**
 * The props of `call` that cannot reach an independent root, in source order.
 * `scope` is the loop-row scope at the call. The row `key` is not a prop of the
 * child.
 */
export function unsendablePropsOf(
  call: Pick<IRComponent, 'props'>,
  context: UnsendableContext,
  scope: BindingScope,
): IRUnsendableProp[] {
  const found: IRUnsendableProp[] = []
  for (const prop of call.props) {
    if (prop.name === 'key') continue
    const why = unsendableReason(prop, context.functionNames, context.reactiveNames, scope)
    if (why) found.push({ name: prop.name, why })
  }
  return found
}
