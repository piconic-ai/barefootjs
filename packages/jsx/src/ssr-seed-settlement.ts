import { recordSeedRefusal, seedReadKey, seedSubject, type SeedRefusalCheck } from './adapters/seed-refusal-check.ts'
import { checkLiteralConstReads } from './adapters/inherited-const-server-read.ts'
import { checkBlockedDefaults } from './adapters/unapplied-prop-default.ts'
import { checkArrayElements } from './adapters/unlowered-array-element.ts'
import { checkConstIifes } from './adapters/unlowered-iife-const.ts'
import { checkUnsupportedOperators } from './adapters/unlowered-operator.ts'
import { checkUnreadableReads } from './adapters/unreadable-read.ts'
import { freeIdentifiers, type ParsedExpr } from './expression-parser.ts'
import { isEventHandlerName } from './event-handler-name.ts'
import { BindingScope } from './scope/binding-scope.ts'
import { walkTemplatePositions, type TemplatePosition } from './template-position-walk.ts'
import { walkServerReads, type ServerRead, type ServerReadWalkOptions } from './server-read-walk.ts'
import { appliedPropDefaults, finalizeSeedReads, type CheckedSeedRefusal, type CheckedSeedRefuseReason, type PropDefaultApplication, type SsrSeedStep } from './ssr-seed-plan.ts'
import type { CompilerError, ComponentIR, SourceLocation } from './types.ts'

/** A const or called function can own this diagnostic without a seed step. */
function recordUninlinableCalls(read: ServerRead, sink: SeedRefusalCheck): void {
  const { name, kind } = read
  for (const fn of read.refusedCalls) {
    const message =
      `${seedSubject[kind](name)} '${fn}()', a call of a function a template cannot compute: only a function that takes no parameters and ` +
      `whose body is a single 'return <expr>' is read on the server, as the expression it returns. The server render ` +
      `would show '${name}' empty where JS shows the call's result.`
    const advice = `Make '${fn}' a single 'return <expr>' with no parameters`
    recordSeedRefusal(sink, read, message, advice,
      `${advice}, or defer the reads of '${name}' to the client with /* @client */.`, true)
  }
}

type RenderRefusals = 'all' | 'writes' | 'references'

function checkConstRenderValues(ir: ComponentIR, sink: SeedRefusalCheck, refusals: RenderRefusals = 'all'): void {
  const values = new Map(ir.metadata.localConstants.filter(c => !c.isModule && c.renderValue).map(c => [c.name, c.renderValue]))
  for (const read of sink.reads) {
    if (read.kind !== 'const' || read.scope !== 'component') continue
    const value = values.get(read.name)
    if (value?.kind !== 'unsupported' || !matchesRenderRefusal(value.unsafeRenderReference, refusals)) continue
    const advice = `Compute '${read.name}' on the server and pass it as a prop`
    recordSeedRefusal(sink, read, value.reason, advice + '.',
      sink.readByChild(read) ? undefined : `${advice}, or defer the read with /* @client */.`)
  }
}

function matchesRenderRefusal(
  unsafe: Extract<ParsedExpr, { kind: 'unsupported' }>['unsafeRenderReference'],
  refusals: RenderRefusals,
): boolean {
  if (refusals === 'all') return true
  if (refusals === 'writes') return unsafe === 'mutation'
  // Unavailable initializers are refused by the settled SSR template plan.
  return unsafe === 'reference' || unsafe === 'mutation'
}

/** Refuse unsafe substitutions, or unrepresented writes when SSR runs the original declarations. */
export function refuseUnsafeRenderReferences(
  ir: ComponentIR,
  errors: CompilerError[],
  refusals: Exclude<RenderRefusals, 'all'> = 'references',
  startsAt?: ServerReadWalkOptions['startsAt'],
): void {
  if (!ir.metadata.localConstants.some(c =>
    c.renderValue?.kind === 'unsupported' && matchesRenderRefusal(c.renderValue.unsafeRenderReference, refusals))) return
  const sink = refusalCheck(ir, undefined, collectReads(ir, startsAt), new Map())
  checkConstRenderValues(ir, { ...sink, errors }, refusals)
  if (startsAt && refusals === 'references') refuseUnsafeRenderReferences(ir, errors, 'writes')
}

