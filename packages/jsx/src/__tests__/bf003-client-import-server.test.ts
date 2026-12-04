/**
 * BF003 — Client component importing server component.
 *
 * A `"use client"` file cannot import a JSX-rendered binding from a file
 * that lacks the `"use client"` directive. Hydration-marker emission and
 * server-knowledge isolation both depend on the one-way directionality
 * (#1501).
 */

import { describe, test, expect, beforeAll, afterAll } from 'bun:test'
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from 'fs'
import { tmpdir } from 'os'
import path from 'path'
import { analyzeComponent, findAliasedClientImportsOfServerComponents, scanComponentFile, type ClientImportCorpusRow, type CorpusImportResolver } from '../analyzer'
import { ErrorCodes } from '../errors'

let fixtureDir: string

beforeAll(() => {
  fixtureDir = mkdtempSync(path.join(tmpdir(), 'bf003-'))
})

afterAll(() => {
  rmSync(fixtureDir, { recursive: true, force: true })
})

function writeFixture(name: string, content: string): string {
  const p = path.join(fixtureDir, name)
  mkdirSync(path.dirname(p), { recursive: true })
  writeFileSync(p, content, 'utf8')
  return p
}

function bf003Errors(ctx: ReturnType<typeof analyzeComponent>) {
  return ctx.errors.filter(e => e.code === ErrorCodes.CLIENT_IMPORTING_SERVER)
}

