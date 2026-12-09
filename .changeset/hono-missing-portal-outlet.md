---
"@barefootjs/hono": patch
"@barefootjs/cli": patch
---

A Hono layout without `<BfPortals />` no longer loses the content collected for SSR portals (the content of `Select`, `Popover`, `Dialog`, `DropdownMenu` and `<Portal>`). Before, that content was collected and never written, so the page silently lost it. Now `<BfScripts />` (from `@barefootjs/hono/scripts` or `@barefootjs/hono/app`) renders it ahead of the scripts when no `<BfPortals />` has rendered, and logs a warning once per process. The HTML matches a layout that has `<BfPortals />` just before `<BfScripts />`.

To upgrade, add the outlet to your layout, just before `<BfScripts />`:

```tsx
import { BfPortals } from '@barefootjs/hono/portals'

<body>
  {children}
  <BfPortals />
  <BfScripts />
</body>
```

The Hono layouts `bf init` scaffolds now include `<BfPortals />`.
