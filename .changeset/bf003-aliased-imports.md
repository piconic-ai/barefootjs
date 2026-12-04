---
"@barefootjs/jsx": patch
"@barefootjs/vite": patch
---

BF003 now covers aliased imports. A `"use client"` file that imports a component from a file without the directive through an alias (`import { Card } from '@/components/card'`) used to build without an error, and the imported component never hydrated. The `@barefootjs/vite` build now reports BF003 for it. It resolves the alias with Vite's `resolve.alias` and the project `tsconfig.json`'s `paths`, and reports only when that resolution lands on a discovered component file (for a path without an extension, the file Vite's `resolve.extensions` order selects); an alias neither defines is not checked. Fix it the same way as a relative import: add `"use client"` to the imported file.

Vite discovery now classifies a file as a client component by the compiler's rule (a top-level `'use client'` statement), so a file whose `'use client'` follows another directive such as `'use strict'` gets its client bundle.

`scanComponentFile` returns the new `componentImports`, `isClient` and `hasDefaultExport` fields, and `@barefootjs/jsx` exports `findAliasedClientImportsOfServerComponents`, `CorpusImportResolver` and `isServerComponent`.
