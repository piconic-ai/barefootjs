/**
 * AST-based prop reference rewriting for client JS templates.
 *
 * Walks the TypeScript AST to identify destructured prop names used as
 * value references (not as object keys, property access targets, or
 * shorthand properties), then splices `_p.` onto exactly those
 * references in the emitted text via a second scope-aware walk over
 * the text's own AST.
 *
 * Scope model (`walkWithScope`, `scope/lexical-scope-walk.ts`): a name
 * bound INSIDE the expression — a nested arrow / function parameter, a
 * block-scoped declaration, a catch variable — refers to that binding,
 * not the prop, for the whole binding's scope. Both the discovery walk
 * and the rewrite walk carry the same binding stack, so
 * `items.map((title) => title.a)` never turns into the syntactically
 * invalid `.map((_p.title) => _p.title.a)` when `title` is also a prop.
 * (Names bound by loop callbacks that ENCLOSE the expression are the
 * caller's job — see the `ctx.scope` filter in
 * `jsx-to-ir.ts`'s `rewriteBarePropRefs` wrapper, #2222.)
 */

import ts from 'typescript'
import { isNonReferenceIdentifierPosition } from './value-references.ts'
import { PROPS_PARAM } from './ir-to-client-js/utils.ts'
import { createTemplateAwareStringProtector } from './ir-to-client-js/html-template.ts'
import { isAssignmentTargetIdentifier } from './assignment-target.ts'
import { walkWithScope } from './scope/lexical-scope-walk.ts'

/**
 * True when `n` sits in a non-value position where a prop rewrite must
 * never apply: an object-literal key, a member-access name, a binding
 * position (parameter / variable / binding-element name), a destructuring
 * declaration's SOURCE key (`propertyName`, e.g. the `local` in
 * `const { local: renamed } = obj`), or a type reference.
 *
 * The `propertyName` check matters even though `BindingElement.name` is
 * already excluded above it: a renamed destructuring pattern has BOTH —
 * `propertyName` is the source key (`local`) and `name` is the local
 * binding (`renamed`) — and pullfrog review on #2889 caught that only the
 * latter was excluded, so a substituted name colliding with the SOURCE key
 * still corrupted to invalid JS (`const { (_p.tag): renamed } = obj`).
 *
 * The accessor/method/property NAME checks close the same gap for
 * `{ get className() { return className } }` (the shape the
 * reactive-child-props forwarding machinery emits): the name slot is walked
 * like any other identifier, and substituting there yields
 * `get (_p.className ?? '')() { ... }`.
 */
function isNonValuePosition(n: ts.Identifier, parent: ts.Node | undefined): boolean {
  if (!parent) return false
  if (ts.isPropertyAssignment(parent) && parent.name === n) return true
  if (ts.isPropertyAccessExpression(parent) && parent.name === n) return true
  if (ts.isQualifiedName(parent) && parent.right === n) return true
  if ((ts.isParameter(parent) || ts.isVariableDeclaration(parent) || ts.isBindingElement(parent)) && parent.name === n) return true
  if (ts.isBindingElement(parent) && parent.propertyName === n) return true
  if (ts.isTypeReferenceNode(parent)) return true
  if (
    (ts.isGetAccessorDeclaration(parent) || ts.isSetAccessorDeclaration(parent) || ts.isMethodDeclaration(parent)) &&
    parent.name === n
  ) return true
  if ((ts.isPropertySignature(parent) || ts.isPropertyDeclaration(parent)) && parent.name === n) return true
  // JSX attribute / intrinsic tag names and statement labels.
  return isNonReferenceIdentifierPosition(n)
}

/**
 * Walk an AST node for destructured-prop value references and add
 * each found name to `out`. Same skip rules as the rewrite path —
 * object-literal keys, property-access names, and names shadowed by a
 * binding inside `node` are excluded so only true value references get
 * picked up. A shorthand property (`{ page }`) IS a value reference —
 * its name is simultaneously the key and the value, and
 * `applyScopedPropRefRewrite` below already expands it correctly
 * (`{ page }` → `{ page: _p.page }`) — so it must be discovered here
 * too, or the rewrite is never even attempted for text whose only prop
 * reference is a shorthand one (#2828). Exported for callers that need
 * the raw discovery set (e.g. the branch-local prop-dep cache from
 * #1425).
 */