describe('BF003 — client importing server component', () => {
  test('fires when a "use client" parent imports a non-"use client" component', () => {
    writeFixture('label.tsx', `
      export function Label({ children }: { children?: unknown }) {
        return <label>{children}</label>
      }
    `)
    const parentPath = writeFixture('contact-form.tsx', `
      'use client'
      import { createSignal } from '@barefootjs/client'
      import { Label } from './label'

      export function ContactForm() {
        const [name, setName] = createSignal('')
        return <Label>{name()}</Label>
      }
    `)
    const ctx = analyzeComponent(
      `'use client'
      import { createSignal } from '@barefootjs/client'
      import { Label } from './label'

      export function ContactForm() {
        const [name, setName] = createSignal('')
        return <Label>{name()}</Label>
      }`,
      parentPath
    )
    const errs = bf003Errors(ctx)
    expect(errs).toHaveLength(1)
    expect(errs[0].message).toContain('Label')
    expect(errs[0].message).toContain('./label')
  })

  test('does NOT fire when the imported file has "use client"', () => {
    writeFixture('badge.tsx', `
      "use client"
      export function Badge({ children }: { children?: unknown }) {
        return <span>{children}</span>
      }
    `)
    const parentPath = writeFixture('use-badge.tsx', `
      'use client'
      import { createSignal } from '@barefootjs/client'
      import { Badge } from './badge'

      export function UseBadge() {
        const [count] = createSignal(0)
        return <Badge>{count()}</Badge>
      }
    `)
    const ctx = analyzeComponent(
      `'use client'
      import { createSignal } from '@barefootjs/client'
      import { Badge } from './badge'

      export function UseBadge() {
        const [count] = createSignal(0)
        return <Badge>{count()}</Badge>
      }`,
      parentPath
    )
    expect(bf003Errors(ctx)).toHaveLength(0)
  })

  test('does NOT fire for type-only imports from a non-"use client" file', () => {
    writeFixture('types.ts', `
      export interface Theme { kind: 'light' | 'dark' }
    `)
    const parentPath = writeFixture('typed-form.tsx', `
      'use client'
      import { createSignal } from '@barefootjs/client'
      import type { Theme } from './types'

      export function TypedForm({ theme }: { theme: Theme }) {
        const [v] = createSignal(theme.kind)
        return <div>{v()}</div>
      }
    `)
    const ctx = analyzeComponent(
      `'use client'
      import { createSignal } from '@barefootjs/client'
      import type { Theme } from './types'

      export function TypedForm({ theme }: { theme: Theme }) {
        const [v] = createSignal(theme.kind)
        return <div>{v()}</div>
      }`,
      parentPath
    )
    expect(bf003Errors(ctx)).toHaveLength(0)
  })

  test('does NOT fire for utility-function imports (binding not used as JSX tag)', () => {
    writeFixture('utils.ts', `
      export function cn(...parts: string[]): string { return parts.join(' ') }
    `)
    const parentPath = writeFixture('use-util.tsx', `
      'use client'
      import { createSignal } from '@barefootjs/client'
      import { cn } from './utils'

      export function UseUtil() {
        const [v] = createSignal('a')
        return <div className={cn('base', v())}>x</div>
      }
    `)
    const ctx = analyzeComponent(
      `'use client'
      import { createSignal } from '@barefootjs/client'
      import { cn } from './utils'

      export function UseUtil() {
        const [v] = createSignal('a')
        return <div className={cn('base', v())}>x</div>
      }`,
      parentPath
    )
    expect(bf003Errors(ctx)).toHaveLength(0)
  })

  test('does NOT fire when the parent itself is not "use client"', () => {
    writeFixture('inner.tsx', `
      export function Inner() {
        return <span>inner</span>
      }
    `)
    const parentPath = writeFixture('server-page.tsx', `
      import { Inner } from './inner'

      export function ServerPage() {
        return <div><Inner /></div>
      }
    `)
    const ctx = analyzeComponent(
      `import { Inner } from './inner'

      export function ServerPage() {
        return <div><Inner /></div>
      }`,
      parentPath
    )
    expect(bf003Errors(ctx)).toHaveLength(0)
  })

  test('resolves to /index.tsx when the import points at a directory', () => {
    writeFixture('panel/index.tsx', `
      export function Panel({ children }: { children?: unknown }) {
        return <section>{children}</section>
      }
    `)
    const parentPath = writeFixture('use-panel.tsx', `
      'use client'
      import { createSignal } from '@barefootjs/client'
      import { Panel } from './panel'

      export function UsePanel() {
        const [v] = createSignal('x')
        return <Panel>{v()}</Panel>
      }
    `)
    const ctx = analyzeComponent(
      `'use client'
      import { createSignal } from '@barefootjs/client'
      import { Panel } from './panel'

      export function UsePanel() {
        const [v] = createSignal('x')
        return <Panel>{v()}</Panel>
      }`,
      parentPath
    )
    const errs = bf003Errors(ctx)
    expect(errs).toHaveLength(1)
    expect(errs[0].message).toContain('Panel')
  })

  test('silently skips npm package imports (no relative path)', () => {
    const parentPath = writeFixture('use-pkg.tsx', `
      'use client'
      import { createSignal } from '@barefootjs/client'
      import { Something } from 'some-npm-package'

      export function UsePkg() {
        const [v] = createSignal(0)
        return <Something>{v()}</Something>
      }
    `)
    const ctx = analyzeComponent(
      `'use client'
      import { createSignal } from '@barefootjs/client'
      import { Something } from 'some-npm-package'

      export function UsePkg() {
        const [v] = createSignal(0)
        return <Something>{v()}</Something>
      }`,
      parentPath
    )
    expect(bf003Errors(ctx)).toHaveLength(0)
  })

  test('resolves an explicit-extension relative import (./foo.tsx)', () => {
    writeFixture('explicit-ext.tsx', `
      "use client"
      export function Explicit({ children }: { children?: unknown }) {
        return <span>{children}</span>
      }
    `)
    const parentPath = writeFixture('use-explicit.tsx', `
      'use client'
      import { createSignal } from '@barefootjs/client'
      import { Explicit } from './explicit-ext.tsx'

      export function UseExplicit() {
        const [v] = createSignal(0)
        return <Explicit>{v()}</Explicit>
      }
    `)
    const ctx = analyzeComponent(
      `'use client'
      import { createSignal } from '@barefootjs/client'
      import { Explicit } from './explicit-ext.tsx'

      export function UseExplicit() {
        const [v] = createSignal(0)
        return <Explicit>{v()}</Explicit>
      }`,
      parentPath
    )
    // Source has "use client" — no BF003 expected. The point of this
    // test is that the resolver actually finds explicit-ext.tsx via
    // the as-is branch, rather than probing `.tsx.tsx` / `.tsx.ts`
    // and silently missing (which would also produce 0 errors but
    // for the wrong reason; the negative-case test below pins it).
    expect(bf003Errors(ctx)).toHaveLength(0)
  })

  test('explicit-extension import to a non-"use client" target still fires', () => {
    writeFixture('explicit-server.tsx', `
      export function ExplicitServer({ children }: { children?: unknown }) {
        return <span>{children}</span>
      }
    `)
    const parentPath = writeFixture('use-explicit-server.tsx', `
      'use client'
      import { createSignal } from '@barefootjs/client'
      import { ExplicitServer } from './explicit-server.tsx'

      export function UseExplicitServer() {
        const [v] = createSignal(0)
        return <ExplicitServer>{v()}</ExplicitServer>
      }
    `)
    const ctx = analyzeComponent(
      `'use client'
      import { createSignal } from '@barefootjs/client'
      import { ExplicitServer } from './explicit-server.tsx'

      export function UseExplicitServer() {
        const [v] = createSignal(0)
        return <ExplicitServer>{v()}</ExplicitServer>
      }`,
      parentPath
    )
    expect(bf003Errors(ctx)).toHaveLength(1)
  })

  test('accepts "use client" placed after a value declaration (analyzer semantics)', () => {
    // The analyzer itself treats any ExpressionStatement of `'use client'`
    // as the directive — top-of-file placement is not enforced. BF003
    // must match that semantics or it would fire on files the analyzer
    // would classify as client.
    writeFixture('directive-after-import.tsx', `
      import type { ReactNode } from 'react'
      "use client"
      export function AfterImport({ children }: { children?: ReactNode }) {
        return <span>{children}</span>
      }
    `)
    const parentPath = writeFixture('use-after-import.tsx', `
      'use client'
      import { createSignal } from '@barefootjs/client'
      import { AfterImport } from './directive-after-import'

      export function UseAfterImport() {
        const [v] = createSignal(0)
        return <AfterImport>{v()}</AfterImport>
      }
    `)
    const ctx = analyzeComponent(
      `'use client'
      import { createSignal } from '@barefootjs/client'
      import { AfterImport } from './directive-after-import'

      export function UseAfterImport() {
        const [v] = createSignal(0)
        return <AfterImport>{v()}</AfterImport>
      }`,
      parentPath
    )
    expect(bf003Errors(ctx)).toHaveLength(0)
  })

  test('resolves an extensionless import to a sibling .js file', () => {
    writeFixture('legacy-js.js', `
      "use client"
      export function LegacyJs({ children }) {
        return children
      }
    `)
    const parentPath = writeFixture('use-legacy-js.tsx', `
      'use client'
      import { createSignal } from '@barefootjs/client'
      import { LegacyJs } from './legacy-js'

      export function UseLegacyJs() {
        const [v] = createSignal(0)
        return <LegacyJs>{v()}</LegacyJs>
      }
    `)
    const ctx = analyzeComponent(
      `'use client'
      import { createSignal } from '@barefootjs/client'
      import { LegacyJs } from './legacy-js'

      export function UseLegacyJs() {
        const [v] = createSignal(0)
        return <LegacyJs>{v()}</LegacyJs>
      }`,
      parentPath
    )
    expect(bf003Errors(ctx)).toHaveLength(0)
  })

  test('extensionless import to a non-"use client" .jsx target fires', () => {
    writeFixture('legacy-jsx-server.jsx', `
      export function LegacyJsxServer({ children }) {
        return children
      }
    `)
    const parentPath = writeFixture('use-legacy-jsx-server.tsx', `
      'use client'
      import { createSignal } from '@barefootjs/client'
      import { LegacyJsxServer } from './legacy-jsx-server'

      export function UseLegacyJsxServer() {
        const [v] = createSignal(0)
        return <LegacyJsxServer>{v()}</LegacyJsxServer>
      }
    `)
    const ctx = analyzeComponent(
      `'use client'
      import { createSignal } from '@barefootjs/client'
      import { LegacyJsxServer } from './legacy-jsx-server'

      export function UseLegacyJsxServer() {
        const [v] = createSignal(0)
        return <LegacyJsxServer>{v()}</LegacyJsxServer>
      }`,
      parentPath
    )
    expect(bf003Errors(ctx)).toHaveLength(1)
  })

  test('honors block-comment preamble before "use client"', () => {
    writeFixture('commented.tsx', `
      /**
       * Heavily-documented component.
       * @example <Commented />
       */
      "use client"
      export function Commented() {
        return <span>ok</span>
      }
    `)
    const parentPath = writeFixture('use-commented.tsx', `
      'use client'
      import { createSignal } from '@barefootjs/client'
      import { Commented } from './commented'

      export function UseCommented() {
        const [v] = createSignal(0)
        return <Commented>{v()}</Commented>
      }
    `)
    const ctx = analyzeComponent(
      `'use client'
      import { createSignal } from '@barefootjs/client'
      import { Commented } from './commented'

      export function UseCommented() {
        const [v] = createSignal(0)
        return <Commented>{v()}</Commented>
      }`,
      parentPath
    )
    expect(bf003Errors(ctx)).toHaveLength(0)
  })
})

