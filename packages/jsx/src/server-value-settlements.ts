import type { SsrSeedStep } from './ssr-seed-plan.ts'
import type { CompilerError, IRMetadata, SourceLocation } from './types.ts'

type Step = Exclude<SsrSeedStep, { kind: 'env-reader' }>
/** Match a diagnostic to its declaration, with the legacy signal/memo owner fallback. */
export function refusalOwner<T extends Pick<Step, 'name' | 'origin' | 'loc'>>(steps: T[], error: CompilerError): T | undefined {
  const { file, start } = error.loc
  return steps.find(({ loc }) => loc?.file === file && loc.start.line === start.line && loc.start.column === start.column) ??
    steps.find(step => error.message.startsWith(`${step.origin === 'memo' ? 'Memo' : 'Signal'} '${step.name}' `))
}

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
    // A new plan candidate may exceed this emitter's vocabulary. Retain its
    // previous stash seed and hole, including when the emitter returned a
    // partial expression alongside BF101. Existing derived steps keep BF101.
    if (step.widened && errors.length > from && errors.slice(from).every(e => e.code === 'BF101')) {
      errors.length = from
      text = ''
    }
    this.record(component, step, text ? 'lowered' : 'dropped', errors, from)
    return text
  }

  recordPassErrors(metadata: IRMetadata, errors: CompilerError[], from: number) {
    const steps = metadata.ssrSeedPlan?.steps.filter((s): s is Step => s.kind !== 'env-reader') ?? []
    for (const error of errors.slice(from)) {
      const step = refusalOwner(steps, error)
      if (step) this.record(metadata.componentName, step, 'dropped', [error], 0)
    }
  }
}
