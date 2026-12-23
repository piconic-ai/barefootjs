/**
 * BF101 for a template read of a component const that no template binds and
 * no substitution replaces, so the server render shows it empty or fails:
 *
 *  - a const computed by an array method that runs a callback
 *    (`const joined = items.map(s => s).join()`);
 *  - a method call, or a getter read, on an object literal const
 *    (`const api = { count() { … } }`, `{api.count()}`).
 *
 * A refusal only: nothing is inlined. It covers the positions of the
 * component's own markup where `/* @client *\/` works, so a value handed to
 * a child or a provider, an element spread, an early `return` condition, a
 * loop preamble initializer, a `key` and the children of a raw-text host
 * (`<textarea>`) are not read here; neither is a server component, which
 * cannot carry the marker (BF006).
 *
 * As text, a value that JavaScript shows nothing for (`some()`'s boolean)
 * renders like an unbound name, so only a read whose result the syntax shows
 * to be a string or a number is refused there. A backend that fails on an
 * unbound name also refuses the other text reads it would emit (`omitsText`).
 */

import { asCallbackMethodCall, isFilterCount, mapParsedExpr, type ParsedExpr } from '../expression-parser.ts'
import { collectContextConsumers } from '../augment-inherited-props.ts'
import { isEventHandlerName } from '../event-handler-name.ts'
import { BindingScope } from '../scope/binding-scope.ts'
import { isServerComponent } from '../server-component.ts'
import { hasStableRenderValue } from '../stable-render-binding.ts'
import { staticIndexKey } from '../static-const-member.ts'
import { walkTemplatePositions, type TemplatePosition } from '../template-position-walk.ts'
import type { CompilerError, ComponentIR, ConstantInfo, ObjectAccessor } from '../types.ts'

/** A read of an unbound const, and whether its value shows as text. */
interface UnboundRead {
  subject: string
  visible: boolean
}

type ReadOf = (expr: ParsedExpr, enclosing: ReadonlySet<string>) => UnboundRead | undefined

interface UnboundConsts {
  callbacks: ReadonlyMap<string, UnboundRead>
  objects: ReadonlyMap<string, ReadonlyMap<string, UnboundRead & Pick<ObjectAccessor, 'kind'>>>
}

/** What an adapter whose render fails on an unbound name tells the check. */
export interface UnreadableConstReadOptions {
  /** Whether the adapter emits no read for `expr` in text position (`planTextDisplay`). */
  omitsText?: (expr: ParsedExpr, scope: BindingScope) => boolean
}

export function refuseUnreadableConstReads(
  ir: ComponentIR,
  errors: CompilerError[],
  { omitsText }: UnreadableConstReadOptions = {},
): void {
  const refused = (error: CompilerError) => error.code === 'BF101' && error.severity === 'error'
  // A component the lowering already refuses gets no second diagnostic for the
  // same cause, which may sit at the const's declaration rather than the read.
  if (isServerComponent(ir) || ir.errors.some(refused) || errors.some(refused)) return
  const reported = new Set<string>()
  const consts = unboundConsts(ir)
  if (consts.callbacks.size === 0 && consts.objects.size === 0) return
  const component = BindingScope.forComponent(ir.metadata.propsObjectName ?? null)
  walkTemplatePositions(ir.root, position => {
    if (!hasClientEscape(position)) return
    const readOf = readsAt(consts, position.scope)
    const read = firstRead(position.expr, readOf)
    if (!read) return
    // As text the read is left alone only when it can print nothing: the syntax
    // shows no value, and a backend that fails on the name never emits it. An
    // adapter's type for the read alone is not enough, since a `.join()` over an
    // `.includes()` filter is typed a boolean and omitted.
    if (position.role === 'text' && !showsAsText(position.expr, readOf) &&
      (omitsText?.(position.expr, position.scope ?? component) ?? true)) return
    // One attribute is walked whole and again per structured part.
    const at = `${position.loc.start.line}:${position.loc.start.column}`
    if (reported.has(at)) return
    reported.add(at)
    errors.push(diagnostic(position, read))
  }, component)
}

