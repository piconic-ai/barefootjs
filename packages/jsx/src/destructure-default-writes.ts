import ts from 'typescript'
import { isAssignmentTargetIdentifier } from './assignment-target.ts'
import { runsInPlace } from './in-place-function.ts'
import { collectAssignmentTargets } from './prop-rewrite.ts'
import { walkWithScope } from './scope/lexical-scope-walk.ts'

type Helper = ts.ArrowFunction | ts.FunctionDeclaration

/** Writes the default can make to earlier bindings in its pattern. */
export function destructureDefaultWrites(
  initializer: ts.Expression,
  names: ReadonlySet<string>,
  componentBody: ts.Block | null,
): Set<string> {
  const roots: ts.Node[] = [initializer]
  // Parameter defaults cannot see body helpers. Module helpers cannot close
  // over any binding of the component's pattern, even with the same name.
  if (componentBody && ts.isVariableDeclaration(initializer.parent.parent.parent)) {
    roots.push(...calledBodyHelpers(initializer, componentBody))
  }
  const writes = new Set<string>()
  for (const root of roots) {
    for (const id of collectAssignmentTargets(root, names)) {
      if (runsInPlace(id, root)) writes.add(id.text)
    }
  }
  return writes
}

/** Follow direct calls in the initializer and in each immediately called helper. */
function calledBodyHelpers(initializer: ts.Expression, body: ts.Block): Set<Helper> {
  const seen = new Set<Helper>()
  let calls: ReadonlyMap<ts.Identifier, Helper> | undefined
  const follow = (root: ts.Node): void => {
    walkWithScope(root, id => {
      if (!isDirectCallee(id) || !runsInPlace(id, root)) return
      const helper = (calls ??= resolveBodyCalls(body)).get(id)
      if (!helper || seen.has(helper)) return
      seen.add(helper)
      follow(helper)
    })
  }
  follow(initializer)
  return seen
}

function isDirectCallee(identifier: ts.Identifier): boolean {
  let node: ts.Node = identifier
  while (node.parent && ts.isParenthesizedExpression(node.parent)) node = node.parent
  return !!node.parent && ts.isCallExpression(node.parent) && node.parent.expression === node
}

function resolveBodyCalls(body: ts.Block): ReadonlyMap<ts.Identifier, Helper> {
  const calls = new Map<ts.Identifier, Helper>()
  const helpers = bodyHelpers(body)
  if (helpers.size === 0) return calls
  walkWithScope(body.parent, (id, _parent, _shadowed, _isShadowed, scopeOf) => {
    const helper = helpers.get(id.text)
    if (!helper || scopeOf(id.text) !== body) return
    if (isAssignmentTargetIdentifier(id)) helpers.delete(id.text)
    else if (isDirectCallee(id)) calls.set(id, helper)
  })
  // A reassigned declaration has no single statically resolved body.
  for (const id of calls.keys()) if (!helpers.has(id.text)) calls.delete(id)
  return calls
}

function bodyHelpers(body: ts.Block): Map<string, Helper> {
  const helpers = new Map<string, Helper>()
  for (const stmt of body.statements) {
    if (ts.isFunctionDeclaration(stmt) && stmt.name && stmt.body && !stmt.asteriskToken) {
      helpers.set(stmt.name.text, stmt)
    }
    if (!ts.isVariableStatement(stmt)) continue
    for (const decl of stmt.declarationList.declarations) {
      const arrow = arrowInitializer(decl.initializer)
      if (arrow && ts.isIdentifier(decl.name)) helpers.set(decl.name.text, arrow)
    }
  }
  return helpers
}

function arrowInitializer(initializer: ts.Expression | undefined): ts.ArrowFunction | undefined {
  while (initializer && ts.isParenthesizedExpression(initializer)) initializer = initializer.expression
  return initializer && ts.isArrowFunction(initializer) ? initializer : undefined
}
