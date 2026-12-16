import type { SsrSeedPlan, SsrSeedStep } from './ssr-seed-plan.ts'
import type { CompilerError, IRMetadata, SourceLocation } from './types.ts'

type Step = Exclude<SsrSeedStep, { kind: 'env-reader' }>
/** Match a diagnostic to its declaration, with the legacy signal/memo owner fallback. */
export function refusalOwner<T extends Pick<Step, 'name' | 'origin' | 'loc'>>(steps: T[], error: CompilerError): T | undefined {
  const { file, start } = error.loc
  return steps.find(({ loc }) => loc?.file === file && loc.start.line === start.line && loc.start.column === start.column) ??
    steps.find(step => error.message.startsWith(`${step.origin === 'memo' ? 'Memo' : 'Signal'} '${step.name}' `))
}

type Outcome = 'seeded' | 'lowered' | 'unread' | 'dropped'
type ServerReadStep = Extract<Step, { kind: 'refuse' }>
  | (Extract<Step, { kind: 'static' | 'derived' }> & { serverRead: true })

/** Whether a settled plan requires the server to compute or refuse this step. */
export function isServerReadSeedStep(step: SsrSeedStep | undefined): step is ServerReadStep {
  switch (step?.kind) {
    case 'refuse': return true
    case 'static':
    case 'derived': return step.serverRead
    default: return false
  }
}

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
    return error
  }

  /** Capture reads eliminated by an adapter refining the shared plan with child shapes. */
  recordUnreadRefinements(component: string, original?: SsrSeedPlan, refined?: SsrSeedPlan) {
    if (!original || !refined || original === refined) return
    // Settlement updates steps in place without changing declaration order.
    for (const [index, step] of refined.steps.entries()) {
      if (step.kind !== 'env-reader' && isServerReadSeedStep(original.steps[index]) && !isServerReadSeedStep(step)) {
        this.record(component, step, 'unread')
      }
    }
  }

  recordDefault(component: string, step: Step) {
    const key = `${component}.${step.origin}:${step.name}`
    if (!this.has(key)) this.set(key, { outcome: 'seeded', loc: step.loc })
  }

  recordLowering(component: string, step: Extract<Step, { kind: 'derived' }>, text: string, errors: CompilerError[], from: number) {
    // Expression lowerers can report several failures, each at the template's
    // fallback location. The seed owns one diagnostic at its declaration.
    let failed = false
    const retained = errors.slice(from).flatMap(error => {
      if (error.code !== 'BF101' || error.severity !== 'error') return [error]
      const first = !failed
      failed = true
      return first && step.serverRead ? [{ ...error, loc: step.loc ?? error.loc }] : []
    })
    if (failed) errors.splice(from, errors.length - from, ...retained)
    const assignment = failed ? '' : text
    this.record(component, step, assignment ? 'lowered' : 'dropped', errors, from)
    return assignment
  }

  recordPassErrors(metadata: IRMetadata, errors: CompilerError[], from: number) {
    const steps = metadata.ssrSeedPlan?.steps.filter((s): s is Step => s.kind !== 'env-reader') ?? []
    for (const error of errors.slice(from)) {
      const step = refusalOwner(steps, error)
      if (step) this.record(metadata.componentName, step, 'dropped', [error], 0)
    }
  }
}