/** Whether the read is one the component's markup makes and `/* @client *\/` can defer. */
function hasClientEscape({ role, childProp, rawTextChild, attrName, host }: TemplatePosition): boolean {
  if (childProp || rawTextChild || role === 'spread' || role === 'preamble-init') return false
  if (host?.kind === 'condition' && host.node.type === 'if-statement') return false
  return attrName === undefined || (attrName !== 'key' && attrName !== 'ref' && !isEventHandlerName(attrName))
}

function diagnostic({ loc }: TemplatePosition, read: UnboundRead): CompilerError {
  return {
    code: 'BF101',
    severity: 'error',
    message: `${read.subject}, which no template evaluates. The server render would show this read empty, or fail.`,
    loc,
    suggestion: {
      message: 'Compute the value in the backend and pass it as a prop, or defer the read to the client with /* @client */.',
      escape: [{ kind: 'client-directive' }],
    },
  }
}

function unboundConsts(ir: ComponentIR): UnboundConsts {
  const { metadata } = ir
  // A template holds each of these under its name, so a const of the same
  // name is read as that value instead.
  const bound = new Set([
    ...metadata.propsParams.map(p => p.name),
    ...metadata.signals.map(s => s.getter),
    ...metadata.memos.map(m => m.name),
    ...collectContextConsumers(metadata).map(c => c.localName),
  ])
  const callbacks = new Map<string, UnboundRead>()
  const objects = new Map<string, Map<string, UnboundRead & Pick<ObjectAccessor, 'kind'>>>()
  for (const constant of metadata.localConstants ?? []) {
    const { name } = constant
    if (constant.isModule || bound.has(name) || !hasStableRenderValue(constant)) continue
    if (constant.objectAccessors) {
      objects.set(name, new Map(constant.objectAccessors.map(member => [member.name, {
        kind: member.kind,
        subject: member.kind === 'getter'
          ? `'${name}.${member.name}' is a getter of an object literal const`
          : `'${name}.${member.name}()' calls a method of an object literal const`,
        visible: member.returns !== undefined && showsValue(member.returns),
      }])))
    } else if (isCallbackComputed(constant)) {
      callbacks.set(name, {
        subject: `'${name}' is computed by an array method with a callback`,
        visible: showsValue(constant.parsed!),
      })
    }
  }
  return { callbacks, objects }
}

/**
 * Whether the const's value comes out of an array method's callback in a
 * form no substitution replaces: an object or array literal is read member by
 * member, a static value is recorded in `renderValue`, and a
 * `.filter(…).length` count is inlined.
 */
function isCallbackComputed(constant: ConstantInfo): boolean {
  const { parsed } = constant
  if (!parsed || !constant.containsArrow || constant.renderValue) return false
  if (constant.isJsx || constant.isJsxFunction || constant.isFunctionValue) return false
  if (constant.systemConstructKind || constant.callsFunctionLiteral) return false
  if (parsed.kind === 'object-literal' || parsed.kind === 'array-literal' || isFilterCount(parsed)) return false
  let runsCallback = false
  mapParsedExpr(parsed, expr => {
    runsCallback ||= asCallbackMethodCall(expr) !== null
    return null
  })
  return runsCallback
}

/** Which unbound const `expr` itself reads, in the scope of a position. */
function readsAt({ callbacks, objects }: UnboundConsts, scope: BindingScope | undefined): ReadOf {
  const isLocal = (name: string, enclosing: ReadonlySet<string>) => enclosing.has(name) || !!scope?.isBound(name)
  const member = (object: ParsedExpr, key: string | null, enclosing: ReadonlySet<string>) => {
    if (object.kind !== 'identifier' || isLocal(object.name, enclosing)) return undefined
    return key === null ? undefined : objects.get(object.name)?.get(key)
  }
  const access = (expr: ParsedExpr, enclosing: ReadonlySet<string>) => {
    if (expr.kind === 'member') return member(expr.object, expr.property, enclosing)
    if (expr.kind === 'index-access') return member(expr.object, staticIndexKey(expr.index), enclosing)
    return undefined
  }
  const method = (read: ReturnType<typeof member>) => read?.kind === 'method' ? read : undefined
  return (expr, enclosing) => {
    if (expr.kind === 'identifier') return isLocal(expr.name, enclosing) ? undefined : callbacks.get(expr.name)
    if (expr.kind === 'call') return method(access(expr.callee, enclosing))
    // A method named like an array method (`api.join()`) parses as that method.
    if (expr.kind === 'array-method') return method(member(expr.object, expr.method, enclosing))
    const read = access(expr, enclosing)
    return read?.kind === 'getter' ? read : undefined
  }
}

