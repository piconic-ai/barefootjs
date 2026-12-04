/**
 * Real `vite build` coverage for BF003 across an alias: the check must name
 * the file Vite itself loads for the specifier, and Vite picks among
 * same-named files by `resolve.extensions`.
 *
 * The project is written under this package so `@barefootjs/client`
 * resolves the way it does for `../../e2e-fixture`.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { build } from 'vite'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { GoTemplateAdapter } from '@barefootjs/go-template/adapter'
import { barefoot } from '../plugin.ts'

const PACKAGE_ROOT = resolve(import.meta.dirname, '../..')

const FILES: Record<string, string> = {
  // The module Vite loads for `@/card` under its default extension order.
  'src/components/card.js': 'export function Card() { return null }',
  // A discovered server component with the same name and export.
  'src/components/card.tsx': 'export function Card(props: { text: string }) { return <p>{props.text}</p> }',
  'src/components/Form.tsx': [
    "'use client'",
    "import { createSignal } from '@barefootjs/client'",
    "import { Card } from '@/card'",
    'export function Form() {',
    "  const [name] = createSignal('a')",
    '  return <Card text={name()} />',
    '}',
  ].join('\n'),
}

describe('e2e: vite build — BF003 follows the file Vite resolves', () => {
  let root: string

  afterEach(async () => {
    if (root) await rm(root, { recursive: true, force: true })
  })

  async function buildProject(extensions?: string[]): Promise<void> {
    root = await mkdtemp(join(PACKAGE_ROOT, '.e2e-alias-'))
    for (const [rel, content] of Object.entries(FILES)) {
      await mkdir(join(root, rel, '..'), { recursive: true })
      await writeFile(join(root, rel), content)
    }
    await build({
      configFile: false,
      root,
      logLevel: 'silent',
      resolve: {
        alias: [{ find: '@', replacement: join(root, 'src/components') }],
        ...(extensions ? { extensions } : {}),
      },
      build: { outDir: join(root, 'dist'), emptyOutDir: true },
      plugins: [
        barefoot({
          adapter: new GoTemplateAdapter({ packageName: 'main' }),
          components: ['src/components'],
          templates: join(root, 'views'),
        }),
      ],
    })
  }

  test('a plain module ahead of a same-named server component in the default order builds', async () => {
    await expect(buildProject()).resolves.toBeUndefined()
  }, 60_000)

  test('with `.tsx` first, the server component is the target and the build is refused', async () => {
    await expect(buildProject(['.tsx', '.js'])).rejects.toThrow(/BF003[\s\S]*'Card' from '@\/card'/)
  }, 60_000)
})
