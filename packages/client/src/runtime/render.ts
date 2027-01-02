/**
 * BarefootJS - Client-Side Rendering
 *
 * CSR entry point for rendering components directly in the browser
 * without server-side rendering. Tree-shakeable: SSR-only apps
 * never import this module.
 */

import { BF_SCOPE, BF_SCOPE_COMMENT_PREFIX, BF_SCOPE_COMMENT_END_PREFIX } from '@barefootjs/shared'
import { mountEmptyScope, setParentScopeId } from './component.ts'
import { setCurrentScope } from './context.ts'
import { getRegisteredDef } from './hydrate.ts'
import { hydratedScopes } from './hydration-state.ts'
import { getComponentInit } from './registry.ts'
import { commentScopeRegistry, isConditionalContent, isNothingMarkup, scopeStandIn, wrapsConditionalChild } from './scope.ts'
import { evalTemplateFn, getTemplate, type TemplateFn } from './template.ts'
import type { ComponentDef, InitFn } from './types.ts'
import { mintBrowserScopeId } from './browser-scope-id.ts'

/**
 * Render a component into a container element (CSR mode).
 *
 * Accepts either:
 * - A registered component name (string) — looks up `init` and `template` from the registry
 *   (the component must be registered first by importing its `.client.js` file).
 * - A `ComponentDef` — uses the def's `init` and `template` directly, bypassing the registry.
 *
 * Generates DOM from the template, mounts it into the container, and initializes it
 * with the given props. Unlike hydrate(), no pre-rendered HTML is required; the
 * container's content is replaced entirely.
 *
 * Lives on the browser-only `@barefootjs/client/runtime` entry, not on
 * `@barefootjs/client`: the root entry is SSR-safe and must not pull the DOM
 * runtime into a server bundle.
 *
 * @param container - Target DOM element to render into
 * @param nameOrDef - Registered component name or a ComponentDef
 * @param props - Props to pass to the component
 *
 * @example
 * // By name (registry-based)
 * await import('/static/components/Counter.client.js')
 * render(document.getElementById('app')!, 'Counter', { initialCount: 0 })
 *
 * @example
 * // By ComponentDef (registry-free)
 * render(container, { name: 'MyNode', init, template }, { id: 'n1' })
 *
 * @since 0.1.0
 * @stability beta
 */
export function render(
  container: HTMLElement,
  nameOrDef: string | ComponentDef,
  props: Record<string, unknown> = {}
): void {
  let name: string
  let init: InitFn | undefined
  let template: TemplateFn | undefined
  let fragmentRoot: boolean

  if (typeof nameOrDef === 'string') {
    name = nameOrDef
    init = getComponentInit(name)
    template = getTemplate(name)
    fragmentRoot = getRegisteredDef(name)?.fragmentRoot === true

    if (!init || !template) {
      throw new Error(
        `[BarefootJS] Component "${name}" is not registered. ` +
        `Did you import its .client.js file before calling render()?`
      )
    }
  } else {
    init = nameOrDef.init
    template = nameOrDef.template
    fragmentRoot = nameOrDef.fragmentRoot === true
    name = nameOrDef.name || init.name?.replace(/^init/, '') || 'Component'

    if (!template) {
      throw new Error(
        '[BarefootJS] render(): ComponentDef requires a template function'
      )
    }
  }

  // Generate the parent scope ID up front so renderChild calls inside
  // template() can stamp `bf-s="${parentScopeId}_sN"` on child scopes,
  // matching what the compiler-emitted `$c(__scope, 'sN')` lookup later
  // expects. Without this, renderChild falls back to a browser-minted `${childName}_<n>!`
  // and `$c` returns null, silently breaking child hydration. (#1160)
  const scopeId = mintBrowserScopeId(name)
  setParentScopeId(scopeId)
  let html: string
  try {
    html = evalTemplateFn(() => template(props)).trim()
  } finally {
    setParentScopeId(null)
  }

  if (isNothingMarkup(html)) {
    container.innerHTML = ''
    // Append-only mount point: the pair is in the container before `init`.
    mountEmptyScope(html, scopeId, undefined, undefined, undefined, null, { container, anchor: null },
      (proxy) => {
        // Claimed before `init`: a failed one is not retried without props.
        hydratedScopes.add(proxy)
        init(proxy, props)
      })
    return
  }

  const tpl = document.createElement('template')
  tpl.innerHTML = html

  const rootElements = Array.from(tpl.content.childNodes).filter(
    (n): n is HTMLElement => n.nodeType === Node.ELEMENT_NODE
  )

  // Conditional content (a `return null` guard, or a wrapper of one) is
  // addressed by a stand-in: it can hold no element.
  const def = typeof nameOrDef === 'string' ? getRegisteredDef(name) : nameOrDef
  const wrapper = def?.comment === true
  const conditionalOnly = (fragmentRoot || (wrapper && wrapsConditionalChild(tpl.content))) && isConditionalContent(tpl.content.firstChild, null)
  if (rootElements.length === 0 && !conditionalOnly) {
    throw new Error('[BarefootJS] render(): template returned empty HTML')
  }

  container.innerHTML = ''

  // A Fragment root keeps its comment range even when it renders a single
  // element: its other top-level nodes (a conditional's `bf-cond-start` /
  // `bf-cond-end` markers for a branch absent at mount) are part of the
  // component and must stay in the DOM, or the branch can never be entered.
  // A component whose root is another component keeps its range too: the one
  // element is the child's, and only the range names this component's scope.
  if (rootElements.length === 1 && !fragmentRoot && !wrapper) {
    const element = rootElements[0]
    if (!element.getAttribute(BF_SCOPE)) {
      element.setAttribute(BF_SCOPE, scopeId)
    }
    container.appendChild(element)
    hydratedScopes.add(element)
    init(element, props)
    return
  }

  // Multi-root (fragment) template: the child scopes are siblings, not
  // descendants of one root, so $c() can't resolve them by subtree walk.
  // Recreate the SSR fragment layout — a `bf-scope:` comment marker followed
  // by the sibling roots — and register it so candidatesInScope() walks the
  // comment range. Without this only the first root would hydrate.
  const commentNode = document.createComment(`${BF_SCOPE_COMMENT_PREFIX}${scopeId}`)
  container.appendChild(commentNode)
  for (const node of Array.from(tpl.content.childNodes)) {
    container.appendChild(node)
  }
  // Close the range so scope queries never leak past the fragment's last
  // root (mirrors the SSR end marker, #2289).
  container.appendChild(document.createComment(`${BF_SCOPE_COMMENT_END_PREFIX}${scopeId}`))

  const proxyEl = conditionalOnly ? scopeStandIn(commentNode) as HTMLElement : rootElements[0]
  commentScopeRegistry.set(proxyEl, { commentNode, scopeId })
  hydratedScopes.add(proxyEl)
  const prevScope = conditionalOnly ? setCurrentScope(proxyEl) : null
  try {
    init(proxyEl, props)
  } finally {
    if (conditionalOnly) setCurrentScope(prevScope)
  }
}