export function collectAstPropRefs(
  node: ts.Node,
  propNames: Set<string>,
  out: Set<string>,
): void {
  walkWithScope(node, (n, parent, shadowed) => {
    if (shadowed || !propNames.has(n.text)) return
    if (isNonValuePosition(n, parent)) return
    out.add(n.text)
  })
}

/**
 * The identifiers below `node` that write a name in `names`
 * (`isAssignmentTargetIdentifier`: an assignment, an update, a destructuring
 * assignment or a `for … of/in` head), nested functions included. A write to
 * a name an inner binding shadows (a handler's own `let start`, a
 * `for (let i …)`) is that binding's, not the outer one's, and is left out.
 */
export function collectAssignmentTargets(node: ts.Node, names: ReadonlySet<string>): ts.Identifier[] {
  const targets: ts.Identifier[] = []
  walkWithScope(node, (n, _parent, shadowed) => {
    if (shadowed || !names.has(n.text)) return
    if (isAssignmentTargetIdentifier(n)) targets.push(n)
  })
  return targets
}

/**
 * Scope-aware rewrite: parse `text` as an expression, walk it with the
 * binding stack, and splice `replacementFor(name)` onto exactly the
 * identifier references that are (a) in `names` and (b) not shadowed by
 * a binding inside the text. Shorthand properties expand
 * (`{ org }` → `{ org: <replacement> }`) so the result stays
 * syntactically valid — this is the one place in the compiler that
 * correctly distinguishes a value reference from an object-literal key
 * / property-access name / shorthand property / binding name, so every
 * caller doing this class of substitution (prop refs, #1425 branch-local
 * refs, …) should route through this rather than growing its own
 * regex-based text splice (#2856 — a second, regex-based substitution
 * mechanism doesn't know shorthand is simultaneously a key and a value,
 * and drops the key).
 *
 * With `allowStatements`, a `text` that fails to parse as a bare
 * expression is retried as a standalone statement list (no wrapping
 * parens) — for callers whose raw-captured text isn't guaranteed to be
 * expression-shaped (e.g. a `.map()`-callback preamble statement).
 *
 * Returns null when `text` doesn't parse cleanly under either attempt —
 * the caller falls back to its own legacy mechanism.
 */
export function rewriteScopedValueRefs(
  text: string,
  names: ReadonlySet<string>,
  replacementFor: (name: string, ref: ts.Identifier) => string,
  opts?: { allowStatements?: boolean; jsx?: boolean },
): string | null {
  // Wrap in parens so object literals and arrows parse as expressions.
  const prefix = '('
  // `.tsx` only on request: it reads JSX, and rejects `<T>x` casts.
  const fileName = opts?.jsx ? '__bf_scoped_rewrite.tsx' : '__bf_scoped_rewrite.ts'
  let sf = ts.createSourceFile(fileName, `${prefix}${text}\n)`, ts.ScriptTarget.Latest, true)
  let parseDiagnostics = (sf as unknown as { parseDiagnostics?: unknown[] }).parseDiagnostics
  let usedPrefix = prefix
  if (parseDiagnostics && parseDiagnostics.length > 0) {
    if (!opts?.allowStatements) return null
    sf = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true)
    parseDiagnostics = (sf as unknown as { parseDiagnostics?: unknown[] }).parseDiagnostics
    if (parseDiagnostics && parseDiagnostics.length > 0) return null
    usedPrefix = ''
  }

  const edits: Array<{ start: number; end: number; replacement: string }> = []
  walkWithScope(sf, (n, parent, shadowed) => {
    if (shadowed || !names.has(n.text)) return
    if (isNonValuePosition(n, parent)) return
    // A written name (`++title`, `title = x`) keeps its binding: a
    // replacement value is not an assignment target.
    if (isAssignmentTargetIdentifier(n)) return
    const start = n.getStart(sf) - usedPrefix.length
    const end = n.getEnd() - usedPrefix.length
    if (start < 0 || end > text.length) return
    const value = replacementFor(n.text, n)
    if (parent && ts.isShorthandPropertyAssignment(parent) && parent.name === n) {
      edits.push({ start, end, replacement: `${n.text}: ${value}` })
      return
    }
    edits.push({ start, end, replacement: value })
  })

  if (edits.length === 0) return text
  let result = text
  for (const edit of edits.sort((a, b) => b.start - a.start)) {
    result = result.slice(0, edit.start) + edit.replacement + result.slice(edit.end)
  }
  return result
}