const refusalChecks = [
  ['inherited-const', checkLiteralConstReads],
  ['operator', checkUnsupportedOperators],
  ['uninlinable-call', (_ir, sink) => {
    for (const read of sink.reads) recordUninlinableCalls(read, sink)
  }],
  ['array-element', checkArrayElements],
  ['iife', checkConstIifes],
  ['prop-default', checkBlockedDefaults],
  ['const-initializer', checkConstRenderValues],
  ['unreadable-read', checkUnreadableReads],
] satisfies [CheckedSeedRefuseReason, (ir: ComponentIR, sink: SeedRefusalCheck) => void][]

// This precedence is part of the plan's serialized output.
const refusalReasonPrecedence = [
  'operator',
  'uninlinable-call',
  'array-element',
  'iife',
  'inherited-const',
  'prop-default',
  'const-initializer',
  'unreadable-read',
] as const satisfies readonly CheckedSeedRefuseReason[]

function collectReads(
  ir: ComponentIR,
  startsAt?: ServerReadWalkOptions['startsAt'],
  readsChildInput?: ServerReadWalkOptions['readsChildInput'],
) {
  const declarations: ServerRead[] = []
  const props = new Set<string>()
  walkServerReads(ir, read => declarations.push(read), { visitProp: name => props.add(name), startsAt, readsChildInput })
  return { declarations, props }
}

/** Computed defaults reachable from the props read by the template. */
function reachablePropDefaults(
  roots: Iterable<string>,
  defaults: PropDefaultApplication['defaults'],
): ReadonlySet<string> {
  const read = new Set<string>()
  const pending: string[] = []
  const visitProp = (name: string): void => {
    if (read.has(name) || !defaults.has(name)) return
    read.add(name)
    pending.push(name)
  }
  for (const name of roots) visitProp(name)
  for (let name = pending.pop(); name !== undefined; name = pending.pop()) {
    for (const free of freeIdentifiers(defaults.get(name)!.expr) ?? []) visitProp(free)
  }
  return read
}

/** Computed prop defaults the server reads, including their dependencies. */
export function propsReadFrom(ir: ComponentIR, defaults: PropDefaultApplication['defaults']): ReadonlySet<string> {
  return reachablePropDefaults(collectReads(ir).props, defaults)
}

function readLocations(reads: ReturnType<typeof collectReads>, defaults: PropDefaultApplication['defaults']) {
  const locations = new Map<string, SourceLocation | undefined>()
  for (const read of reads.declarations) {
    if (read.scope !== 'component' || read.kind === 'function') continue
    const origin = read.kind === 'const' ? 'memo' : read.kind
    locations.set(`${origin}:${read.name}`, read.loc)
  }
  for (const name of reachablePropDefaults(reads.props, defaults)) locations.set(`prop:${name}`, undefined)
  return locations
}

export function seedServerReads(
  ir: ComponentIR,
  startsAt?: ServerReadWalkOptions['startsAt'],
  readsChildInput?: ServerReadWalkOptions['readsChildInput'],
) {
  const reads = collectReads(ir, startsAt, readsChildInput)
  return readLocations(reads, reads.props.size ? appliedPropDefaults(ir.metadata).defaults : new Map())
}

function refusalPositions(ir: ComponentIR, readsChildInput?: ServerReadWalkOptions['readsChildInput']) {
  const positions: Array<TemplatePosition & { scope: BindingScope }> = []
  const component = BindingScope.forComponent(ir.metadata.propsObjectName ?? null)
  walkTemplatePositions(ir.root, position => {
    if (position.childCall && readsChildInput && !readsChildInput(position, ir.metadata.propsObjectName)) return
    if (position.attrName !== undefined && isEventHandlerName(position.attrName)) return
    positions.push({ ...position, scope: position.scope ?? component })
  }, component)
  return positions
}

