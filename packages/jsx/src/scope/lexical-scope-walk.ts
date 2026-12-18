/**
 * Lexical binding frames for TS-AST walks over emitted or source JS text.
 *
 * Scope model: a name bound INSIDE the walked node — a nested arrow /
 * function parameter, a block-scoped declaration, a `for` head's `let` /
 * `const`, a catch variable — refers to that binding, not to an outer
 * name of the same spelling, for the whole binding's scope. Names bound
 * OUTSIDE the walked text (a loop callback that encloses a template
 * fragment) are the caller's job — that is what `BindingScope`
 * (`./binding-scope.ts`) answers; this module answers the complementary
 * question for binders that live inside the text itself.
 *
 * Shared by the prop-reference rewrites in `prop-rewrite.ts`, the
 * props-object rename in `ir-to-client-js/rewrite-props-object.ts` and the
 * loop-param accessor rewrite in `ir-to-client-js/utils.ts`
 * (`rewriteIdentifierReferences`, #3595), so all of them agree on which
 * identifiers an inner binding shadows.
 */

import ts from 'typescript'

/** Collect every name introduced by a binding name (identifier or pattern). */
function collectBindingNames(name: ts.BindingName, out: Set<string>): void {
  if (ts.isIdentifier(name)) {
    out.add(name.text)
    return
  }
  for (const el of name.elements) {
    if (ts.isBindingElement(el)) collectBindingNames(el.name, out)
  }
}

/**
 * Names bound by `n` for its subtree, or null when `n` introduces no
 * scope. The frames follow JS's two scoping rules:
 *
 * - Function scope: a function-like binds its parameters and a function
 *   expression's own name; this frame covers the parameter list, so a
 *   default initializer sees the parameters but none of the body's
 *   declarations. A method's or accessor's computed name (`[k](k) { … }`)
 *   sits outside this frame: it is evaluated in the enclosing scope. The
 *   function's body block binds, on top of its own
 *   `let` / `const`, every `var` declared anywhere in the body — inside
 *   nested blocks and loop heads too (`if (c) { var x }` and `for (var x …)`
 *   are visible to the whole body), but not inside a nested function, which
 *   owns its own `var`s. A concise arrow body declares nothing. A class
 *   `static { … }` block is a var scope of its own in the same way. A named
 *   class expression binds its own name inside the class, as a named
 *   function expression does.
 * - Block scope: a block binds its statement-level `let` / `const`, class
 *   and function declarations (the emitted client JS is a module, so it is
 *   strict code). A switch case block binds declarations from all its clauses,
 *   excluding the discriminant from that scope. A `for` head binds its
 *   `let` / `const`; a catch clause binds its variable.
 *
 * A `var` with no enclosing function in the walked text binds at its top
 * level, where no frame is pushed — the same as any other top-level
 * declaration.
 */
function scopeFrameOf(n: ts.Node, parent: ts.Node | undefined): Set<string> | null {
  const frame = new Set<string>()
  if (ts.isFunctionLike(n)) collectFunctionBindings(n, frame)
  else if (ts.isBlock(n)) {
    if (parent && isFunctionBody(n, parent)) collectVarBindings(n, frame)
    collectBlockBindings(n.statements, frame)
  }
  else if (ts.isCaseBlock(n)) {
    for (const clause of n.clauses) collectBlockBindings(clause.statements, frame)
  }
  else if (ts.isForStatement(n) || ts.isForOfStatement(n) || ts.isForInStatement(n)) collectForHeadBindings(n, frame)
  else if (ts.isCatchClause(n) && n.variableDeclaration) collectBindingNames(n.variableDeclaration.name, frame)
  else if (ts.isClassExpression(n) && n.name) frame.add(n.name.text)
  return frame.size > 0 ? frame : null
}

function collectFunctionBindings(n: ts.SignatureDeclaration, frame: Set<string>): void {
  for (const p of n.parameters) collectBindingNames(p.name, frame)
  if ((ts.isFunctionExpression(n) || ts.isFunctionDeclaration(n)) && n.name) frame.add(n.name.text)
}

/**
 * A var-scope boundary: a function-like (function declaration / expression,
 * arrow, method, accessor, constructor) or a class `static { … }` block. Each
 * owns the `var`s declared in it. A class field initializer is an
 * expression, so a `var` can only sit inside one of these boundaries there.
 */
function isVarScopeBoundary(n: ts.Node): n is ts.SignatureDeclaration | ts.ClassStaticBlockDeclaration {
  return ts.isFunctionLike(n) || ts.isClassStaticBlockDeclaration(n)
}

/** True when `block` is the body of the var-scope boundary `parent`. */
function isFunctionBody(block: ts.Block, parent: ts.Node): boolean {
  return isVarScopeBoundary(parent) && (parent as { body?: ts.Node }).body === block
}

