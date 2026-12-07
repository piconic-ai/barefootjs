/**
 * Scope ids for components the browser creates (spec/scope-ids.md, "Format").
 *
 * A server render names its instances `Name_xxxxxx` plus a unit tag. An
 * instance the browser creates (`createComponent`, `render`, a CSR
 * placeholder) is named `Name_<n>!` instead: a page-lifetime counter and the
 * reserved `!` tag, so it can never equal a server id or another browser id.
 */
import { browserScopeId } from '@barefootjs/shared'

let counter = 0

/** The next browser-minted scope id for a component named `name`. */
export function mintBrowserScopeId(name: string): string {
  return browserScopeId(name, counter++)
}
