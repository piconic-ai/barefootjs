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
 * (`<textarea>`) are not read here, nor are the places
 * {@link markerIgnored} finds; neither is a server component, which cannot
 * carry the marker (BF006).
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
import { mayBeChildOf } from './child-array.ts'
import { operandFacts } from './primitive-plan.ts'
import { collectOperandTyping, type ScopedOperandTyping } from './operand-typing.ts'
import { isServerComponent } from '../server-component.ts'
import { hasStableRenderValue } from '../stable-render-binding.ts'
import { staticIndexKey } from '../static-const-member.ts'
import { walkTemplatePositions, type TemplatePosition } from '../template-position-walk.ts'
import { walkIR } from '../ir-to-client-js/walker.ts'
import type { CompilerError, ComponentIR, ConstantInfo, IRNode, ObjectAccessor, SourceLocation } from '../types.ts'

/** A read of an unbound const, and whether its value shows as text. */
interface UnboundRead {
  name: string
  subject: string
  visible: boolean
}

/** The call a {@link UnboundConsts.found} const holds, as a read of one element of its receiver. */
type FoundElement = ParsedExpr

type ReadOf = (expr: ParsedExpr, enclosing: ReadonlySet<string>) => UnboundRead | undefined

interface UnboundConsts {
  /** The callback consts holding what `find` / `findLast` / `filter` picks. */
  found: ReadonlyMap<string, FoundElement>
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
  const typing = collectOperandTyping(ir.metadata)
  const always = alwaysPrinted(ir.root)
  const ignored = markerIgnored(ir.root)
  walkTemplatePositions(ir.root, position => {
    if (ignored.has(position.loc) || !hasClientEscape(position)) return
    const readOf = readsAt(consts, position.scope)
    const read = firstRead(position.expr, readOf)
    if (!read) return
    // As text the read is left alone only when it can print nothing: the syntax
    // shows no value, and a backend that fails on the name never emits it. An
    // adapter's type for the read alone is not enough, since a `.join()` over an
    // `.includes()` filter is typed a boolean and omitted.
    const scope = position.scope ?? component
    if (position.role === 'text' && !showsAsText(position.expr, readOf) &&
      !(always.has(position.loc) && printsFound(position.expr, consts, typing.at(scope))) &&
      (omitsText?.(position.expr, scope) ?? true)) return
    // One attribute is walked whole and again per structured part.
    const at = `${position.loc.start.line}:${position.loc.start.column}`
    if (reported.has(at)) return
    reported.add(at)
    errors.push(diagnostic(position, read, position.role === 'text' && consts.found.has(read.name)))
  }, component)
}

/** Whether the read is one the component's markup makes and `/* @client *\/` can defer. */
function hasClientEscape({ role, childProp, rawTextChild, attrName, host }: TemplatePosition): boolean {
  if (childProp || rawTextChild || role === 'spread' || role === 'preamble-init') return false
  if (host?.kind === 'condition' && host.node.type === 'if-statement') return false
  return attrName === undefined || (attrName !== 'key' && attrName !== 'ref' && !isEventHandlerName(attrName))
}

/** Where a node sits, for whether a `/* @client *\/` there takes effect. */
interface Place {
  /** The node is written where `{/* @client *\/ …}` reaches it. */
  marks: boolean
  /** The nearest ancestor other than a condition or a fragment is an element. */
  inElement: boolean
  inLoop: boolean
  /** A direct child of a loop row, through fragments only. */
  rowRoot: boolean
  inJsxProp: boolean
  /** Among the children of a component that a loop row holds or is. */
  inRowComponent: boolean
  /**
   * Where the client does not declare a const only a deferred attribute names,
   * or does not wire the attribute: under a condition, in a nested loop, or
   * under a component nested inside a loop row.
   */
  attrsUnset: boolean
  /** In a subtree the client does not wire: no marker in it takes effect. */
  unwired: boolean
  /** A child of the root fragment or of its elements, through fragments and elements only. */
  inRootFragment: boolean
}

const ROOT_PLACE: Place = {
  marks: false, inElement: false, inLoop: false, rowRoot: false,
  inJsxProp: false, inRowComponent: false, attrsUnset: false, unwired: false,
  inRootFragment: false,
}

