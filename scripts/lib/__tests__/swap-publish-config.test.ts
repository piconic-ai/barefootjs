// What `prepack` writes into a published manifest. The floor of a sibling
// `@barefootjs/*` peer is raised to the package's own version at pack time, so
// a template adapter of release N is never installed next to a compiler of
// release N-1 whose emitter calls it with other arguments (#4158), while the
// in-tree range stays loose (a floor above the workspace version would make
// `bun add` resolve an unpublished version).
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, test } from 'bun:test'

const script = resolve(import.meta.dir, '../../swap-publish-config.mjs')
const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

/** A workspace root with one package whose manifest is `manifest`; returns the package directory. */
function workspaceWith(manifest: Record<string, unknown>): string {
  const root = mkdtempSync(join(tmpdir(), 'swap-publish-'))
  roots.push(root)
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'root', private: true, workspaces: ['packages/*'] }))
  const dir = join(root, 'packages', 'adapter')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'package.json'), JSON.stringify(manifest))
  return dir
}

function run(dir: string, mode: 'pack' | 'unpack') {
  const proc = Bun.spawnSync(['node', script, mode], { cwd: dir, stdout: 'pipe', stderr: 'pipe' })
  expect(proc.exitCode).toBe(0)
}

const manifest = (peers: Record<string, string>) => ({ name: '@barefootjs/adapter', version: '0.44.0', peerDependencies: peers })

describe('prepack', () => {
  test('raises a sibling peer floor to the package version', () => {
    const dir = workspaceWith(manifest({ '@barefootjs/jsx': '>=0.2.0', '@barefootjs/vite': '>=0.2.0' }))
    run(dir, 'pack')
    expect(JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).peerDependencies).toEqual({
      '@barefootjs/jsx': '>=0.44.0',
      '@barefootjs/vite': '>=0.44.0',
    })
  })

  test('leaves every other peer alone', () => {
    const peers = { vite: '^6.0.0 || ^7.0.0', typescript: '^5.0.0', '@barefootjs/jsx': '^0.44.0', '@scope/other': '>=1.0.0' }
    const dir = workspaceWith(manifest(peers))
    run(dir, 'pack')
    expect(JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).peerDependencies).toEqual(peers)
  })

  test('unpack restores the in-tree manifest byte for byte', () => {
    const dir = workspaceWith(manifest({ '@barefootjs/jsx': '>=0.2.0' }))
    const before = readFileSync(join(dir, 'package.json'), 'utf8')
    run(dir, 'pack')
    run(dir, 'unpack')
    expect(readFileSync(join(dir, 'package.json'), 'utf8')).toBe(before)
    expect(existsSync(join(dir, 'package.json.publish-bak'))).toBe(false)
  })
})
