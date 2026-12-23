/**
 * The declarations a component's server render reads (#3721).
 *
 * A template renders a position from the values it reads there, and each of
 * those from the values its own expression reads: a signal's seed, a memo's
 * body, a const's initializer, the expression a called function returns.
 * This is the one walk of that relation. It starts at every template
 * position (`walkTemplatePositions`, which skips `/* @client *\/` reads) and
 * follows the names each expression reads free, each resolved lexically
 * (`localBindings`): a position's names in the scope it is read in, so a
 * loop row, a callback param or a preamble local of a name is not the
 * component's declaration of it (`BindingScope`); a declaration's names in
 * the scope it is declared in, so a module function's body never reads a
 * component binding.
 *
 * A function is read only where it is called with no arguments and a
 * template inlines the call (`localCall`): its returned expression is then
 * followed like any other. A call a template cannot inline ends the walk
 * there and is reported on the declaration that makes it
 * (`ServerRead.refusedCalls`). A function-valued child input, a DOM event
 * handler and a module-scope signal or memo read nothing here.
 */

import { evaluatedWalkContext, walkEvaluated, type EvaluatedAt, type EvaluatedWalkContext } from './evaluated-expr-walk.ts'
import { freeIdentifiers, type ParsedExpr, type ParsedStatement } from './expression-parser.ts'
import { isEventHandlerName } from './event-handler-name.ts'
import { localCall, type LocalBinding, type LocalScope } from './local-call-body.ts'
import { BindingScope, type ScopeBinding } from './scope/binding-scope.ts'
import { staticIndexKey } from './static-const-member.ts'
import { childInputIsFunction, classifyEventNamedChildInput } from './child-input-value.ts'
import { walkTemplatePositions, type TemplatePosition } from './template-position-walk.ts'
import type { ComponentIR, SourceLocation } from './types.ts'

/** A declaration the server render reads. */
export interface ServerRead {
  name: string
  kind: 'signal' | 'memo' | 'const' | 'function'
  /** The scope the declaration sits in. */
  scope: LocalScope
  loc: SourceLocation
  /**
   * The expression its value comes from (a called function's returned
   * expression), read in `scope`. Unset for a declaration with no
   * expression tree (a block-bodied memo no single expression stands for).
   */
  expr: ParsedExpr | undefined
  /**
   * The statements of a block-bodied memo with no `expr`, as far as its
   * parse represents them. No server value is computed from them, but they
   * are what the browser evaluates for the same slot.
   */
  block: readonly ParsedStatement[] | undefined
  /**
   * The functions its expression calls with no arguments that a template
   * cannot inline, by the name they are called under. Empty for a
   * declaration with no expression tree (a block-bodied memo).
   */
  refusedCalls: readonly string[]
  /**
   * The names its evaluation reads when its expression has no analyzable
   * tree (a block-bodied memo, an object-literal memo body): for a memo, its
   * free names less those read only in a nested function it never calls
   * (`MemoInfo.evaluatedFreeIdentifiers`); else the analyzer's free set the
   * walk follows. Unset when the tree says what it reads.
   */
  untreedNames: ReadonlySet<string> | undefined
}

/** What one expression reads: its free names, and those it calls with no arguments. */
interface Reads {
  names: Iterable<string>
  called: ReadonlySet<string>
  /** The expression read, when it has an analyzable tree. */
  expr: ParsedExpr | undefined
  accesses?: ReadonlyMap<string, ReadonlySet<string | undefined>>
  /** The getters the expression calls and takes a member of (`m().a`). */
  memberGetters?: ReadonlySet<string>
}

/** A declaration the walk follows, with the expression its value comes from. */
interface Followed {
  kind: ServerRead['kind']
  loc: SourceLocation
  expr: ParsedExpr | undefined
  block?: readonly ParsedStatement[]
  /** The names the declaration reads when its expression has no tree. */
  fallback: ReadonlySet<string> | undefined
  /** Of `fallback`, those its evaluation reads (a memo's `evaluatedFreeIdentifiers`). */
  evaluated?: ReadonlySet<string>
}

/** What {@link walkServerReads} reports besides the declarations, and where it starts. */
export interface ServerReadWalkOptions {
  /**
   * Sees each name read that has no declaration to follow: a prop in scope
   * by its bare name, the props object, the rest props. `expr` is the
   * expression that reads it, when it has an analyzable tree.
   */
  visitProp?: (name: string, expr: ParsedExpr | undefined) => void
  /**
   * Sees each prop binding and its directly accessed member, or undefined for
   * a whole binding or dynamic access.
   */
  visitPropAccess?: (name: string, key: string | undefined) => void
  /** Sees each getter whose value a read takes a member of (`m().a`, `m()[k]`). */
  visitGetterMember?: (getter: string) => void
  /**
   * Whether the walk goes on into the names `read` reads; every declaration
   * when unset. A walk that stops at some declarations still visits them.
   */
  followsThrough?: (read: ServerRead) => boolean
  /** The positions the walk starts from; row-local initializers can also be reached through their bindings. */
  startsAt?: (position: TemplatePosition) => boolean
  /** Whether a specific JSX call may read the input during SSR. */
  readsChildInput?: (position: TemplatePosition, propsObjectName?: ComponentIR['metadata']['propsObjectName']) => boolean
  /** Start from a parameter default in place of the component's template. */
  propDefault?: { expr?: ParsedExpr; names?: ReadonlySet<string> }
}

