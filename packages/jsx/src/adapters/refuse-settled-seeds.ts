import type { SeedRefusalSink } from './seed-refusal-check.ts'
import type { ServerValueSettlements } from '../server-value-settlements.ts'
import type { SsrSeedStep } from '../ssr-seed-plan.ts'
import { collectSeedRefusals, seedServerReads } from '../ssr-seed-settlement.ts'
import type { CompilerError, ComponentIR } from '../types.ts'

type BindingStep = Exclude<SsrSeedStep, { kind: 'env-reader' }>
type RefusedStep = Extract<BindingStep, { kind: 'refuse' }>

const checkedReasonDetails = {
  operator: 'an operator no template can lower',
  'uninlinable-call': 'a call no template can inline',
  'array-element': 'an array element no template can lower',
  iife: 'an immediately invoked function no template can evaluate',
  'inherited-const': 'an inherited member no template can read',
  'prop-default': 'a computed default no template can apply',
  'const-initializer': 'a const initializer with no provable static value',
  'unreadable-read': 'a value no template can compute',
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
      return `uses ${checkedReasonDetails[step.reason]}.`
  }
}

interface SettledSeedSink extends SeedRefusalSink {
  readonly settlements?: ServerValueSettlements
}

/** Report the plan's checked diagnostics and any remaining cause-based refusals. */
export function refuseSettledSeeds(ir: ComponentIR, sink: SettledSeedSink): void {
  const plan = ir.metadata.ssrSeedPlan
  const steps = plan?.steps ?? []
  const checked = plan?.refusals ?? collectSeedRefusals(ir, sink.readsChildInput).refusals
  const reported = new Set<number>()
  for (const { step: index, error } of checked) {
    const step = index === undefined ? undefined : steps[index]
    if (index !== undefined) reported.add(index)
    report(sink, error, step)
  }
  const pending = steps.filter((step, index): step is RefusedStep => step.kind === 'refuse' && !reported.has(index))
  if (!pending.length) return
  const childReads = seedServerReads(ir, position => position.childProp === true, sink.readsChildInput)
  for (const step of pending) {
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
    report(sink, error, step)
  }
}

function report(sink: SettledSeedSink, error: CompilerError, step?: SsrSeedStep): void {
  sink.errors.push(error)
  if (step && step.kind !== 'env-reader') {
    sink.settlements?.record(sink.componentName, step, 'dropped', [error], 0)
  }
}