function firstRead(expr: ParsedExpr, readOf: ReadOf): UnboundRead | undefined {
  let found: UnboundRead | undefined
  mapParsedExpr(expr, (node, enclosing) => {
    found ??= readOf(node, enclosing)
    return null
  })
  return found
}

const NOTHING_READ: ReadOf = () => undefined
const NONE: ReadonlySet<string> = new Set()
const ARITHMETIC = new Set(['+', '-', '*', '/', '%', '**'])
/** `array-method` names whose result is a string or a number. */
const SCALAR_METHODS = new Set([
  'join', 'indexOf', 'lastIndexOf', 'toLowerCase', 'toUpperCase', 'trim', 'trimStart', 'trimEnd',
  'toFixed', 'replace', 'replaceAll', 'repeat', 'padStart', 'padEnd',
])

/**
 * Whether the syntax shows that `expr` can print something: it is a string or
 * a number, or one of its branches is.
 */
function showsValue(expr: ParsedExpr, readOf: ReadOf = NOTHING_READ): boolean {
  const read = readOf(expr, NONE)
  if (read) return read.visible
  switch (expr.kind) {
    case 'literal':
      return expr.literalType === 'number' || (expr.literalType === 'string' && expr.value !== '')
    case 'template-literal':
      return true
    case 'binary':
      return ARITHMETIC.has(expr.op)
    case 'conditional':
      return showsValue(expr.consequent, readOf) || showsValue(expr.alternate, readOf)
    case 'logical':
      return showsValue(expr.left, readOf) || showsValue(expr.right, readOf)
    case 'member':
      return expr.property === 'length'
    case 'array-method':
      return SCALAR_METHODS.has(expr.method)
    case 'call':
      return showsCallResult(expr)
    default:
      return false
  }
}

function showsCallResult(expr: ParsedExpr): boolean {
  const call = asCallbackMethodCall(expr)
  if (!call) return false
  switch (call.method) {
    case 'findIndex':
    case 'findLastIndex':
      return true
    case 'map':
      return showsValue(call.arrow.body)
    case 'reduce':
    case 'reduceRight': {
      // The initial value gives the result's type.
      const initial = call.args[0]
      return initial?.kind === 'literal' && (initial.literalType === 'number' || initial.literalType === 'string')
    }
    default:
      return false
  }
}

/**
 * Whether reading the unbound value as empty changes the text `expr` prints.
 * A comparison or `!` prints nothing either way.
 */
function showsAsText(expr: ParsedExpr, readOf: ReadOf): boolean {
  const read = readOf(expr, NONE)
  if (read) return read.visible
  const reads = (part: ParsedExpr) => firstRead(part, readOf) !== undefined
  switch (expr.kind) {
    case 'template-literal':
      return reads(expr)
    case 'binary':
      return ARITHMETIC.has(expr.op) && reads(expr)
    case 'conditional':
      return reads(expr.test)
        ? showsValue(expr.consequent, readOf) || showsValue(expr.alternate, readOf)
        : showsAsText(expr.consequent, readOf) || showsAsText(expr.alternate, readOf)
    case 'logical':
      return (reads(expr.left) && showsValue(expr.right, readOf)) ||
        showsAsText(expr.left, readOf) || showsAsText(expr.right, readOf)
    case 'member':
      return expr.property === 'length' && reads(expr.object)
    case 'array-method':
      return SCALAR_METHODS.has(expr.method) && reads(expr)
    default:
      return false
  }
}