/** A piece of `splitScopedValueRefs`'s result: text between references, or one reference. */
export type ScopedValueRefPiece = { kind: 'text'; text: string } | { kind: 'ref'; name: string }

/**
 * The structured twin of `rewriteScopedValueRefs`: the same scope-aware walk,
 * but instead of splicing a replacement it splits `text` at each value
 * reference to a name in `names`, so a later stage renders each reference by
 * its own rule without touching the text again (#3531). A shorthand property
 * (`{ off }`) keeps its key as text (`off: `) before the reference. Returns
 * null when `text` doesn't parse as an expression, and an empty reference set
 * leaves one `text` piece.
 */
export function splitScopedValueRefs(text: string, names: ReadonlySet<string>): ScopedValueRefPiece[] | null {
  const prefix = '('
  const sf = ts.createSourceFile('__bf_scoped_split.ts', `${prefix}${text}\n)`, ts.ScriptTarget.Latest, true)
  const parseDiagnostics = (sf as unknown as { parseDiagnostics?: unknown[] }).parseDiagnostics
  if (parseDiagnostics && parseDiagnostics.length > 0) return null

  const refs: Array<{ start: number; end: number; name: string; key?: string }> = []
  walkWithScope(sf, (n, parent, shadowed) => {
    if (shadowed || !names.has(n.text)) return
    if (isNonValuePosition(n, parent)) return
    if (isAssignmentTargetIdentifier(n)) return
    const start = n.getStart(sf) - prefix.length
    const end = n.getEnd() - prefix.length
    if (start < 0 || end > text.length) return
    const shorthand = parent !== undefined && ts.isShorthandPropertyAssignment(parent) && parent.name === n
    refs.push({ start, end, name: n.text, ...(shorthand && { key: n.text }) })
  })

  const pieces: ScopedValueRefPiece[] = []
  let cursor = 0
  for (const ref of refs.sort((a, b) => a.start - b.start)) {
    const before = text.slice(cursor, ref.start) + (ref.key !== undefined ? `${ref.key}: ` : '')
    if (before !== '') pieces.push({ kind: 'text', text: before })
    pieces.push({ kind: 'ref', name: ref.name })
    cursor = ref.end
  }
  if (cursor < text.length) pieces.push({ kind: 'text', text: text.slice(cursor) })
  return pieces
}

/**
 * `applyScopedPropRefRewrite` specializes `rewriteScopedValueRefs` for
 * the destructured-prop case: the substitution defaults to
 * `${PROPS_PARAM}.<callerKey>`, where the caller-facing key comes from
 * `propAliases` (`_p` is always keyed by the caller-facing name —
 * `sourceName ?? name`, #2524 CSR half — the local binding only
 * survives on the left of a shorthand expansion).
 *
 * `replacementFor` overrides the substitution text for a value
 * reference — e.g. the reactive client-JS emit path
 * (`emit-reactive.ts`'s `rewriteDestructuredPropsInExpr`) wraps it in a
 * `(_p.x ?? <default>)` fallback for a prop with a destructure default.
 * Kept as a caller override rather than a duplicate AST walk in that
 * module, per the "one decision, one implementation" rule (CLAUDE.md).
 */
function applyScopedPropRefRewrite(
  text: string,
  propRefs: Set<string>,
  propAliases?: ReadonlyMap<string, string>,
  replacementFor?: (localName: string, callerKey: string) => string,
): string | null {
  return rewriteScopedValueRefs(text, propRefs, (name) => {
    const callerKey = propAliases?.get(name) ?? name
    return replacementFor ? replacementFor(name, callerKey) : `${PROPS_PARAM}.${callerKey}`
  })
}

/**
 * Apply the targeted regex rewrite for one or more prop names on a
 * type-stripped expression text. Idempotent under `_p.X` (negative
 * lookbehind on `_p\\.`) and skips object-literal keys via the
 * post-match `{,` + `:` shape check.
 *
 * Legacy fallback for text that doesn't parse as a standalone
 * expression — it cannot see scopes, so `applyScopedPropRefRewrite`
 * is always tried first.
 */
