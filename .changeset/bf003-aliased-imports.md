---
"@barefootjs/jsx": patch
"@barefootjs/vite": patch
---

BF003 now covers aliased imports. A `"use client"` file that imports a component from a file without the directive through an alias (`import { Card } from '@/components/card'`) used to build without an error, and the imported component never hydrated. The `@barefootjs/vite` build now reports BF003 for it, resolving the alias against the component files it discovered. Fix it the same way as a relative import: add `"use client"` to the imported file. `scanComponentFile` returns the new `componentImports` list, and `@barefootjs/jsx` exports `findAliasedClientImportsOfServerComponents` and `isServerComponent`.
