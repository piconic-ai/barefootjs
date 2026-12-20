/**
 * AST-based rename of the source-level props object name(s) (e.g. `props`,
 * a user-supplied destructure name, or a destructured rest binding like
 * `...rest`) → the generated parameter name `_p` across the joined
 * init-body string.
 *
 * Replaces the pre-C2 regex hack `\\b<propsObjectName>\\b` which silently
 * matched contexts that should NOT have been rewritten:
 *
 *   1. Object literal keys     `{ props: x }`    → must keep `props`
 *   2. Property access names   `obj.props`       → must keep `props`
 *   3. Shorthand properties    `{ props }`       → must keep `props`
 *   4. String / comment text                     → must keep `props`
 *
 * The regex form happened to work in today's corpus because user code
 * never collided with these forms — fragile. Switching to a TS AST walk
 * makes the rename robust to new emission shapes downstream.
 *
 * Late-stage normalisation only — the rewrite still runs once on the
 * fully-joined init body, after all phases have emitted. A follow-up PR
 * may move it into analyzer-time IR rewriting (mirroring `templateXxx`
 * fields) and introduce a `PropRewritten<T>` brand type so missing the
 * rewrite becomes a compile-time error.
 */

import ts from 'typescript'
import { PROPS_PARAM } from './utils.ts'
import { identifierPattern } from '../identifier-pattern.ts'
import type { BindingScope } from '../scope/binding-scope.ts'
import { walkWithScope } from '../scope/lexical-scope-walk.ts'

export interface PropsObjectRewriteOptions {
  /**
   * SHADOW GUARD (CLAUDE.md's `BindingScope` distinction — `isBound()`,
   * not `valueBoundNames()`): a `.map(props => ...)` row whose callback
   * PARAMETER happens to be named the same as the outer `propsObjectName`
   * must not have that parameter rewritten to `_p` — it shadows the outer
   * props object inside its own row, same as any other bound name would.
   */
  enclosingScope?: BindingScope
  /** A capture-free alias of the generated props parameter. */
  targetName?: string
}

/**
 * Rename every value-position reference to `propsObjectName` — and,
 * independently, to `restPropsName` (#2723) — in `code` to the generated props binding.
 *
 * `restPropsName` matters even in destructured-prop mode (where
 * `propsObjectName` is null and the analyzer already pre-rewrites bare
 * NAMED-prop refs into `templateXxx` fields, per the historical
 * `propsObjectName ?? 'props'` fallback this replaces): a destructured
 * rest binding (`const { className, ...rest } = props` /
 * `function F({ className, ...rest })`) is not itself a "named prop," so
 * nothing pre-rewrites a bare reference to it. Such a reference reaches
 * this pass whenever the init body needs `rest`'s OWN VALUE rather than
 * just recognising a `{...rest}` spread by name — e.g. a `const
 * rest__alias = rest` hop (#2723's `alias-props` mutation aliases the
 * rest parameter along with every named one). A rest binding named
 * anything but "props" (`...rest`, `...leftover`) left such a reference
 * dangling as a `ReferenceError`, so the analyzer's actual
 * `restPropsName` is passed in to remove that guesswork.
 *
 * The `propsObjectName ?? 'props'` fallback is KEPT alongside it, not
 * replaced by it. The two do different jobs, and reading the fallback as
 * merely a lucky guess at the rest binding's name regressed the
 * doc-example `StatementExample`: a component that destructures its
 * parameters can still write `props.itemId` inside a handler body, and
 * `propsObjectName` is null for exactly that shape — so dropping the
 * fallback left `props.itemId` in the emitted init, where no `props`
 * binding exists to satisfy it.
 *
 * Each candidate name is rewritten independently and skipped when null,
 * already `_p`, or a duplicate of one already processed (a component
 * whose props param IS its own rest destructure target, if that shape
 * ever arises, would otherwise walk the AST twice for the same name).
 */
