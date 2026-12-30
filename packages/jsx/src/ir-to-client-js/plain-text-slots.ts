/**
 * The reactive child slots whose value is proven to be plain text: a string or
 * a number, possibly nullish. A client-created component inserts such a value
 * between its slot's marks (`childrenGetterEntries`, `html-template.ts`). An
 * array, a node, a conditional or an unproven value has no such mount form.
 *
 * The proof is the shared operand typing (`operandFacts`), read at each
 * slot's own position through `BindingScope`.
 */

import type { ComponentIR, IRExpression, IRNode } from '../types.ts'
import { declaredValueTypes, loopRowType } from '../adapters/loop-row-type.ts'
import { collectOperandTyping, type OperandType } from '../adapters/operand-typing.ts'
import { operandFacts } from '../adapters/primitive-plan.ts'
import { BindingScope } from '../scope/binding-scope.ts'
import { walkIR } from './walker.ts'

const proven = new WeakSet<IRExpression>()

/** Record the plain-text slots of `ir`, for {@link childSlotsArePlainText}. */
export function collectPlainTextSlots(ir: ComponentIR): void {
  const typing = collectOperandTyping(ir.metadata)
  const declared = declaredValueTypes(ir)
  const root: Position = { bindings: BindingScope.forComponent(ir.metadata.propsObjectName), componentChild: false }
  walkIR(ir.root, root, {
    expression: ({ node, scope }) => {
      if (!node.slotId || !node.parsed || node.joinArrayChild || node.preambleRegion) return
      if (isPlainText(operandFacts(node.parsed, typing.at(scope.bindings)).types)) proven.add(node)
    },
    component: ({ scope, descend }) => descend({ ...scope, componentChild: true }),
    element: ({ scope, descend }) => descend({ ...scope, componentChild: false }),
    // Nothing under a conditional child is proven, a nested component's own
    // children included: the conditional as a whole is inserted unmarked.
    conditional: ({ scope, descend }) => {
      if (!scope.componentChild) descend()
    },
    loop: ({ node, scope, descend }) => {
      const rowType = loopRowType(declared, node, scope.bindings)
      descend({ bindings: scope.bindings.enterLoopRow(rowType ? { ...node, rowType } : node), componentChild: false })
    },
  })
}

/** Where a node sits: its bindings, and whether it is a component's child. */
interface Position {
  readonly bindings: BindingScope
  readonly componentChild: boolean
}

function isPlainText(types: ReadonlySet<OperandType>): boolean {
  return (types.has('string') || types.has('number')) &&
    [...types].every(type => type === 'string' || type === 'number' || type === 'nil')
}

/**
 * Whether every reactive slot among a component's JSX `children` is proven
 * plain text. A conditional is not. A nested component's children are its own.
 */
export function childSlotsArePlainText(children: readonly IRNode[]): boolean {
  return children.every(child => {
    if (child.type === 'conditional') return false
    if (child.type === 'fragment') return childSlotsArePlainText(child.children)
    return child.type !== 'expression' || !child.slotId || proven.has(child)
  })
}