/** Visit each declaration the server render of `ir` reads, once. */
export function walkServerReads(ir: Pick<ComponentIR, 'metadata' | 'root'>, visit: (read: ServerRead, readLoc?: SourceLocation) => void, options: ServerReadWalkOptions = {}): void {
  const { visitProp, visitPropAccess, visitGetterMember, followsThrough } = options
  const ctx = evaluatedWalkContext(ir.metadata, { component: BindingScope.EMPTY, module: BindingScope.EMPTY }, false)
  const { resolve } = ctx
  const seen = new Set<LocalBinding>()
  const pending: Array<{ reads: Reads; from: LocalScope; readLoc?: SourceLocation }> = []

  const readExpression = (expr: ParsedExpr | undefined, fallback: ReadonlySet<string> | undefined, at: EvaluatedAt) =>
    readsOf(expr, fallback, at, ctx, undefined, !!visitPropAccess)

  const follow = (name: string, binding: LocalBinding, readLoc?: SourceLocation): void => {
    const followed = followedDeclaration(binding)
    if (!followed || seen.has(binding)) return
    seen.add(binding)
    const reads = readExpression(followed.expr, followed.fallback, { scope: BindingScope.EMPTY, from: binding.scope })
    const refusedCalls = [...reads.called].filter(fn => localCall(resolve(fn, binding.scope))?.kind === 'refuse')
    // An IR that went through JSON holds no `Set`: the free names stand in.
    const untreedNames = reads.expr ? undefined : new Set(followed.evaluated instanceof Set ? followed.evaluated : reads.names)
    const read: ServerRead = { name, kind: followed.kind, scope: binding.scope, loc: followed.loc, expr: followed.expr, block: followed.block, refusedCalls, untreedNames }
    visit(read, readLoc)
    if (!followsThrough || followsThrough(read)) pending.push({ reads, from: binding.scope, readLoc })
  }
  const reportProp = (name: string, reads: Reads) => {
    visitProp?.(name, reads.expr)
    if (!visitPropAccess) return
    for (const key of reads.accesses?.get(name) ?? [undefined]) visitPropAccess(name, key)
  }
  const followReads = (reads: Reads, from: LocalScope, readLoc?: SourceLocation): void => {
    if (visitGetterMember) for (const getter of reads.memberGetters ?? []) visitGetterMember(getter)
    for (const name of reads.names) {
      const binding = resolve(name, from)
      if (binding?.kind === 'opaque') reportProp(name, reads)
      else if (binding && isRead(binding, reads.called.has(name))) follow(name, binding, readLoc)
    }
  }

  if (options.propDefault) {
    const { expr, names } = options.propDefault
    followReads(readExpression(expr, names, { scope: BindingScope.EMPTY, from: 'component' }), 'component')
  } else {
    walkPositionReads(ir, ctx, options, (reads, loc) => followReads(reads, 'component', loc))
  }
  for (let next = pending.pop(); next; next = pending.pop()) followReads(next.reads, next.from, next.readLoc)
}

function walkPositionReads(
  ir: Pick<ComponentIR, 'metadata' | 'root'>,
  ctx: EvaluatedWalkContext,
  { startsAt, visitPropAccess, readsChildInput }: ServerReadWalkOptions,
  visit: (reads: Reads, loc: SourceLocation) => void,
): void {
  const component = BindingScope.forComponent(ir.metadata.propsObjectName ?? null)
  const initializers = new Map<ScopeBinding, { expr: ParsedExpr; at: EvaluatedAt; loc: SourceLocation }>()
  const pending: Array<{ expr: ParsedExpr; at: EvaluatedAt; loc: SourceLocation }> = []
  const followLocal = (binding: ScopeBinding) => {
    const initializer = initializers.get(binding)
    if (!initializer) return
    initializers.delete(binding)
    pending.push(initializer)
  }

  walkTemplatePositions(ir.root, (position) => {
    const { expr, scope = component, preambleName, loc } = position
    const at = { scope, from: 'component' } as const
    if (!readsPosition(position, at, ctx, ir.metadata)) return
    if (position.childCall && readsChildInput && !readsChildInput(position, ir.metadata.propsObjectName)) return
    if (!startsAt) {
      visit(readsOf(expr, undefined, at, ctx, undefined, !!visitPropAccess), loc)
      return
    }
    // Initializers precede the row's children. Keep their lexical scope so a
    // child prop can follow a local even when the prop is in a nested row.
    const binding = preambleName !== undefined ? scope.lookup(preambleName)?.binding : undefined
    if (binding) initializers.set(binding, { expr, at, loc })
    if (startsAt(position)) visit(readsOf(expr, undefined, at, ctx, followLocal, !!visitPropAccess), loc)
  }, component)
  for (let next = pending.pop(); next; next = pending.pop()) {
    visit(readsOf(next.expr, undefined, next.at, ctx, followLocal, !!visitPropAccess), next.loc)
  }
}

