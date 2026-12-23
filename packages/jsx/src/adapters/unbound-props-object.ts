/**
 * The props object of a `(props: P)` component has no variable in a stash
 * template: each `props.x` is lowered to the variable `x`, and nothing binds
 * `props` itself. A seed whose value IS that object (`createMemo(() => props)`,
 * `({ ...props })`) is therefore empty on the server, although the seed plan
 * calls it `derived`.
 *
 * Only that exact value is judged here. A literal that also holds other
 * entries (`{ ...props, n: 1 }`) is left alone: a read of `n` matches the
 * reference on Blade, MiniJinja, Pebble and Twig, and refusing it would take
 * that away. It does not match everywhere (ERB, Jinja and Mojolicious fail at
 * render time; go-template and Xslate render it empty).
 *
 * The Go adapter does not use this: its constructor builds the props object as
 * a map for the reads it can compute.
 */

import type { ParsedExpr } from '../expression-parser.ts'
import type { ServerValueSettlements } from '../server-value-settlements.ts'
import { walkServerReads } from '../server-read-walk.ts'
import type { SsrSeedStep } from '../ssr-seed-plan.ts'
import type { TemplatePosition } from '../template-position-walk.ts'
import type { CompilerError, ComponentIR, IRNode, SourceLocation } from '../types.ts'

type DerivedStep = Extract<SsrSeedStep, { kind: 'derived' }>

function isPropsObject(expr: ParsedExpr, propsObjectName: string, copies: ReadonlySet<string>): boolean {
  switch (expr.kind) {
    case 'identifier':
      return expr.name === propsObjectName
    case 'call':
      return expr.args.length === 0 && expr.callee.kind === 'identifier' && copies.has(expr.callee.name)
    case 'object-literal':
      return expr.properties.length > 0 &&
        expr.properties.every(p => p.kind === 'spread' && isPropsObject(p.expr, propsObjectName, copies))
    default:
      return false
  }
}

/**
 * The derived signal and memo steps that hold the props object (`copies`), and
 * those whose lowering reads one of them (`dependents`, the copies included).
 */
export function propsObjectSeeds(propsObjectName: string | null, steps: readonly SsrSeedStep[]) {
  const copies = new Map<string, DerivedStep>()
  const copyNames = new Set<string>()
  const dependents = new Set<string>()
  if (!propsObjectName) return { copies, dependents }
  for (const step of steps) {
    if (step.kind !== 'derived' || step.origin === 'prop') continue
    if (isPropsObject(step.parsed, propsObjectName, copyNames)) {
      copies.set(step.name, step)
      copyNames.add(step.name)
      dependents.add(step.name)
    } else if (step.frees.some(free => dependents.has(free))) {
      dependents.add(step.name)
    }
  }
  return { copies, dependents }
}

/**
 * The conditions that choose between the component's `return`s (`return a ? x
 * : y`, an early `if (a) return`), which have no place for a marker. Where the
 * component is reactive they become a chain of conditionals under a synthetic
 * wrapper, which shares its only child's location.
 */
function returnConditionals(root: IRNode): ReadonlySet<IRNode> {
  const found = new Set<IRNode>()
  const follow = (node: IRNode): void => {
    if (node.type !== 'conditional') return
    found.add(node)
    follow(node.whenTrue)
    follow(node.whenFalse)
  }
  const wrapped = root.type === 'element' && root.children.length === 1 &&
    sameStart(root.loc, root.children[0]!.loc)
  follow(wrapped ? root.children[0]! : root)
  return found
}

function sameStart(a: SourceLocation, b: SourceLocation): boolean {
  return a.file === b.file && a.start.line === b.start.line && a.start.column === b.start.column
}

/**
 * Whether `/* @client *\/` can defer the read at `position`. A spread bag, a
 * condition between `return`s and a component or provider input have no
 * client-only form (the reference renderer still passes an input on), so a
 * read there is left as it was.
 */
function canDefer(position: TemplatePosition, returns: ReadonlySet<IRNode>): boolean {
  if (position.role === 'spread' || position.childProp) return false
  if (position.host?.kind !== 'condition') return true
  return position.host.node.type !== 'if-statement' && !returns.has(position.host.node)
}

interface PropsObjectSink {
  readonly componentName: string
  readonly errors: CompilerError[]
  readonly settlements?: ServerValueSettlements
}

/** BF101 for each props-object seed the server render reads a member of. */
export function refuseUnboundPropsObjectReads(ir: ComponentIR, sink: PropsObjectSink): void {
  const propsObjectName = ir.metadata.propsObjectName
  const { copies } = propsObjectSeeds(propsObjectName, ir.metadata.ssrSeedPlan?.steps ?? [])
  if (!copies.size) return

  const memberRead = new Set<string>()
  const returns = returnConditionals(ir.root)
  walkServerReads(ir, () => {}, {
    visitGetterMember: getter => memberRead.add(getter),
    startsAt: position => canDefer(position, returns),
  })

  for (const [name, step] of copies) {
    if (!memberRead.has(name)) continue
    const owner = step.origin === 'memo' ? 'Memo' : 'Signal'
    const advice = `Read the prop from '${propsObjectName}' where it is used instead of through '${name}'.`
    const error: CompilerError = {
      code: 'BF101',
      severity: 'error',
      message:
        `${owner} '${name}' holds the props object '${propsObjectName}', which no template binds. ` +
        `The server render would show a member read of '${name}' empty where JS shows the prop.`,
      loc: step.loc ?? ir.root.loc,
      suggestion: {
        message: `${advice} For client-only rendering, defer the reads with /* @client */.`,
        escape: [{ kind: 'client-directive' }],
      },
    }
    sink.errors.push(error)
    sink.settlements?.record(sink.componentName, step, 'dropped', [error], 0)
  }
}
