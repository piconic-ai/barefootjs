import type { ImportInfo } from '../types.ts'

/**
 * File-scoped component name disambiguation for the runtime registry.
 *
 * Background: every `hydrate('Name', ...)` call shares one global
 * registry keyed by string name. Two files defining a non-exported
 * helper with the same identifier (e.g. an internal `<SunIcon>` in
 * `theme-switcher.tsx` and the public lucide-style `<SunIcon>` in
 * `ui/components/ui/icon`) overwrite each other at module load time;
 * the `<SunIcon />` JSX usage then resolves to whichever registration
 * happened to load last.
 *
 * The fix is to rewrite the registry key for components that are
 * **not exported** — they are private to their source file and can
 * never legitimately appear in another module — into a file-scoped
 * form `${name}__${fileScope}` where `fileScope` is a stable 8-char
 * hash of the entry path. Exported components keep their original
 * name so cross-file `<Imported />` JSX still resolves the same way
 * it always has.
 *
 * Concurrency note: the active scope below is module-level mutable
 * state. The compiler is single-threaded today (sync per-file inside
 * a sequential loop in `compileMultipleComponentsSync`), so this is
 * safe. If a future build path ever invokes `compileJSX` concurrently
 * for multiple files in the same process, the scope must be threaded
 * through the call chain or stashed per-call instead.
 */

/**
 * The path a file scope is hashed from: `filePath` relative to `projectRoot`,
 * `/`-separated, so the same source tree hashes the same on every machine and
 * checkout path (a build's output must not depend on where it ran).
 *
 * A file outside the root keeps its `..` path from the root (the shared
 * components an app reaches for with `../shared/...` stay stable too); a file
 * on another drive than the root, or no root at all, keeps its own normalised
 * path. Pure string work: this package is bundled for environments without
 * `node:path`.
 */
function fileScopePath(filePath: string, projectRoot: string | undefined): string {
  const file = filePath.replace(/\\/g, '/')
  if (projectRoot === undefined) return file
  let root = projectRoot.replace(/\\/g, '/')
  while (root.endsWith('/')) root = root.slice(0, -1)
  const fileParts = file.split('/')
  const rootParts = root.split('/')
  let shared = 0
  while (shared < rootParts.length && shared < fileParts.length - 1 && rootParts[shared] === fileParts[shared]) shared++
  // Nothing in common (another drive, or a relative file under an absolute root): no relative form exists.
  if (shared === 0 && (rootParts[0] !== '' || fileParts[0] !== '')) return file
  return [...rootParts.slice(shared).map(() => '..'), ...fileParts.slice(shared)].join('/')
}

/**
 * Compute a stable 8-char hex hash for a source file path.
 * Uses a simple FNV-1a 32-bit hash so the compiler does not need to
 * pull in `node:crypto` (the package is bundled for browser-friendly
 * environments via the playground worker, where node built-ins are
 * unavailable).
 *
 * `projectRoot` is the one door the machine-dependent part of a path leaves
 * through: given it, the hash is taken over the path relative to it
 * (`CompileOptions.projectRoot`). Without it the path is hashed as given.
 */
