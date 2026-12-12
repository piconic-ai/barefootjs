import { refusalOwner } from './server-value-shadow.ts'
import type { SsrSeedStep } from './ssr-seed-plan.ts'
import type { CompilerError, IRMetadata, SourceLocation } from './types.ts'

type Step = Exclude<SsrSeedStep, { kind: 'env-reader' }>
type Outcome = 'seeded' | 'lowered' | 'dropped'
export type Settlement = { loc?: SourceLocation } & (
  | { outcome: Outcome }
  | { outcome: 'refused'; error: CompilerError }
)

// A retained refusal takes precedence over an attempted write for the same
// declaration. The ledger checks its object identity in the final diagnostics.
export class ServerValueSettlements extends Map<string, Settlement> {
  record(component: string, step: Step, outcome: Outcome, errors: readonly CompilerError[] = [], from = errors.length) {
    const key = `${component}.${step.origin}:${step.name}`
    const error = from === errors.length ? undefined : errors.slice(from).find(e => e.code === 'BF101' && e.severity === 'error')
    if (error) this.set(key, { outcome: 'refused', error, loc: step.loc })
    else if (this.get(key)?.outcome !== 'refused') this.set(key, { outcome, loc: step.loc })
  }

  recordDefault(component: string, step: Step) {
    const key = `${component}.${step.origin}:${step.name}`
    if (!this.has(key)) this.set(key, { outcome: 'seeded', loc: step.loc })
  }

  recordLowering(component: string, step: Extract<Step, { kind: 'derived' }>, text: string, errors: CompilerError[], from: number) {
    if (step.constant && errors.length === from) return
    this.record(component, step, text && !step.constant ? 'lowered' : 'dropped', errors, from)
  }

  recordPassErrors(metadata: IRMetadata, errors: CompilerError[], from: number) {
    const steps = metadata.ssrSeedPlan?.steps.filter((s): s is Step => s.kind !== 'env-reader') ?? []
    for (const error of errors.slice(from)) {
      const step = refusalOwner(steps, error)
      if (step) this.record(metadata.componentName, step, 'dropped', [error], 0)
    }
  }
}