describe('BF003 — aliased imports, answered from the discovered corpus', () => {
  // A single-file compile cannot resolve `@/…`, so the build tool hands the
  // check every discovered file (`scanComponentFile` rows) and a resolver
  // that says which of them a specifier lands on.
  function row(absPath: string, source: string): ClientImportCorpusRow {
    const scan = scanComponentFile(source, absPath)
    return {
      absPath,
      isClient: scan.isClient,
      exportedComponents: scan.exports,
      hasDefaultExport: scan.hasDefaultExport,
      componentImports: scan.componentImports,
    }
  }
  const LABEL_PATH = '/app/components/ui/label/index.tsx'
  // `@/…` and `@ui/…` both point at `/app`; nothing else resolves.
  const resolveImport: CorpusImportResolver = source => {
    for (const head of ['@/', '@ui/']) {
      if (!source.startsWith(head)) continue
      const tail = source.slice(head.length)
      return tail === 'components/ui/label' || tail === 'components/ui/label/index' ? LABEL_PATH : null
    }
    return null
  }
  const check = (rows: ClientImportCorpusRow[]) => findAliasedClientImportsOfServerComponents(rows, resolveImport)
  const label = row('/app/components/ui/label/index.tsx', `
    export function Label({ children }: { children?: unknown }) {
      return <label>{children}</label>
    }
  `)
  const clientLabel = row('/app/components/ui/label/index.tsx', `
    'use client'
    export function Label({ children }: { children?: unknown }) {
      return <label>{children}</label>
    }
  `)
  const form = (specifier: string, binding = '{ Label }', tag = 'Label') => row('/app/components/form.tsx', `
    'use client'
    import ${binding} from '${specifier}'
    export function Form() {
      return <${tag}>name</${tag}>
    }
  `)

  test('fires for a "use client" file importing a no-directive component through an alias', () => {
    const errors = check([label, form('@/components/ui/label')])
    expect(errors).toHaveLength(1)
    expect(errors[0].code).toBe(ErrorCodes.CLIENT_IMPORTING_SERVER)
    expect(errors[0].severity).toBe('error')
    expect(errors[0].message).toContain("'Label' from '@/components/ui/label'")
    expect(errors[0].loc.file).toBe('/app/components/form.tsx')
    expect(errors[0].suggestion?.message).toContain('ui/label/index.tsx')
  })

  test('follows a scoped alias head and an explicit /index', () => {
    expect(check([label, form('@ui/components/ui/label')])).toHaveLength(1)
    expect(check([label, form('@/components/ui/label/index')])).toHaveLength(1)
  })

  test('reports the local tag name of a renamed import', () => {
    const errors = check([
      label,
      form('@/components/ui/label', '{ Label as FieldLabel }', 'FieldLabel'),
    ])
    expect(errors).toHaveLength(1)
    expect(errors[0].message).toContain("'FieldLabel'")
  })

  test('follows a default import to the default export, whatever the importer calls it', () => {
    const defaultLabel = row('/app/components/ui/label/index.tsx', `
      export default function Label({ children }: { children?: unknown }) {
        return <label>{children}</label>
      }
    `)
    const errors = check([defaultLabel, form('@/components/ui/label', 'Label')])
    expect(errors).toHaveLength(1)
    expect(errors[0].message).toContain("'Label' from '@/components/ui/label'")
    const renamed = check([defaultLabel, form('@/components/ui/label', 'FieldLabel', 'FieldLabel')])
    expect(renamed).toHaveLength(1)
    expect(renamed[0].message).toContain("'FieldLabel' from '@/components/ui/label'")
  })

  test('does not match a default import against a module without a default export', () => {
    expect(check([label, form('@/components/ui/label', 'Label')])).toEqual([])
  })

  test('does not match a named import the resolved module does not export', () => {
    expect(check([label, form('@/components/ui/label', '{ Hint }', 'Hint')])).toEqual([])
  })

  // The resolver is the only evidence of where a specifier points: a file
  // that shares the imported name and the path suffix is not the target.
  test('does not fire for a same-named file the specifier does not resolve to', () => {
    const other = row('/elsewhere/components/ui/label/index.tsx', `
      export function Label() { return <label>other</label> }
    `)
    const toClient: CorpusImportResolver = () => '/app/components/ui/label/index.tsx'
    expect(findAliasedClientImportsOfServerComponents([other, clientLabel, form('@/components/ui/label')], toClient)).toEqual([])
    expect(findAliasedClientImportsOfServerComponents([label, form('@/components/ui/label')], () => null)).toEqual([])
  })

  test('classifies the directive the way the compiler does', () => {
    const strictClient = row('/app/components/ui/label/index.tsx', `
      'use strict'
      'use client'
      export function Label() { return <label>a</label> }
    `)
    expect(strictClient.isClient).toBe(true)
    expect(check([strictClient, form('@/components/ui/label')])).toEqual([])
  })

  test('reports two bindings of one import declaration once', () => {
    const pair = row('/app/components/ui/label/index.tsx', `
      export function Label() { return <label>a</label> }
      export function Hint() { return <small>b</small> }
    `)
    const both = row('/app/components/form.tsx', `
      'use client'
      import { Label, Hint } from '@/components/ui/label'
      export function Form() { return <div><Label /><Hint /></div> }
    `)
    const errors = check([pair, both])
    expect(errors).toHaveLength(1)
    expect(errors[0].message).toContain("'Label', 'Hint'")
  })

  test('does not fire when the target file has "use client"', () => {
    expect(check([clientLabel, form('@/components/ui/label')])).toEqual([])
  })

  test('does not fire when the importer has no directive', () => {
    const page = row('/app/components/page.tsx', `
      import { Label } from '@/components/ui/label'
      export function Page() { return <Label>x</Label> }
    `)
    expect(check([label, page])).toEqual([])
  })

  test('does not fire for a package export that only shares the name', () => {
    expect(check([label, form('some-ui-kit')])).toEqual([])
    expect(check([label, form('@some/ui-kit/forms')])).toEqual([])
  })

  test('does not fire for a type-only import or a binding never used as a tag', () => {
    const typeOnly = row('/app/components/form.tsx', `
      'use client'
      import type { Label } from '@/components/ui/label'
      export function Form(props: { l?: Label }) { return <p>x</p> }
    `)
    const unused = row('/app/components/form.tsx', `
      'use client'
      import { Label } from '@/components/ui/label'
      export function Form() { return <p>{String(Label)}</p> }
    `)
    expect(check([label, typeOnly])).toEqual([])
    expect(check([label, unused])).toEqual([])
  })

  test('leaves relative imports to the per-file check', () => {
    expect(check([label, form('./ui/label')])).toEqual([])
  })
})
