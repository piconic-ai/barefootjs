import { refuseSettledSeeds } from '../adapters/refuse-settled-seeds'
import type { CheckedSeedRefuseReason } from '../ssr-seed-plan'
import { settleSsrSeedPlan } from '../ssr-seed-settlement'
import type { CompilerError, ComponentIR } from '../types'

/** Isolate the named rule while exercising settlement and the adapter's reporter. */
export function seedRefusalErrors(ir: ComponentIR, reason: CheckedSeedRefuseReason): CompilerError[] {
  settleSsrSeedPlan(ir)
  const matching = new Set(ir.metadata.ssrSeedPlan?.refusals?.filter(refusal => refusal.reason === reason).map(refusal => refusal.error))
  const errors: CompilerError[] = []
  refuseSettledSeeds(ir, { errors, componentName: ir.metadata.componentName })
  return errors.filter(error => matching.has(error))
}