export function rewritePropsObjectRef(
  code: string,
  propsObjectName: string | null,
  restPropsName: string | null = null,
  opts?: PropsObjectRewriteOptions,
): string {
  let result = code
  const targetName = opts?.targetName ?? PROPS_PARAM
  const seen = new Set<string>()
  for (const srcPropsName of [propsObjectName ?? 'props', restPropsName]) {
    if (srcPropsName === null || srcPropsName === targetName || seen.has(srcPropsName)) continue
    if (opts?.enclosingScope?.isBound(srcPropsName)) continue
    seen.add(srcPropsName)
    result = rewriteOneName(result, srcPropsName, targetName)
  }
  return result
}

function rewriteOneName(code: string, srcPropsName: string, targetName: string): string {
  // Quick exit when the name doesn't appear at all.
  if (!identifierPattern(srcPropsName).test(code)) return code

  const sourceFile = ts.createSourceFile(
    'init-body.ts',
    code,
    ts.ScriptTarget.Latest,
    /*setParentNodes*/ true,
    ts.ScriptKind.TS,
  )

  // Collect (start, end) spans for every identifier we should rewrite.
  // Spans are sorted by `start` ascending in the order TS visits them
  // (depth-first, source order), so we can apply replacements right-to-
  // left without re-sorting.
  //
  // Only references that resolve to the component's props binding are
  // renamed. An identifier an inner binding of the same spelling shadows
  // (`.map((props) => …)` row callbacks and their `const props = () =>
  // __e.item` accessors, a handler's own `(props) => …` parameter, a nested
  // `function f(props)`) belongs to that binding: renaming it — binder and
  // references alike — to `_p` would capture every compiler-emitted
  // `_p.<prop>` read of the OUTER props object inside that scope (a
  // destructured prop referenced in the row, a forwarded child prop).
  const spans: Array<readonly [number, number]> = []
  walkWithScope(sourceFile, (node, _parent, shadowed) => {
    if (shadowed || node.text !== srcPropsName || !shouldRewrite(node)) return
    spans.push([node.getStart(sourceFile), node.getEnd()])
  })

  if (spans.length === 0) return code

  // Apply right-to-left so earlier offsets stay valid.
  let result = code
  for (let i = spans.length - 1; i >= 0; i--) {
    const [start, end] = spans[i]
    result = result.slice(0, start) + targetName + result.slice(end)
  }
  return result
}

/**
 * Decide whether an `Identifier` whose text matches `propsObjectName`
 * is in a value position that should be rewritten. The exclusions
 * mirror the AST-correct cases handled by `rewriteBarePropRefs` in
 * `prop-rewrite.ts`:
 *
 *   - PropertyAccessExpression's `name` slot:   `obj.props`     SKIP
 *   - PropertyAssignment's `name` slot:         `{ props: x }`  SKIP
 *   - ShorthandPropertyAssignment's `name`:     `{ props }`     SKIP
 *   - PropertySignature / PropertyDeclaration:  type / class    SKIP
 *
 * Strings and comments are not Identifiers so the AST walker never
 * visits them.
 */
function shouldRewrite(node: ts.Identifier): boolean {
  const parent = node.parent
  if (!parent) return true
  // `obj.props` — leave the name slot alone (only the receiver matters).
  if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
  // `{ props: x }` — object literal key.
  if (ts.isPropertyAssignment(parent) && parent.name === node) return false
  // `{ props }` — shorthand property.
  if (ts.isShorthandPropertyAssignment(parent) && parent.name === node) return false
  // `interface Foo { props: ... }` / class field — shouldn't appear in init body
  // but keep the guard for robustness against future expansions of what
  // gets emitted.
  if (ts.isPropertySignature(parent) && parent.name === node) return false
  if (ts.isPropertyDeclaration(parent) && parent.name === node) return false
  // `({ props } = source)` — binding pattern element. Skip the name slot.
  if (ts.isBindingElement(parent) && parent.name === node) return false
  return true
}
