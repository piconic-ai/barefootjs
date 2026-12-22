/**
 * Every template-lowered position in a component's IR, as parsed expressions.
 *
 * Shared by the policy refusals that fire in the IR-build phase ahead of every
 * adapter's `generate()` — `checkAuthoredFormatDateCalls` (BF056) and
 * `checkAsyncActionReads` (BF117) — so "every position a template could
 * render" is decided once. Covered: text expressions, conditional and
 * if-statement conditions, element / component / provider attribute values
 * (expression, spread, and structured template parts), loop arrays and callbacks, and the
 * children of elements, components, fragments, providers, async boundaries,
 * loops (including child components, nested components, and `flatMap` /
 * preamble JSX segments) and conditional branches, and a loop preamble's
 * value-declaration initializers (`const same = a === b` in a `.map()` body),
 * which a template adapter evaluates at SSR as a per-row local.
 *
 * A `/* @client *\/`-marked position (`clientOnly`) is skipped: the whole read
 * is deferred to the client, where real JS evaluates it.
 *
 * Each position also reports its `role` — how the template USES the value
 * there (rendered as text, tested for truthiness, written as an attribute…)
 * — and, for the two roles a pass may rewrite in place, the IR `host` that
 * holds it. The action-accessor seed (`action-accessor.ts`, #3166) reads
 * both: a seed is only sound where it renders like the reference adapter,
 * which depends on the role, and BF117's refusal-lift and the seed itself
 * must see the SAME position set, which is why both ride this one walk.
 * BF056 reads neither.
 */

import type {
  AttrValue,
  ExpressionAttr,
  IRConditional,
  IRComponent,
  IRIfStatement,
  IRLoop,
  IRNode,
  IRProp,
  IRProvider,
  IRTemplatePart,
  SourceLocation,
} from './types.ts'
import type { ParsedExpr } from './expression-parser.ts'
import { parseExpression } from './expression-parser.ts'
import type { BindingScope } from './scope/binding-scope.ts'

/**
 * How the template uses the value at a position:
 *
 * - `text` — an `IRExpression` child, rendered as text.
 * - `condition` — an `IRConditional` / `IRIfStatement` condition, only ever
 *   tested for truthiness.
 * - `element-attr` — an intrinsic element's attribute value (an `expression`
 *   attr's whole parse), rendered as the attribute.
 * - `prop` — a component prop or a provider's `value`, handed on as a value.
 * - `spread` — a spread bag (`{...x}`), on an element or a component.
 * - `template-part` — a piece of a structured template attribute
 *   (`IRTemplatePart` ternary condition / branch, lookup key). These are raw
 *   text parsed on demand here; every adapter lowers them from that raw text,
 *   so nothing attached to the IR can stand in for them.
 * - `loop-array` — a loop's array expression.
 * - `loop-filter` / `loop-sort` — a loop's extracted predicate / comparator body.
 * - `preamble-init` — the initializer of a loop preamble's value declaration
 *   (`MapCallbackPreamble.declarations`), bound as a per-row local. The read
 *   of that local is a bare name elsewhere in the row, so the initializer is
 *   the only position that shows what the template computes.
 */
export type TemplatePositionRole =
  | 'text'
  | 'condition'
  | 'element-attr'
  | 'prop'
  | 'spread'
  | 'template-part'
  | 'loop-array'
  | 'loop-filter'
  | 'loop-sort'
  | 'preamble-init'

/**
 * The IR slot a position's `expr` lives in, for a pass that rewrites the
 * position in place (the action-accessor seed). Only the two roles such a
 * pass may rewrite carry one: a `condition` (its `parsedCondition` /
 * `templateCondition`) and an `element-attr` (the `ExpressionAttr`'s
 * `parsed` / `templateExpr`).
 */
export type TemplatePositionHost =
  | { kind: 'condition'; node: IRConditional | IRIfStatement }
  | { kind: 'element-attr'; value: ExpressionAttr }

