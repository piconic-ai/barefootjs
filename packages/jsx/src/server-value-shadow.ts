import { refuseInheritedConstServerReads } from './adapters/inherited-const-server-read.ts'
import { reachablePropDefaults, refuseUnappliedPropDefaults } from './adapters/unapplied-prop-default.ts'
import { refuseUninlinableSeedCalls } from './adapters/uninlinable-seed-call.ts'
import { refuseUnloweredArrayElements } from './adapters/unlowered-array-element.ts'
import { refuseUnloweredIifeConsts } from './adapters/unlowered-iife-const.ts'
import { refuseUnloweredOperators } from './adapters/unlowered-operator.ts'
import { walkServerReads } from './server-read-walk.ts'
import { appliedPropDefaults, finalizeSeedReads, type JsonValue, type SsrSeedStep } from './ssr-seed-plan.ts'
import type { CompilerError, ComponentIR, SourceLocation } from './types.ts'

const refusalPasses = [
  ['operator', refuseUnloweredOperators],
  ['uninlinable-call', refuseUninlinableSeedCalls],
  ['array-element', refuseUnloweredArrayElements],
  ['iife', refuseUnloweredIifeConsts],
  ['inherited-const', refuseInheritedConstServerReads],
  ['prop-default', refuseUnappliedPropDefaults],
] as const

export type ShadowRefuseReason = typeof refusalPasses[number][0] | 'unresolved'
type Binding = Omit<Extract<SsrSeedStep, { kind: 'opaque' }>, 'kind'>
export type ShadowStep = Binding & (
  | { kind: 'unread' }
  | { kind: 'static'; value: JsonValue }
  | { kind: 'refuse'; reason: ShadowRefuseReason; loc?: SourceLocation }
)

type Refusal = { pass: ShadowRefuseReason; loc: SourceLocation }

function serverReads(ir: ComponentIR) {
  const locations = new Map<string, SourceLocation | undefined>()
  const props = new Set<string>()
  walkServerReads(ir, read => {
    if (read.scope !== 'component') return
    if (read.kind === 'const') locations.set(`memo:${read.name}`, read.loc)
    if (read.kind === 'signal' || read.kind === 'memo') locations.set(`${read.kind}:${read.name}`, read.loc)
  }, { visitProp: name => props.add(name) })
  if (props.size) {
    const { defaults } = appliedPropDefaults(ir.metadata)
    for (const name of reachablePropDefaults(props, defaults)) locations.set(`prop:${name}`, undefined)
  }
  return locations
}

type ReadStep = Binding & { loc?: SourceLocation }

export function refusalOwner<T extends Pick<ReadStep, 'name' | 'origin' | 'loc'>>(steps: T[], error: CompilerError): T | undefined {
  const { file, start } = error.loc
  return steps.find(({ loc }) => loc?.file === file && loc.start.line === start.line && loc.start.column === start.column) ??
    steps.find(step => error.message.startsWith(`${step.origin === 'memo' ? 'Memo' : 'Signal'} '${step.name}' `))
}

function collectRefusals(ir: ComponentIR, readSteps: ReadStep[]) {
  const reasons = new Map<ReadStep, ShadowRefuseReason>()
  const unmatchedRefusals: Refusal[] = []
  for (const [pass, run] of refusalPasses) {
    const errors: CompilerError[] = []
    run(ir, { errors, componentName: ir.metadata.componentName })
    for (const error of errors) {
      const owner = refusalOwner(readSteps, error)
      if (!owner) unmatchedRefusals.push({ pass, loc: error.loc })
      else if (!reasons.has(owner)) reasons.set(owner, pass)
    }
  }
  return { reasons, unmatchedRefusals }
}

export function computeServerValueShadow(ir: ComponentIR, reads = serverReads(ir)): { steps: ShadowStep[]; unmatchedRefusals: Refusal[] } {
  const opaque = ir.metadata.ssrSeedPlan?.steps.filter(step => step.kind === 'opaque') ?? []
  const readSteps = new Map<Binding, ReadStep>()
  for (const step of opaque) {
    const key = `${step.origin}:${step.name}`
    if (reads.has(key)) readSteps.set(step, { name: step.name, origin: step.origin, cause: step.cause, loc: reads.get(key) })
  }
  const { reasons, unmatchedRefusals } = collectRefusals(ir, [...readSteps.values()])
  const steps = opaque.map((step): ShadowStep => {
    const { name, origin, cause } = step
    const read = readSteps.get(step)
    if (!read) return { name, origin, cause, kind: 'unread' }
    return { ...read, kind: 'refuse', reason: reasons.get(read) ?? 'unresolved' }
  })
  return { steps, unmatchedRefusals }
}

export function attachServerValueShadow(ir: ComponentIR): void {
  const steps = ir.metadata.ssrSeedPlan?.steps
  if (!steps?.length) return
  const reads = serverReads(ir)
  finalizeSeedReads(ir.metadata, reads)
  if (steps.some(step => step.kind === 'opaque')) ir.metadata.serverValueShadow = computeServerValueShadow(ir, reads).steps
}