function readsPosition(position: TemplatePosition, at: EvaluatedAt, ctx: EvaluatedWalkContext, metadata: ComponentIR['metadata']): boolean {
  if (!position.childProp) return position.attrName === undefined || !isEventHandlerName(position.attrName)
  // Handlers run on the client. A backend that refuses data under an event name
  // owns that diagnostic at the child input, so its seed is also outside this walk.
  if (classifyEventNamedChildInput(position.attrName, position.expr, metadata, at.scope) !== undefined) return false
  return !childInputIsFunction(position.expr, metadata, at.scope, ctx)
}

/** Whether reading `binding` reads its declaration: a function only where it is called. */
function isRead(binding: LocalBinding, called: boolean): boolean {
  if (binding.kind === 'function' || (binding.kind === 'const' && binding.info.parsed?.kind === 'arrow')) {
    return called && localCall(binding)?.kind === 'inline'
  }
  return true
}

/** {@link Followed} for `binding`, or `null` for one with nothing the server render computes. */
function followedDeclaration(binding: LocalBinding): Followed | null {
  switch (binding.kind) {
    case 'opaque':
      return null
    case 'signal': {
      const s = binding.info
      if (s.isModule || s.envReader) return null
      return { kind: 'signal', loc: s.loc, expr: s.parsed, fallback: s.initialFreeIdentifiers }
    }
    case 'memo': {
      const m = binding.info
      if (m.isModule) return null
      const block = m.parsed ? undefined : m.parsedBlock
      return { kind: 'memo', loc: m.loc, expr: m.parsed, block, fallback: m.computationFreeIdentifiers, evaluated: m.evaluatedFreeIdentifiers }
    }
    case 'const': {
      const c = binding.info
      // JSX is inlined into the markup, where the positions already read it.
      if (c.isJsx || c.isJsxFunction) return null
      const call = localCall(binding)
      const expr = call?.kind === 'inline' ? call.body : c.parsed
      return { kind: call ? 'function' : 'const', loc: c.loc, expr, fallback: c.freeIdentifiers }
    }
    case 'function': {
      const call = localCall(binding)
      if (call?.kind !== 'inline') return null
      return { kind: 'function', loc: binding.info.loc, expr: call.body, fallback: undefined }
    }
  }
}

/**
 * {@link Reads} of `expr` read at `at`, or of `fallback` (calling nothing)
 * when it has no analyzable tree. Only what its evaluation runs is read
 * (`walkEvaluated`): a function stored in the value reads nothing until it is
 * called, and a literal const's method called by name (`api.add()`) reads
 * what its body does. A function called by its own name is followed as its
 * declaration instead.
 */
function readsOf(
  expr: ParsedExpr | undefined,
  fallback: ReadonlySet<string> | undefined,
  at: EvaluatedAt,
  ctx: EvaluatedWalkContext,
  followLocal?: (binding: ScopeBinding) => void,
  trackAccesses?: boolean,
): Reads {
  // An IR that went through JSON holds no `Set`: such a declaration reads nothing here.
  if (!expr || (fallback && !freeIdentifiers(expr))) {
    return { names: fallback instanceof Set ? fallback : [], called: new Set(), expr: undefined }
  }
  // An opaque child has no walkable reads of its own. The surrounding
  // expression can still evaluate its other children.
  const names = new Set<string>()
  const called = new Set<string>()
  const memberGetters = new Set<string>()
  const accesses = trackAccesses ? new Map<string, Set<string | undefined>>() : undefined
  walkEvaluated(expr, at, { ...ctx, entered: new Set() }, (e, eAt, _use, parent) => {
    if (e.kind === 'identifier') {
      const local = eAt.scope.lookup(e.name)
      if (local) followLocal?.(local.binding)
      else {
        names.add(e.name)
        if (accesses && ctx.resolve(e.name, eAt.from)?.kind === 'opaque') addAccess(accesses, e.name, e, parent)
      }
    }
    if (e.kind === 'call' && e.args.length === 0 && e.callee.kind === 'identifier' && !eAt.scope.isBound(e.callee.name)) {
      called.add(e.callee.name)
      if ((parent?.kind === 'member' || parent?.kind === 'index-access') && parent.object === e) {
        memberGetters.add(e.callee.name)
      }
    }
  })
  return { names, called, expr, accesses, memberGetters }
}

function addAccess(
  accesses: Map<string, Set<string | undefined>>,
  name: string,
  expr: ParsedExpr,
  parent: ParsedExpr | undefined,
): void {
  const key = accessedKey(expr, parent)
  const keys = accesses.get(name) ?? new Set<string | undefined>()
  keys.add(key)
  accesses.set(name, keys)
}

function accessedKey(expr: ParsedExpr, parent: ParsedExpr | undefined): string | undefined {
  if (parent?.kind === 'member' && parent.object === expr) return parent.property
  if (parent?.kind === 'index-access' && parent.object === expr) return staticIndexKey(parent.index) ?? undefined
  return undefined
}
