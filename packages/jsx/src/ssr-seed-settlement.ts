import { refuseInheritedConstServerReads } from './adapters/inherited-const-server-read.ts'
import { reachablePropDefaults, refuseUnappliedPropDefaults } from './adapters/unapplied-prop-default.ts'
import { refuseUninlinableSeedCalls } from './adapters/uninlinable-seed-call.ts'
import { refuseUnloweredArrayElements } from './adapters/unlowered-array-element.ts'
import { refuseUnloweredIifeConsts } from './adapters/unlowered-iife-const.ts'
import { refuseUnloweredOperators } from './adapters/unlowered-operator.ts'
import { walkServerReads, type ServerReadWalkOptions } from './server-read-walk.ts'
import { refusalOwner } from './server-value-settlements.ts'
import { appliedPropDefaults, finalizeSeedReads, type SsrSeedStep } from './ssr-seed-plan.ts'
import type { CompilerError, ComponentIR, SourceLocation } from './types.ts'

const refusalPasses = [
  ['operator', refuseUnloweredOperators],
  ['uninlinable-call', refuseUninlinableSeedCalls],
  ['array-element', refuseUnloweredArrayElements],
  ['iife', refuseUnloweredIifeConsts],
  ['inherited-const', refuseInheritedConstServerReads],
  ['prop-default', refuseUnappliedPropDefaults],
] as const

export type LegacySeedRefuseReason = typeof refusalPasses[number][0]
type RefusedStep = Extract<SsrSeedStep, { kind: 'refuse' }>

export function seedServerReads(
  ir: ComponentIR,
  startsAt?: ServerReadWalkOptions['startsAt'],
  readsChildInput?: ServerReadWalkOptions['readsChildInput'],
) {
  const locations = new Map<string, SourceLocation | undefined>()
  const props = new Set<string>()
  walkServerReads(ir, read => {
    if (read.scope !== 'component') return
    if (read.kind === 'const') locations.set(`memo:${read.name}`, read.loc)
    if (read.kind === 'signal' || read.kind === 'memo') locations.set(`${read.kind}:${read.name}`, read.loc)
  }, { visitProp: name => props.add(name), startsAt, readsChildInput })
  if (props.size) {
    const { defaults } = appliedPropDefaults(ir.metadata)
    for (const name of reachablePropDefaults(props, defaults)) locations.set(`prop:${name}`, undefined)
  }
  return locations
}

function collectReasons(ir: ComponentIR, readSteps: RefusedStep[], readsChildInput: ServerReadWalkOptions['readsChildInput']) {
  const reasons = new Map<RefusedStep, LegacySeedRefuseReason>()
  for (const [pass, run] of refusalPasses) {
    const errors: CompilerError[] = []
    run(ir, { errors, componentName: ir.metadata.componentName, readsChildInput })
    for (const error of errors) {
      const owner = refusalOwner(readSteps, error)
      if (owner && !reasons.has(owner)) reasons.set(owner, pass)
    }
  }
  return reasons
}

export function settleSsrSeedPlan(ir: ComponentIR, readsChildInput?: ServerReadWalkOptions['readsChildInput']): void {
  const steps = ir.metadata.ssrSeedPlan?.steps
  if (!steps?.length) return
  const reads = seedServerReads(ir, undefined, readsChildInput)
  finalizeSeedReads(ir.metadata, reads)

  const readSteps = new Map<RefusedStep, RefusedStep>()
  for (const [index, step] of steps.entries()) {
    if (step.kind !== 'refuse') continue
    const { name, origin, loc } = step
    const key = `${origin}:${name}`
    if (reads.has(key)) {
      // Attribute legacy diagnostics using the walk's location, as before.
      readSteps.set(step, { ...step, loc: reads.get(key) })
    } else {
      steps[index] = { kind: 'unread', name, origin, ...(loc && { loc }) }
    }
  }
  if (!readSteps.size) return
  const reasons = collectReasons(ir, [...readSteps.values()], readsChildInput)
  for (const [step, read] of readSteps) {
    step.reason = reasons.get(read) ?? step.reason
  }
}