export interface TemplatePosition {
  expr: ParsedExpr
  loc: SourceLocation
  role: TemplatePositionRole
  /** The attribute or prop name, when the position is an attribute / prop value. */
  attrName?: string
  /** Includes spread bags and template-literal parts passed to a child. */
  childProp?: true
  /** The JSX call that receives this position, when it is a component input. */
  childCall?: IRComponent
  /**
   * The position sits in the children or a JSX prop of a component, which
   * decides whether it is rendered at all.
   */
  slotted?: true
  /** The row-local binding initialized at a `preamble-init` position. */
  preambleName?: string
  host?: TemplatePositionHost
  /**
   * The scope the position is read in, when the walk was given the
   * component's scope: each loop's children are read in its row
   * (`BindingScope.enterLoopRow`), its array outside it, and its extracted
   * callbacks in their own scopes. The innermost
   * scope wins: an outer wrapper never replaces a row's.
   */
  scope?: BindingScope
}

/**
 * Visit every template-lowered position under `root`. With `scope` (the
 * component's), each position also carries the scope it is read in.
 */
export function walkTemplatePositions(root: IRNode, visit: (position: TemplatePosition) => void, scope?: BindingScope): void {
  walkNode(root, scope ? (position) => visit({ scope, ...position }) : visit, scope)
}

/**
 * `IRTemplatePart.ternary.condition` / `.lookup.key` carry no attached parse
 * (unlike every other position here), so parse on demand. `ternary.whenTrue`
 * / `.whenFalse` are ALSO raw, unparsed text (the per-branch rendered
 * snippet), so they get the same on-demand treatment — this is the
 * `format-date-ternary` shape (#2843): a call in a ternary CONSEQUENT inside a
 * structured template-literal attribute.
 */
function walkTemplateParts(
  parts: readonly IRTemplatePart[],
  loc: SourceLocation,
  attrName: string | undefined,
  visit: (position: TemplatePosition) => void,
): void {
  const visitText = (text: string) => {
    const trimmed = text.trim()
    if (!trimmed) return
    visit({ expr: parseExpression(trimmed), loc, role: 'template-part', attrName })
  }
  for (const part of parts) {
    if (part.type === 'expression') {
      visit({ expr: part.parsed, loc, role: 'template-part', attrName })
    } else if (part.type === 'ternary') {
      visitText(part.condition)
      visitText(part.whenTrue)
      visitText(part.whenFalse)
    } else if (part.type === 'lookup') {
      visitText(part.key)
    }
  }
}

function walkAttrValue(
  value: AttrValue,
  clientOnly: boolean | undefined,
  loc: SourceLocation,
  attrName: string,
  onElement: boolean,
  visit: (position: TemplatePosition) => void,
): void {
  if (clientOnly) return
  const report = onElement ? visit : (position: TemplatePosition) => visit({ ...position, childProp: true })
  if (value.kind === 'expression') {
    if (value.parsed) {
      report(
        onElement
          ? { expr: value.parsed, loc, role: 'element-attr', attrName, host: { kind: 'element-attr', value } }
          : { expr: value.parsed, loc, role: 'prop', attrName },
      )
    }
    if (value.parts) walkTemplateParts(value.parts, loc, attrName, report)
  } else if (value.kind === 'spread') {
    if (value.parsed) report({ expr: value.parsed, loc, role: 'spread', attrName })
  } else if (value.kind === 'template') {
    walkTemplateParts(value.parts, loc, attrName, report)
  }
}

function walkProviderValue(node: IRProvider, visit: (position: TemplatePosition) => void): void {
  const { valueProp, serverValueReads } = node
  if (!serverValueReads) {
    walkAttrValue(valueProp.value, valueProp.clientOnly, valueProp.loc, 'value', false, visit)
  } else if (!valueProp.clientOnly) {
    for (const expr of serverValueReads) {
      visit({ expr, loc: valueProp.loc, role: 'prop', attrName: 'value', childProp: true })
    }
  }
}