export function computeFileScope(entryPath: string, projectRoot?: string): string {
  const path = fileScopePath(entryPath, projectRoot)
  let h = 0x811c9dc5
  for (let i = 0; i < path.length; i++) {
    h ^= path.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  // Mix once more (FNV-1a + xorshift) to widen the entropy of the
  // 8-char prefix when paths share a common suffix like
  // `/index.tsx`.
  h ^= h >>> 13
  h = Math.imul(h, 0x5bd1e995)
  return (h >>> 0).toString(16).padStart(8, '0')
}

/**
 * Module-level "active scope" used by html-template emission, where
 * threading a `ctx` through every recursive helper (irToHtmlTemplate,
 * irToPlaceholderTemplate, irChildrenToJsExpr, generateCsrTemplate, …)
 * would touch every call site in this package.
 *
 * The compiler sets the scope before generating client JS for a file
 * and clears it on the way out. `nameForRegistryRef(name)` reads the
 * current scope and rewrites non-exported siblings; everything else
 * passes through unchanged.
 */
let _activeScope: { fileScope: string; nonExportedSiblings: Set<string> } | null = null

/**
 * Install `scope` and return the scope it replaces. A compile restores the
 * returned scope when it finishes instead of clearing to `null`: an adapter
 * may compile another file from inside `generate()` (go-template reads a
 * cross-file child's shape that way, #3753), and the outer compile's client
 * JS is emitted after that nested compile returns.
 */
export function setActiveComponentScope(
  scope: { fileScope: string; nonExportedSiblings: Set<string> } | null,
): { fileScope: string; nonExportedSiblings: Set<string> } | null {
  const previous = _activeScope
  _activeScope = scope
  return previous
}

/**
 * #2777 — a client component referenced under an import alias
 * (`import { Foo as Bar } from './Foo'`, `<Bar/>`) must resolve its
 * registry key to the DECLARED/exported name (`Foo`, what the child's own
 * module registers under via `hydrate('Foo', ...)`), not the caller-local
 * binding (`Bar`) — the registry is keyed by string name, so a mismatch
 * here left `initChild('Bar', ...)` unable to find `Foo`'s registration
 * and hydration silently never ran.
 *
 * A local alias → exported name map, active per client-JS generation the
 * same way `_activeScope` is (module-level state, installed/cleared by
 * `generateClientJsWithSourceMap`) rather than threaded through every
 * recursive emitter — same rationale as `_activeScope` above.
 */
let _activeImportAliases: ReadonlyMap<string, string> | null = null

/**
 * Build a local-alias → exported-name map from a component's parsed
 * imports. Only VALUE, non-default, non-namespace, ALIASED specifiers
 * produce an entry — a bare `import { Foo }` needs no rewrite (`name`
 * already equals what's registered), and default/namespace imports can't
 * be resolved this way (a default's exported name isn't recorded here,
 * and a namespace member reference isn't an aliased specifier at all).
 */
export function buildImportAliasMap(imports: readonly ImportInfo[]): Map<string, string> {
  const aliases = new Map<string, string>()
  for (const imp of imports) {
    if (imp.isTypeOnly) continue
    for (const spec of imp.specifiers) {
      if (spec.isTypeOnly || spec.isDefault || spec.isNamespace || spec.alias === null) continue
      aliases.set(spec.alias, spec.name)
    }
  }
  return aliases
}

/** Install `aliases` and return the map it replaces (restored the same way as the component scope). */
export function setActiveImportAliases(aliases: ReadonlyMap<string, string> | null): ReadonlyMap<string, string> | null {
  const previous = _activeImportAliases
  _activeImportAliases = aliases
  return previous
}

/**
 * Resolve a local JSX tag name to the name the referenced component's own
 * module registers under (`hydrate(<name>, ...)`) — the caller-facing
 * alias if imported under one, otherwise the name unchanged. Used
 * anywhere a name needs to reach the runtime registry WITHOUT also going
 * through the non-exported-sibling rewrite below (the `@bf-child:` marker
 * comment, which must never carry a same-file sibling's hash).
 */
export function resolveImportedComponentName(name: string): string {
  return _activeImportAliases?.get(name) ?? name
}

/** Resolve a component name to its registry key under the active file scope. */
export function nameForRegistryRef(name: string): string {
  // An aliased IMPORT always wins over the non-exported-sibling rewrite:
  // `import { Foo as Bar } from './Foo'` plus a private same-file
  // `function Foo() {}` must still resolve `<Bar/>` to the imported
  // `Foo`, not hash the sibling's `Foo` key onto it.
  const imported = _activeImportAliases?.get(name)
  if (imported !== undefined) return imported
  if (!_activeScope) return name
  if (!_activeScope.fileScope) return name
  if (!_activeScope.nonExportedSiblings.has(name)) return name
  return `${name}__${_activeScope.fileScope}`
}