function refusalCheck(
  ir: ComponentIR,
  readsChildInput: ServerReadWalkOptions['readsChildInput'],
  reads: ReturnType<typeof collectReads>,
  defaults: PropDefaultApplication['defaults'],
  readsSiblingInput?: ServerReadWalkOptions['readsChildInput'],
): SeedRefusalCheck {
  const child = collectReads(ir, position => position.role === 'prop', readsChildInput)
  const declarationKeys = new Set(child.declarations.map(seedReadKey))
  return {
    componentName: ir.metadata.componentName, errors: [], owners: new Map(),
    reads: reads.declarations, defaults,
    positions: refusalPositions(ir, readsChildInput),
    readByChild: read => declarationKeys.has(seedReadKey(read)),
    readsSiblingInput,
    props: reachablePropDefaults(reads.props, defaults),
    childProps: reachablePropDefaults(child.props, defaults),
  }
}

export function collectSeedRefusals(
  ir: ComponentIR,
  readsChildInput?: ServerReadWalkOptions['readsChildInput'],
  reads = collectReads(ir, undefined, readsChildInput),
  defaults = appliedPropDefaults(ir.metadata).defaults,
  readsSiblingInput?: ServerReadWalkOptions['readsChildInput'],
) {
  const sink = refusalCheck(ir, readsChildInput, reads, defaults, readsSiblingInput)
  const { errors } = sink
  const steps = ir.metadata.ssrSeedPlan?.steps ?? []
  const refusals: CheckedSeedRefusal[] = []
  const reasons = new Map<number, Set<CheckedSeedRefuseReason>>()
  for (const [reason, check] of refusalChecks) {
    const from = errors.length
    check(ir, sink)
    for (const error of errors.slice(from)) {
      const step = owningSeed(steps, error, sink.owners.get(error))
      if (steps[step]?.kind === 'refuse') {
        const previous = reasons.get(step)
        if (previous) {
          previous.add(reason)
          continue
        }
        reasons.set(step, new Set([reason]))
      }
      refusals.push({ reason, error, ...(step >= 0 && { step }) })
    }
  }
  return { refusals, reasons }
}

function owningSeed(steps: readonly SsrSeedStep[], error: CompilerError, owner?: Pick<ServerRead, 'kind' | 'name'>): number {
  const atLocation = steps.findIndex(step => step.kind !== 'env-reader' && sameLocation(step.loc, error.loc))
  if (atLocation >= 0 || !owner) return atLocation
  return steps.findIndex(step => step.kind !== 'env-reader' && step.origin === owner.kind && step.name === owner.name)
}

function sameLocation(loc: SourceLocation | undefined, { file, start }: SourceLocation): boolean {
  return loc?.file === file && loc.start.line === start.line && loc.start.column === start.column
}

export function settleSsrSeedPlan(
  ir: ComponentIR,
  readsChildInput?: ServerReadWalkOptions['readsChildInput'],
  /** What same-file children read, for `checkUnreadableReads` alone; `readsChildInput` also narrows every other refusal. */
  readsSiblingInput?: ServerReadWalkOptions['readsChildInput'],
): void {
  const plan = ir.metadata.ssrSeedPlan
  if (!plan) return
  const reads = collectReads(ir, undefined, readsChildInput)
  const { defaults } = appliedPropDefaults(ir.metadata)
  const locations = readLocations(reads, defaults)
  finalizeSeedReads(ir.metadata, locations)

  for (const [index, step] of plan.steps.entries()) {
    if (step.kind !== 'refuse') continue
    const { name, origin, loc } = step
    if (!locations.has(`${origin}:${name}`)) {
      plan.steps[index] = { kind: 'unread', name, origin, ...(loc && { loc }) }
    }
  }
  const { refusals, reasons } = collectSeedRefusals(ir, readsChildInput, reads, defaults, readsSiblingInput)
  plan.refusals = refusals
  for (const [index, checked] of reasons) {
    const step = plan.steps[index]
    if (step?.kind === 'refuse') {
      step.reason = refusalReasonPrecedence.find(reason => checked.has(reason)) ?? step.reason
    }
  }
}
