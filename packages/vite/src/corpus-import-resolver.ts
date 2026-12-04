/**
 * Where a non-relative import specifier lands in the discovered corpus.
 *
 * BF003 across an alias (`@/components/card`) needs the import's actual
 * target: a file that only shares its name and path suffix is not evidence
 * for a build error. Two configurations decide what such a specifier
 * means, and both are honored, in the order the build applies them:
 *
 *   1. Vite's `resolve.alias`, the rewrite the bundler itself performs.
 *   2. The project `tsconfig.json`'s `paths`, resolved by TypeScript's own
 *      module resolution (`ts.resolveModuleName`).
 *
 * An alias may point at the component sources or at the compiled templates
 * (this repo's apps map `@/*` to `./dist/*`). The compiled files may not
 * exist yet when the check runs, so the resolver knows each source's
 * emitted path up front and maps it back to the source. Each resolution
 * ends at one file, chosen the way the resolver it mirrors chooses
 * (Vite's `resolve.extensions` order; TypeScript's own), and only that
 * file is matched against the corpus. A specifier that resolves anywhere
 * else — a package, a directory outside the corpus, an
 * alias nobody configured — yields `null`, and no BF003 is raised for it.
 */
import { dirname, isAbsolute, resolve } from 'node:path'
import ts from 'typescript'
import type { CorpusImportResolver } from '@barefootjs/jsx'

/** One Vite `resolve.alias` entry, in the normalized form `ResolvedConfig` carries. */
export interface AliasEntry {
  find: string | RegExp
  replacement: string
}

export interface CorpusImportResolverInput {
  /** Vite's resolved `root`: where relative alias replacements and `tsconfig.json` are looked up. */
  root: string
  /** `ResolvedConfig.resolve.alias`. */
  aliases: readonly AliasEntry[]
  /** `ResolvedConfig.resolve.extensions`: the order Vite tries for an extensionless path. Defaults to Vite's own. */
  extensions?: readonly string[]
  /** Each discovered source file with the path its compiled module is emitted at, when it has one. */
  files: readonly { absPath: string; emittedPath?: string }[]
}

/** Vite's default `resolve.extensions`, in the order it tries them. */
const DEFAULT_VITE_EXTENSIONS = ['.mjs', '.js', '.mts', '.ts', '.jsx', '.tsx', '.json']

/** A file the build would load → the source it stands for (a source itself, or its emitted copy). */
function indexCorpus(files: CorpusImportResolverInput['files']): Map<string, string> {
  const sourceByFile = new Map<string, string>()
  // Sources first: a path that is both a source and another file's emitted
  // copy names the source.
  for (const file of files) sourceByFile.set(file.absPath, file.absPath)
  for (const file of files) {
    if (file.emittedPath !== undefined && !sourceByFile.has(file.emittedPath)) {
      sourceByFile.set(file.emittedPath, file.absPath)
    }
  }
  return sourceByFile
}

/** Vite's alias rule: a string `find` matches the whole specifier or a `find/` prefix; a RegExp replaces. */
function applyAlias(source: string, alias: AliasEntry): string | null {
  if (typeof alias.find !== 'string') {
    return alias.find.test(source) ? source.replace(alias.find, alias.replacement) : null
  }
  if (source === alias.find) return alias.replacement
  const prefix = alias.find.endsWith('/') ? alias.find : `${alias.find}/`
  if (!source.startsWith(prefix)) return null
  const replacement = alias.replacement.endsWith('/') ? alias.replacement : `${alias.replacement}/`
  return replacement + source.slice(prefix.length)
}

function loadTsconfigOptions(root: string): ts.CompilerOptions | null {
  const configPath = ts.findConfigFile(root, ts.sys.fileExists)
  if (!configPath) return null
  const read = ts.readConfigFile(configPath, ts.sys.readFile)
  if (read.error) return null
  // Only `compilerOptions` is read, so the project's file list is never enumerated.
  const host: ts.ParseConfigHost = {
    useCaseSensitiveFileNames: ts.sys.useCaseSensitiveFileNames,
    readDirectory: () => [],
    fileExists: ts.sys.fileExists,
    readFile: ts.sys.readFile,
  }
  const parsed = ts.parseJsonConfigFileContent(read.config, host, dirname(configPath))
  return parsed.options.paths ? parsed.options : null
}

export function createCorpusImportResolver(input: CorpusImportResolverInput): CorpusImportResolver {
  const sourceByFile = indexCorpus(input.files)
  // The corpus is the file system as far as this resolution goes: emitted
  // copies count as present whether or not a previous build wrote them.
  const corpusDirs = new Set<string>()
  for (const file of sourceByFile.keys()) {
    for (let dir = dirname(file); !corpusDirs.has(dir) && dir !== dirname(dir); dir = dirname(dir)) {
      corpusDirs.add(dir)
    }
  }
  const fileExists = (path: string): boolean => sourceByFile.has(path) || ts.sys.fileExists(path)
  const extensions = input.extensions ?? DEFAULT_VITE_EXTENSIONS

  /**
   * The file Vite loads for an extensionless path: the path itself, then
   * each `resolve.extensions` entry in order, then the directory's index.
   * The first hit decides, so `card.js` beside a discovered `card.tsx` wins
   * under the default order and the import is not a corpus import at all.
   */
  const viteFileFor = (path: string): string | null => {
    if (fileExists(path)) return path
    for (const candidate of [path, `${path}/index`]) {
      for (const extension of extensions) {
        if (fileExists(candidate + extension)) return candidate + extension
      }
    }
    return null
  }

  const viaViteAlias = (source: string): string | null | undefined => {
    for (const alias of input.aliases) {
      const rewritten = applyAlias(source, alias)
      if (rewritten === null) continue
      // Vite applies the first matching alias and stops. A replacement that
      // is not a filesystem path (another package name) is not in the corpus.
      if (!isAbsolute(rewritten) && !rewritten.startsWith('.')) return null
      const file = viteFileFor(resolve(input.root, rewritten))
      return file === null ? null : (sourceByFile.get(file) ?? null)
    }
    return undefined
  }

  const tsOptions = loadTsconfigOptions(input.root)
  const host: ts.ModuleResolutionHost = {
    fileExists,
    readFile: path => ts.sys.readFile(path),
    directoryExists: path => corpusDirs.has(path) || ts.sys.directoryExists(path),
  }
  const viaTsconfigPaths = (source: string, importerPath: string): string | null => {
    if (!tsOptions) return null
    const resolved = ts.resolveModuleName(source, importerPath, tsOptions, host).resolvedModule
    return resolved ? (sourceByFile.get(resolved.resolvedFileName) ?? null) : null
  }

  return (source, importerPath) => {
    const aliased = viaViteAlias(source)
    return aliased !== undefined ? aliased : viaTsconfigPaths(source, importerPath)
  }
}