/**
 * The locations (of a node, or of an element's attribute) where the marker
 * does not defer the read, so no refusal is offered there:
 *
 *  - a returned expression or condition, a loop row's root, and the root of a
 *    JSX prop, where the compiler drops the marker;
 *  - a row-root fragment's children, whose client row fails to build;
 *  - an `if` branch rooted at anything but an element (a component, a
 *    fragment), a root `<Async>` and a root provider around a fragment, which
 *    the client does not wire;
 *  - text in a root fragment or its elements, whose slot the client may fail
 *    to claim or may claim over a sibling;
 *  - a loop whose nearest ancestor is no element, or that sits under a
 *    component in a loop row, and everything in its rows, which the client
 *    does not render or wire;
 *  - an attribute inside a JSX prop, or under a component that sits inside a
 *    loop row (not the row itself), which the client may never set;
 *  - an attribute under a condition or in a nested loop, and text under a
 *    component in a loop row, where the client does not declare a const only
 *    the deferred read names, so its effect throws.
 */
function markerIgnored(root: IRNode): ReadonlySet<SourceLocation> {
  const ignored = new Set<SourceLocation>()
  const within = (place: Place): Place => ({ ...place, inRootFragment: false })
  const under = (place: Place): Place => ({ ...within(place), marks: true, inElement: false, rowRoot: false })
  walkIR<Place>(root, rootPlace(root), {
    element: ({ node, scope, descend }) => {
      // The wrapper the compiler adds around an element-less root is not a
      // place the source can write the marker in.
      if (node.scopeWrapper) return descend(scope)
      if (scope.inJsxProp || scope.attrsUnset || scope.unwired) for (const attr of node.attrs) ignored.add(attr.loc)
      descend({ ...under(scope), inElement: true, inRootFragment: scope.inRootFragment })
    },
    expression: ({ node, scope }) => {
      if (!scope.marks || scope.unwired || scope.inRootFragment || scope.inRowComponent) ignored.add(node.loc)
    },
    conditional: ({ node, scope, descend }) => {
      if (!scope.marks || scope.unwired) ignored.add(node.loc)
      descend({ ...within(scope), attrsUnset: true })
    },
    ifStatement: ({ node, scope, walk }) => {
      const branch = { ...scope, marks: false, inElement: false }
      for (const child of [node.consequent, node.alternate]) {
        if (!child) continue
        walk(child, child.type === 'if-statement' || isElementRooted(child) ? branch : { ...branch, unwired: true })
      }
    },
    fragment: ({ scope, descend }) => descend({ ...scope, marks: !scope.rowRoot }),
    provider: ({ scope, descend }) => descend(under(scope)),
    async: ({ scope, descend }) => descend(under(scope)),
    component: ({ scope, descend, descendJsxChildren }) => {
      const inner = {
        ...under(scope),
        inRowComponent: scope.inRowComponent || scope.inLoop,
        attrsUnset: scope.attrsUnset || (scope.inLoop && !scope.rowRoot),
      }
      descend(inner)
      descendJsxChildren({ ...inner, marks: false, inJsxProp: true })
    },
    loop: ({ node, scope, descend, walk }) => {
      const unwired = scope.unwired || !scope.inElement || scope.inRowComponent
      if (unwired) ignored.add(node.loc)
      const row = { ...within(scope), marks: false, inElement: false, inLoop: true, rowRoot: true, unwired, attrsUnset: scope.attrsUnset || scope.inLoop }
      descend(row)
      const held = { ...under(row), inRowComponent: true }
      for (const child of node.childComponent?.children ?? []) walk(child, held)
      for (const nested of node.nestedComponents ?? []) {
        for (const child of nested.children) walk(child, { ...held, attrsUnset: true })
      }
      const segments = [...(node.flatMapCallback?.segments ?? []), ...(node.preamble?.segments ?? [])]
      for (const segment of segments) if (segment.kind === 'jsx') walk(segment.ir, row)
    },
  })
  return ignored
}

/** Where the walk of {@link markerIgnored} starts, by the shape of the root. */
function rootPlace(root: IRNode): Place {
  const node = root.type === 'element' && root.scopeWrapper ? root.children[0] : root
  if (node?.type === 'fragment') return { ...ROOT_PLACE, inRootFragment: true }
  if (node?.type === 'async' || (node?.type === 'provider' && node.children.some(child => child.type === 'fragment'))) {
    return { ...ROOT_PLACE, unwired: true }
  }
  return ROOT_PLACE
}

/** Whether an `if` branch renders an element at its root, under any providers and conditions. */
function isElementRooted(node: IRNode): boolean {
  if (node.type === 'element') return true
  if (node.type === 'provider') return node.children.length > 0 && node.children.every(isElementRooted)
  if (node.type === 'conditional') return isElementRooted(node.whenTrue) && isElementRooted(node.whenFalse)
  return false
}

