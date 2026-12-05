/**
 * Where a non-relative import specifier lands in the discovered corpus.
 *
 * BF003 across an alias (`@/components/card`) needs the import's actual
 * target: a file that only shares its name and path suffix is not evidence
 * for a build error. This module does not imitate a resolver. It asks the
 * two that decide what such a specifier means, in the order a build
 * applies them:
 *
 *   1. Vite itself (`ModuleResolver`: the plugin context's `resolve` in a
 *      build, the client environment's plugin container in dev). Aliases,
 *      `resolve.extensions`, the `.js` → `.ts` fallback and every other
 *      plugin's `resolveId` are Vite's to answer.
 *   2. When Vite has no answer, the project `tsconfig.json`'s `paths`,
 *      through TypeScript's own `ts.resolveModuleName`. This repo's apps
 *      map `@/*` there only; the server bundle follows it.
 *
 * An alias may point at the compiled templates, which may not exist yet
 * when the check runs. The resolver knows each source's emitted path up
 * front. TypeScript sees those paths as present; for Vite, whose alias
 * plugin hands back the rewritten path when no file is there, the path is
 * matched against the emitted copies. A specifier that resolves anywhere
 * else (a package, a file outside the corpus, an alias nobody configured)
 * yields `null`, and no BF003 is raised for it.
 */
import { dirname, isAbsolute } from 'node:path'
import ts from 'typescript'
import type { CorpusImportResolver } from '@barefootjs/jsx'

/**
 * Vite's answer for one specifier: the resolved module id, or `null` when
 * nothing resolves it.
 */
export type ModuleResolver = (source: string, importerPath: string) => Promise<string | null>

/** One non-relative import to place: the specifier and the file it is written in. */
export interface CorpusImportRequest {
  source: string
  importerPath: string
}

export interface CorpusImportResolverInput {
  /** Vite's resolved `root`: where `tsconfig.json` is looked up. */
  root: string
  /** `ResolvedConfig.resolve.extensions`: the order tried for an emitted copy no build has written yet. Defaults to Vite's own. */
  extensions?: readonly string[]
  /**
   * `ResolvedConfig.resolve.preserveSymlinks`. With it Vite answers with the
   * path as written, so a symlink and its target are two modules and only
   * the path itself is matched.
   */
  preserveSymlinks?: boolean
  /** Each discovered source file with the path its compiled module is emitted at, when it has one. */
  files: readonly { absPath: string; emittedPath?: string }[]
  /** Vite's resolver. */
  resolveModule: ModuleResolver
  /** Every import the check will ask about. */
  imports: readonly CorpusImportRequest[]
}

/** Vite's default `resolve.extensions`, in the order it tries them. */
const DEFAULT_VITE_EXTENSIONS = ['.mjs', '.js', '.mts', '.ts', '.jsx', '.tsx', '.json']

/** The file a path names once symlinks are followed; the path itself when it names no file. */
function realPathOf(path: string): string {
  if (!ts.sys.realpath || !ts.sys.fileExists(path)) return path
  return ts.sys.realpath(path)
}

/** A file the build would load → the source it stands for (a source itself, or its emitted copy). */
function indexCorpus(files: CorpusImportResolverInput['files'], preserveSymlinks: boolean): Map<string, string> {
  const sourceByFile = new Map<string, string>()
  // Sources first: a path that is both a source and another file's emitted
  // copy names the source.
  for (const file of files) sourceByFile.set(file.absPath, file.absPath)
  // Vite answers with the real path of a symlinked file (its default,
  // `resolve.preserveSymlinks: false`), while discovery lists the link.
  if (!preserveSymlinks) {
    for (const file of files) {
      const real = realPathOf(file.absPath)
      if (!sourceByFile.has(real)) sourceByFile.set(real, file.absPath)
    }
  }
  for (const file of files) {
    if (file.emittedPath !== undefined && !sourceByFile.has(file.emittedPath)) {
      sourceByFile.set(file.emittedPath, file.absPath)
    }
  }
  return sourceByFile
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

/** A module id without the query Vite may append (`/abs/card.tsx?v=1`). */
function withoutQuery(id: string): string {
  const at = id.indexOf('?')
  return at === -1 ? id : id.slice(0, at)
}

/**
 * Resolve every import of `input.imports` once, and return the lookup
 * `findAliasedClientImportsOfServerComponents` reads.
 */
export async function createCorpusImportResolver(input: CorpusImportResolverInput): Promise<CorpusImportResolver> {
  const sourceByFile = indexCorpus(input.files, input.preserveSymlinks ?? false)
  // The corpus is the file system as far as TypeScript's resolution goes:
  // emitted copies count as present whether or not a previous build wrote them.
  const corpusDirs = new Set<string>()
  for (const file of sourceByFile.keys()) {
    for (let dir = dirname(file); !corpusDirs.has(dir) && dir !== dirname(dir); dir = dirname(dir)) {
      corpusDirs.add(dir)
    }
  }
  const extensions = input.extensions ?? DEFAULT_VITE_EXTENSIONS

  /**
   * Vite's alias plugin returns the rewritten path when no file is there.
   * Such a path names an emitted copy this build has yet to write, with the
   * extension still to be chosen.
   */
  const unbuiltEmittedCopy = (path: string): string | null => {
    for (const candidate of [path, `${path}/index`]) {
      for (const extension of extensions) {
        const source = sourceByFile.get(candidate + extension)
        if (source !== undefined) return source
      }
    }
    return null
  }

  const viaVite = async (request: CorpusImportRequest): Promise<string | null | undefined> => {
    const resolved = await input.resolveModule(request.source, request.importerPath)
    if (resolved === null) return undefined
    const file = withoutQuery(resolved)
    const source = sourceByFile.get(file)
    if (source !== undefined) return source
    if (!isAbsolute(file) || ts.sys.fileExists(file)) return null
    return unbuiltEmittedCopy(file)
  }

  const tsOptions = loadTsconfigOptions(input.root)
  const host: ts.ModuleResolutionHost = {
    fileExists: path => sourceByFile.has(path) || ts.sys.fileExists(path),
    readFile: path => ts.sys.readFile(path),
    directoryExists: path => corpusDirs.has(path) || ts.sys.directoryExists(path),
  }
  const viaTsconfigPaths = (request: CorpusImportRequest): string | null => {
    if (!tsOptions) return null
    const resolved = ts.resolveModuleName(request.source, request.importerPath, tsOptions, host).resolvedModule
    return resolved ? (sourceByFile.get(resolved.resolvedFileName) ?? null) : null
  }

  const keyOf = (source: string, importerPath: string): string => `${importerPath}\0${source}`
  const placed = new Map<string, string | null>()
  for (const request of input.imports) {
    const key = keyOf(request.source, request.importerPath)
    if (placed.has(key)) continue
    const fromVite = await viaVite(request)
    placed.set(key, fromVite !== undefined ? fromVite : viaTsconfigPaths(request))
  }
  return (source, importerPath) => placed.get(keyOf(source, importerPath)) ?? null
}