function walkNode(node: IRNode, visit: (position: TemplatePosition) => void, scope?: BindingScope): void {
  if (node.type === 'expression') {
    if (!node.clientOnly && node.parsed) visit({ expr: node.parsed, loc: node.loc, role: 'text' })
  } else if (node.type === 'conditional') {
    if (!node.clientOnly && node.parsedCondition) {
      visit({ expr: node.parsedCondition, loc: node.loc, role: 'condition', host: { kind: 'condition', node } })
    }
  } else if (node.type === 'if-statement') {
    if (node.parsedCondition) {
      visit({ expr: node.parsedCondition, loc: node.loc, role: 'condition', host: { kind: 'condition', node } })
    }
  }

  if (node.type === 'element') {
    for (const attr of node.attrs) walkAttrValue(attr.value, attr.clientOnly, attr.loc, attr.name, true, visit)
  } else if (node.type === 'component') {
    const reportInput = (position: TemplatePosition) => visit({ ...position, childCall: node })
    for (const prop of node.props) walkComponentProp(prop, node.children.length > 0, reportInput, visit, scope)
  } else if (node.type === 'provider') {
    walkProviderValue(node, visit)
  }

  switch (node.type) {
    case 'element':
    case 'component':
    case 'fragment':
    case 'provider':
      for (const child of node.children) walkNode(child, childVisitor(node.type, visit), scope)
      break
    case 'async':
      walkNode(node.fallback, visit, scope)
      for (const child of node.children) walkNode(child, visit, scope)
      break
    case 'loop':
      walkLoop(node, visit, scope)
      break
    case 'conditional':
      if (node.clientOnly) break
      walkNode(node.whenTrue, visit, scope)
      walkNode(node.whenFalse, visit, scope)
      break
    case 'if-statement':
      walkNode(node.consequent, visit, scope)
      if (node.alternate) walkNode(node.alternate, visit, scope)
      break
  }
}

// Visit value props and spreads, and walk SSR JSX props unless nested children override them.
function walkComponentProp(
  prop: IRProp,
  hasChildren: boolean,
  reportInput: (position: TemplatePosition) => void,
  visit: (position: TemplatePosition) => void,
  scope?: BindingScope,
): void {
  if (prop.value.kind !== 'jsx-children') {
    walkAttrValue(prop.value, prop.clientOnly, prop.loc, prop.name, false, reportInput)
  } else if (!prop.clientOnly && (prop.name !== 'children' || !hasChildren)) {
    for (const child of prop.value.children) walkNode(child, slotted(visit), scope)
  }
}

/**
 * A loop's array and extracted callbacks, then its row's positions in the row scope:
 * the preamble's declaration initializers first (the row scope binds every
 * preamble name, and an initializer can only read an earlier one), then the
 * row's children.
 */
function walkLoop(node: IRLoop, visit: (position: TemplatePosition) => void, scope?: BindingScope): void {
  if (node.clientOnly) return
  if (node.arrayParsed) visit({ expr: node.arrayParsed, loc: node.loc, role: 'loop-array' })
  walkLoopCallbacks(node, visit, scope)
  const row = scope?.enterLoopRow(node)
  const rowVisit = row ? (position: TemplatePosition) => visit({ scope: row, ...position }) : visit
  for (const declaration of node.preamble?.declarations ?? []) {
    rowVisit({ expr: declaration.valueParsed, loc: node.loc, role: 'preamble-init', preambleName: declaration.name })
  }
  const componentChildren = [
    ...(node.childComponent?.children ?? []),
    ...(node.nestedComponents ?? []).flatMap(nested => nested.children),
  ]
  for (const child of componentChildren) walkNode(child, slotted(rowVisit), row)
  const children = [
    ...node.children,
    ...(node.flatMapCallback?.segments ?? []).flatMap(seg => (seg.kind === 'jsx' ? [seg.ir] : [])),
    ...(node.preamble?.segments ?? []).flatMap(seg => (seg.kind === 'jsx' ? [seg.ir] : [])),
  ]
  for (const child of children) walkNode(child, rowVisit, row)
}

function childVisitor(parent: IRNode['type'], visit: (position: TemplatePosition) => void): (position: TemplatePosition) => void {
  return parent === 'component' ? slotted(visit) : visit
}

function slotted(visit: (position: TemplatePosition) => void): (position: TemplatePosition) => void {
  return position => visit({ ...position, slotted: true })
}

function walkLoopCallbacks(node: IRLoop, visit: (position: TemplatePosition) => void, scope?: BindingScope): void {
  const filter = node.filterPredicate
  if (filter?.predicate) {
    visit({ expr: filter.predicate, loc: node.loc, role: 'loop-filter', scope: scope?.enterCallback([filter.param]) })
  }
  const comparator = node.sortComparator?.arrow
  if (comparator) {
    visit({ expr: comparator.body, loc: node.loc, role: 'loop-sort', scope: scope?.enterCallback(comparator.params) })
  }
}