function diagnostic({ loc }: TemplatePosition, read: UnboundRead, writable: boolean): CompilerError {
  return {
    code: 'BF101',
    severity: 'error',
    message: `${read.subject}, which no template evaluates. The server render would show this read empty, or fail.`,
    loc,
    suggestion: {
      message: (writable ? 'Write the expression in the JSX in place of the const. Otherwise: ' : '') +
        'Compute the value in the backend and pass it as a prop, or defer the read to the client with /* @client */ at the start of the enclosing `{…}`.',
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
  const found = new Map<string, FoundElement>()
  for (const constant of metadata.localConstants ?? []) {
    const { name } = constant
    if (constant.isModule || bound.has(name) || !hasStableRenderValue(constant)) continue
    if (constant.objectAccessors) {
      objects.set(name, new Map(constant.objectAccessors.map(member => [member.name, {
        name,
        kind: member.kind,
        subject: member.kind === 'getter'
          ? `'${name}.${member.name}' is a getter of an object literal const`
          : `'${name}.${member.name}()' calls a method of an object literal const`,
        visible: member.returns !== undefined && showsValue(member.returns),
      }])))
    } else if (isCallbackComputed(constant)) {
      const element = foundElement(constant.parsed!)
      if (element) found.set(name, element)
      callbacks.set(name, {
        name,
        subject: `'${name}' is computed by an array method with a callback`,
        visible: showsValue(constant.parsed!),
      })
    }
  }
  return { callbacks, found, objects }
}

/**
 * The one element `expr` (`xs.find(p)`, `xs.findLast(p)`), or any element of
 * what it keeps (`xs.filter(p)`), can be; undefined for another expression.
 */
function foundElement(expr: ParsedExpr): FoundElement | undefined {
  // `xs?.find(p)` parses as a nil test around the call.
  if (expr.kind === 'conditional') return foundElement(expr.alternate)
  const call = asCallbackMethodCall(expr)
  if (expr.kind !== 'call' || expr.callee.kind !== 'member' || !call) return undefined
  if (call.method === 'find' || call.method === 'findLast') return expr
  return call.method === 'filter' ? { ...expr, callee: { ...expr.callee, property: 'find' } } : undefined
}

/**
 * The expressions every server render of the component evaluates and prints:
 * those reached through elements, fragments and providers alone. Behind a
 * condition, a branch, a list or a component's children the read may never
 * happen, and the empty render is then the correct one.
 */
function alwaysPrinted(node: IRNode, found: Set<SourceLocation> = new Set()): ReadonlySet<SourceLocation> {
  if (node.type === 'expression') found.add(node.loc)
  if (node.type === 'element' || node.type === 'fragment' || node.type === 'provider') {
    for (const child of node.children) alwaysPrinted(child, found)
  }
  return found
}

/**
 * Whether the text `expr` prints a string or a number read off a found
 * element, going by the declarations: the element itself or a member of it,
 * read outside any condition in `expr` (a ternary arm, or the right side of
 * `&&`, `||` or `??`). One that may only be a boolean or nothing prints the
 * same as the unbound name, and an undeclared one is not known to differ.
 */
function printsFound(expr: ParsedExpr, consts: UnboundConsts, typing: ScopedOperandTyping): boolean {
  // The left side of `??` / `||` is always read, and printed when it has a value.
  if (expr.kind === 'logical') return expr.op !== '&&' && printsFound(expr.left, consts, typing)
  const value = substituteFound(expr, consts, typing)
  if (value === undefined) return false
  if (mayBeChildOf('string', value, typing) || mayBeChildOf('number', value, typing)) return true
  // A signal's element type comes from its seed, which the value walk reads no primitive off.
  const receiver = value.kind === 'call' && value.callee.kind === 'member' ? value.callee.object : undefined
  const element = receiver && operandFacts(receiver, typing).element?.types
  return !!element && (element.has('string') || element.has('number'))
}

/** `found` or `found.a.b` with the const's name replaced by the element it holds. */
function substituteFound(expr: ParsedExpr, consts: UnboundConsts, typing: ScopedOperandTyping): ParsedExpr | undefined {
  if (expr.kind === 'identifier') return typing.scope.isBound(expr.name) ? undefined : consts.found.get(expr.name)
  if (expr.kind !== 'member') return undefined
  const object = substituteFound(expr.object, consts, typing)
  return object && { ...expr, object }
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
function readsAt({ callbacks, objects }: Omit<UnboundConsts, 'found'>, scope: BindingScope | undefined): ReadOf {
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
