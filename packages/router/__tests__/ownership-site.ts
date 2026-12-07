/**
 * A small site for the ownership scenarios (`spec/scope-ids.md` "Ownership
 * across units"): one `"use client"` source of components, compiled twice the
 * way a build does it.
 *
 * - the client JS (TestAdapter) is imported, so the components are registered
 *   with the real client runtime;
 * - the server markup of each page is rendered by the Hono reference adapter,
 *   so every `bf-s`, `bf-h`, `bf-r` and `bf-p` a scenario meets is what a
 *   server actually ships.
 *
 * The router then swaps regions between those pages exactly as in a browser
 * (happy-dom), with the client runtime's `rehydrateScope` / `disposeScope`.
 */

import { writeFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { compileJSX } from '../../jsx/src/compiler'
import { TestAdapter } from '../../jsx/src/adapters/test-adapter'
import { HonoAdapter } from '../../adapter-hono/src/adapter/hono-adapter'
import { renderHonoComponent } from '../../adapter-hono/src/test-render'

/** The client runtime the compiled client JS and the router both drive. */
export const RUNTIME_PATH = join(import.meta.dir, '../../client/src/runtime/index.ts')

/** Compile `source` and import its client JS, registering every component in it. */
export async function loadClient(source: string, name: string): Promise<void> {
  const result = compileJSX(source, `${name}.tsx`, { adapter: new TestAdapter() })
  const errors = result.errors.filter(e => e.severity === 'error')
  if (errors.length > 0) throw new Error(errors.map(e => `${e.code}: ${e.message}`).join('\n'))
  const clientJs = result.files.find(f => f.type === 'clientJs')!.content
    .replace(/from\s+['"]@barefootjs\/client\/runtime['"]/g, `from '${RUNTIME_PATH}'`)
  const file = join(mkdtempSync(join(tmpdir(), 'bf-ownership-')), `${name}.mjs`)
  writeFileSync(file, clientJs)
  await import(file)
}

/** One page of the site as a full document: what the server answers a navigation with. */
export async function renderPage(source: string, component: string, title: string): Promise<string> {
  const body = await renderHonoComponent({
    adapter: new HonoAdapter(),
    source,
    componentName: component,
    props: { __instanceId: `${component}_site` },
  })
  return `<!doctype html><html><head><title>${title}</title></head><body>${body}</body></html>`
}

/** The `<body>` markup of a rendered page. */
export function bodyOf(page: string): string {
  return page.slice(page.indexOf('<body>') + '<body>'.length, page.lastIndexOf('</body>'))
}
