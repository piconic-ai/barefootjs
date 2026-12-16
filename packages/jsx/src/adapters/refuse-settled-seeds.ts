import { refusalOwner } from '../server-value-settlements.ts'
import type { SsrSeedStep } from '../ssr-seed-plan.ts'
import { seedServerReads } from '../ssr-seed-settlement.ts'
import type { CompilerError, ComponentIR } from '../types.ts'
import type { UnappliedPropDefaultSink } from './unapplied-prop-default.ts'

type BindingStep = Exclude<SsrSeedStep, { kind: 'env-reader' }>
type RefusedStep = Extract<BindingStep, { kind: 'refuse' }>

const legacyReasons = {
  operator: 'an operator no template can lower',
  'uninlinable-call': 'a call no template can inline',
  'array-element': 'an array element no template can lower',
  iife: 'an immediately invoked function no template can evaluate',
  'inherited-const': 'an inherited member no template can read',
  'prop-default': 'a computed default no template can apply',
}

function refusalDetail(step: RefusedStep): string {
  switch (step.reason) {
    case 'statement-body':
      return 'requires statements at render time, which no template adapter lowers.'
    case 'unbound-name': {
      const names = step.frees?.map(name => `'${name}'`).join(', ')
      return names
        ? `reads ${names}, which no template binds.`
        : 'reads names for which no template binding can be determined.'
    }
    case 'unsupported-shape':
      return 'uses an expression shape no template can compute' + (step.shape ? ` (${step.shape}).` : '.')
    default:
      return `uses ${legacyReasons[step.reason]}.`
  }
}

/** Keep the first legacy BF101 when several passes report one refused step. */
function retainLegacyRefusals(steps: BindingStep[], errors: CompilerError[]): Set<RefusedStep> {
  const reported = new Set<RefusedStep>()
  const retained = errors.filter(error => {
    if (error.code !== 'BF101' || error.severity !== 'error') return true
    const owner = refusalOwner(steps, error)
    if (owner?.kind !== 'refuse') return true
    if (reported.has(owner)) return false
    reported.add(owner)
    return true
  })
  if (retained.length !== errors.length) errors.splice(0, errors.length, ...retained)
  return reported
}

/** Report each settled refusal whose declaration has no retained BF101. */
export function refuseSettledSeeds(ir: ComponentIR, sink: UnappliedPropDefaultSink): void {
  const steps = ir.metadata.ssrSeedPlan?.steps.filter(step => step.kind !== 'env-reader') ?? []
  const refused = steps.filter(step => step.kind === 'refuse')
  if (!refused.length) return

  const reported = retainLegacyRefusals(steps, sink.errors)
  const childReads = seedServerReads(ir, position => position.childProp === true, sink.readsChildInput)
  for (const step of refused) {
    if (reported.has(step)) continue
    const owner = step.origin === 'memo' ? 'Memo' : 'Signal'
    const backend = 'To render this value on the server, compute the value in the backend and pass it as a prop.'
    const error: CompilerError = {
      code: 'BF101',
      severity: 'error',
      message: `${owner} '${step.name}' ${refusalDetail(step)} ` +
        `The server render would show '${step.name}' empty where JS shows its computed value.`,
      loc: step.loc ?? ir.root.loc,
      suggestion: childReads.has(`${step.origin}:${step.name}`)
        ? { message: backend }
        : {
            message: `${backend} For client-only rendering, defer the reads with /* @client */.`,
            escape: [{ kind: 'client-directive' }],
          },
    }
    sink.errors.push(error)
  }
}
