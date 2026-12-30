/**
 * Which JSX children of a component are only static text and plain text: each
 * expression a read whose declared type is `string` or `number`, never
 * nullish. A client-created component inserts such children between their
 * slot marks (`insertedChildrenExpr`, `html-template.ts`); any other children
 * have no such mount form.
 *
 * The type is the declaration's (`declaredValueType`, read at each
 * expression's own position through `BindingScope`), never a seed narrower
 * than what the component declares.
 */

import type { ComponentIR, IRExpression, IRNode, IRText, TypeInfo } from '../types.ts'
import type { ParsedExpr } from '../expression-parser.ts'
import { declaredValueType, declaredValueTypes, loopRowType, type DeclaredValueTypes } from '../adapters/loop-row-type.ts'
import { BindingScope, type LoopValueType } from '../scope/binding-scope.ts'
import { walkIR } from './walker.ts'

const proven = new WeakSet<IRExpression>()

/** Record the plain-text expressions of `ir`, for {@link plainTextLeaves}. */
export function collectPlainTextSlots(ir: ComponentIR): void {
  const types = trustedValueTypes(ir)
  const root: Position = { bindings: BindingScope.forComponent(ir.metadata.propsObjectName), componentChild: false }
  walkIR(ir.root, root, {
    expression: ({ node, scope }) => {
      if (node.clientOnly || node.joinArrayChild || node.preambleRegion || !node.parsed) return
      if (isPlainTextRead(node.parsed, types, scope.bindings)) proven.add(node)
    },
    component: ({ scope, descend }) => descend({ ...scope, componentChild: true }),
    element: ({ scope, descend }) => descend({ ...scope, componentChild: false }),
    // Nothing under a conditional child is proven, a nested component's own
    // children included: the conditional as a whole is inserted unmarked.
    conditional: ({ scope, descend }) => {
      if (!scope.componentChild) descend()
    },
    loop: ({ node, scope, descend }) => {
      const rowType = loopRowType(types, node, scope.bindings)
      descend({ bindings: scope.bindings.enterLoopRow(rowType ? { ...node, rowType } : node), componentChild: false })
    },
  })
}

/** Where a node sits: its bindings, and whether it is a component's child. */
interface Position {
  readonly bindings: BindingScope
  readonly componentChild: boolean
}

/**
 * The component's declared types, without the primitive types the analyzer
 * reads off an initializer's text: `createSignal(a ?? 'x')` reads as `string`
 * whatever `a` is. A literal initializer of that type is its own proof. An
 * optional prop may be omitted, so it declares no type here.
 */
function trustedValueTypes(ir: ComponentIR): DeclaredValueTypes {
  const types = declaredValueTypes(ir)
  const trusted = (type: TypeInfo | null, seed: ParsedExpr | undefined): boolean =>
    type?.kind !== 'primitive' || (seed?.kind === 'literal' && seed.literalType === type.primitive)
  return {
    ...types,
    propsParams: types.propsParams.filter((_, i) => !ir.metadata.propsParams[i].optional),
    signals: ir.metadata.signals.filter(s => trusted(s.type, s.parsed)),
    memos: ir.metadata.memos.filter(m => m.type.kind !== 'primitive'),
    constants: ir.metadata.localConstants.filter(c => trusted(c.type, c.parsed)),
  }
}

/** A variable, a plain member path or a getter call, declared a non-nullish string or number. */
function isPlainTextRead(expr: ParsedExpr, types: DeclaredValueTypes, scope: BindingScope): boolean {
  return isRead(expr) && isStringOrNumber(declaredValueType(types, expr, scope))
}

function isRead(expr: ParsedExpr): boolean {
  if (expr.kind === 'identifier') return true
  if (expr.kind === 'member') return !expr.computed && !expr.optional && isRead(expr.object)
  return expr.kind === 'call' && expr.callee.kind === 'identifier' && expr.args.length === 0
}

function isStringOrNumber(type: LoopValueType | null): boolean {
  if (!type) return false
  if (type.unionTypes && type.unionTypes.length > 0) return type.unionTypes.every(isStringOrNumber)
  return type.kind === 'primitive' && (type.primitive === 'string' || type.primitive === 'number')
}

/**
 * The text and expression leaves of a component's JSX `children`, fragments
 * flattened, or null when they hold anything else or an unproven expression.
 */
export function plainTextLeaves(children: readonly IRNode[]): (IRText | IRExpression)[] | null {
  const leaves: (IRText | IRExpression)[] = []
  for (const child of children) {
    if (child.type === 'fragment') {
      const nested = plainTextLeaves(child.children)
      if (!nested) return null
      leaves.push(...nested)
    } else if (child.type === 'text' || (child.type === 'expression' && proven.has(child))) {
      leaves.push(child)
    } else {
      return null
    }
  }
  return leaves
}
