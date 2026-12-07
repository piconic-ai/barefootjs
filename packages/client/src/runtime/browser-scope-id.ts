/**
 * Scope ids for components the browser creates (spec/scope-ids.md, "Format").
 *
 * A server render names its instances `Name_xxxxxx` plus a unit tag. An
 * instance the browser creates (`createComponent`, `render`, a CSR
 * placeholder) is named `Name_<n>!` instead: a page-lifetime counter and the
 * reserved `!` tag, so it can never equal a server id or another browser id.
 *
 * The counter lives on `globalThis` under a registered symbol, not in this
 * module: `@barefootjs/client/runtime` and `.../runtime/standalone` are
 * separate builds, and two copies on one page must not count from 0 each.
 */
import { browserScopeId } from '@barefootjs/shared'

const COUNTER = Symbol.for('barefootjs.browserScopeCounter')

/** The next browser-minted scope id for a component named `name`. */
export function mintBrowserScopeId(name: string): string {
  const page = globalThis as { [COUNTER]?: number }
  const n = page[COUNTER] ?? 0
  page[COUNTER] = n + 1
  return browserScopeId(name, n)
}