export function applyRegexPropRefRewrite(
  text: string,
  propRefs: Iterable<string>,
  propAliases?: ReadonlyMap<string, string>,
  replacementFor?: (localName: string, callerKey: string) => string,
): string {
  const { protect, restore } = createTemplateAwareStringProtector()
  let result = protect(text)

  for (const propName of propRefs) {
    // `_p` is always keyed by the caller-facing name (#2524 CSR half).
    const callerKey = propAliases?.get(propName) ?? propName
    const value = replacementFor ? replacementFor(propName, callerKey) : `${PROPS_PARAM}.${callerKey}`
    const pattern = new RegExp(`(?<!${PROPS_PARAM}\\.)(?<!['"\\w.-])\\b${propName}\\b(?![a-zA-Z0-9_$])`, 'g')
    result = result.replace(pattern, (match, offset, str) => {
      // Skip object literal keys: preceded by { or , and followed by :
      const after = str.slice(offset + match.length)
      if (/^\s*:(?!:)/.test(after)) {
        const before = str.slice(0, offset)
        if (/[{,]\s*$/.test(before)) return match
      }
      return value
    })
  }

  return restore(result)
}

/**
 * Rewrite bare destructured prop references in expression text.
 * Returns undefined if no rewriting was needed.
 *
 * @param text - The type-stripped expression text
 * @param node - The AST node for structural analysis
 * @param propNames - Set of destructured prop names to rewrite
 * @param extraPropRefs - Optional prop names known to appear in
 *   `text` via substitution sources the AST walk can't see (e.g.
 *   `text` was produced by inlining a branch-local whose initializer
 *   references the prop). The rewrite only touches genuine value
 *   references, so passing an over-broad set is safe.
 * @param propAliases - Local name → caller-facing key (`sourceName ?? name`)
 *   for aliased destructured props (`{ n: count }` → `count` → `n`).
 *   `_p` is always keyed by the caller-facing name (#2524 CSR half); a name
 *   absent from this map emits `_p.<name>` unchanged (the un-aliased case,
 *   where `sourceName ?? name` is an identity).
 * @param replacementFor - Override the substitution text for a value
 *   reference (default `${PROPS_PARAM}.<callerKey>`) — see
 *   `applyScopedPropRefRewrite`'s docstring.
 */
export function rewriteBarePropRefs(
  text: string,
  node: ts.Node,
  propNames: Set<string>,
  extraPropRefs?: ReadonlySet<string>,
  propAliases?: ReadonlyMap<string, string>,
  replacementFor?: (localName: string, callerKey: string) => string,
): string | undefined {
  const foundPropRefs = foundBarePropRefs(node, propNames, extraPropRefs)
  if (foundPropRefs.size === 0) return undefined
  return (
    applyScopedPropRefRewrite(text, foundPropRefs, propAliases, replacementFor) ??
    applyRegexPropRefRewrite(text, foundPropRefs, propAliases, replacementFor)
  )
}

/**
 * `rewriteBarePropRefs` without the regex fallback: `null` when `text`
 * does not parse as an expression, so the caller refuses the shape instead
 * of splicing names the scope-blind regex would also hit inside an inner
 * binding (`const one = 'a'` → `const _p.one = 'a'`, #3845).
 */
export function rewriteBarePropRefsStructural(
  text: string,
  node: ts.Node,
  propNames: Set<string>,
  extraPropRefs?: ReadonlySet<string>,
  propAliases?: ReadonlyMap<string, string>,
  replacementFor?: (localName: string, callerKey: string) => string,
): string | undefined | null {
  const foundPropRefs = foundBarePropRefs(node, propNames, extraPropRefs)
  if (foundPropRefs.size === 0) return undefined
  return applyScopedPropRefRewrite(text, foundPropRefs, propAliases, replacementFor)
}

/** The prop names `node` reads as values, plus the `extraPropRefs` that are props. */
function foundBarePropRefs(node: ts.Node, propNames: Set<string>, extraPropRefs?: ReadonlySet<string>): Set<string> {
  const foundPropRefs = new Set<string>()
  collectAstPropRefs(node, propNames, foundPropRefs)
  if (extraPropRefs) {
    for (const ref of extraPropRefs) {
      if (propNames.has(ref)) foundPropRefs.add(ref)
    }
  }
  return foundPropRefs
}