/** True for a `let` / `const` (and `using`) declaration list; false for `var`. */
function isBlockScopedList(list: ts.VariableDeclarationList): boolean {
  return (list.flags & ts.NodeFlags.BlockScoped) !== 0
}

/**
 * Every `var`-declared name under `n`, through blocks and loop heads but not
 * into a nested var-scope boundary (each binds its own `var`s).
 */
function collectVarBindings(n: ts.Node, frame: Set<string>): void {
  if (ts.isVariableDeclarationList(n) && !isBlockScopedList(n)) {
    for (const d of n.declarations) collectBindingNames(d.name, frame)
  }
  ts.forEachChild(n, child => {
    if (!isVarScopeBoundary(child)) collectVarBindings(child, frame)
  })
}

function collectBlockBindings(statements: readonly ts.Statement[], frame: Set<string>): void {
  for (const st of statements) {
    if (ts.isVariableStatement(st)) {
      if (!isBlockScopedList(st.declarationList)) continue
      for (const d of st.declarationList.declarations) collectBindingNames(d.name, frame)
    } else if ((ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st)) && st.name) {
      frame.add(st.name.text)
    }
  }
}

/**
 * A `for` head's `let` / `const` binds for the loop (`for (let i = 0; …;
 * i++)`, `for (const x of xs)`): its condition, incrementor and body read
 * the loop variable, not an outer prop of the same name.
 */
function collectForHeadBindings(n: ts.ForStatement | ts.ForOfStatement | ts.ForInStatement, frame: Set<string>): void {
  if (!n.initializer || !ts.isVariableDeclarationList(n.initializer)) return
  // A `for (var …)` binds in the enclosing function (`collectVarBindings`).
  if (!isBlockScopedList(n.initializer)) return
  for (const d of n.initializer.declarations) collectBindingNames(d.name, frame)
}

/** The computed property name of a function-like (`[k](k) { … }`), if any. */
function computedNameOf(n: ts.Node): ts.ComputedPropertyName | undefined {
  if (!ts.isFunctionLike(n)) return undefined
  const name = (n as { name?: ts.Node }).name
  return name && ts.isComputedPropertyName(name) ? name : undefined
}

function sourceBindings(root: ts.Node): Set<string> {
  const names = new Set<string>()
  if (!ts.isSourceFile(root)) return names
  collectBlockBindings(root.statements, names)
  collectVarBindings(root, names)
  for (const statement of root.statements) {
    if (ts.isImportDeclaration(statement)) collectImportedBindings(statement.importClause, names)
  }
  return names
}

function collectImportedBindings(clause: ts.ImportClause | undefined, names: Set<string>): void {
  if (!clause || clause.isTypeOnly) return
  if (clause.name) names.add(clause.name.text)
  const bindings = clause.namedBindings
  if (!bindings) return
  if (ts.isNamespaceImport(bindings)) names.add(bindings.name.text)
  else for (const specifier of bindings.elements) if (!specifier.isTypeOnly) names.add(specifier.name.text)
}

/**
 * Depth-first walk that maintains the binding stack described above and
 * reports every identifier along with whether a binding within `root`
 * currently shadows it. `isShadowed` answers the same question for any
 * other name at that identifier's position. `scopeOf` identifies the
 * binding's owning frame, including declarations at the source-file root.
 */
export function walkWithScope(
  root: ts.Node,
  visit: (ident: ts.Identifier, parent: ts.Node | undefined, shadowed: boolean, isShadowed: (name: string) => boolean, scopeOf: (name: string) => ts.Node | undefined) => void,
  { includeSwitchBindings = true }: { includeSwitchBindings?: boolean } = {},
): void {
  const scopeStack: Array<{ node: ts.Node; names: Set<string> }> = []
  let topLevel: Set<string> | undefined
  const innerScope = (name: string): ts.Node | undefined => {
    for (let i = scopeStack.length - 1; i >= 0; i--) {
      const { names, node } = scopeStack[i]
      if (names.has(name) && (includeSwitchBindings || !ts.isCaseBlock(node))) return node
    }
  }
  const isShadowed = (name: string) => innerScope(name) !== undefined
  const scopeOf = (name: string) => innerScope(name) ?? ((topLevel ??= sourceBindings(root)).has(name) ? root : undefined)
  function rec(n: ts.Node, parent?: ts.Node) {
    const frame = scopeFrameOf(n, parent)
    // A method's / accessor's computed name (`{ [k](k) { … } }`) is evaluated
    // in the enclosing scope, before the parameters exist: walk it outside
    // the function's frame.
    const outerName = frame ? computedNameOf(n) : undefined
    if (outerName) rec(outerName, n)
    if (frame) scopeStack.push({ node: n, names: frame })
    if (ts.isIdentifier(n)) visit(n, parent, isShadowed(n.text), isShadowed, scopeOf)
    ts.forEachChild(n, child => {
      if (child !== outerName) rec(child, n)
    })
    if (frame) scopeStack.pop()
  }
  rec(root)
}
