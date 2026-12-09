---
"@barefootjs/xyflow": patch
---

`setupNodeSelection` is now idempotent per element: calling it again on an element that is already wired adds no second listener, and the shared listener stays until every calling owner is cleaned up. Before, each call added another `mousedown` listener, so Shift+click toggled the node's selection twice and Shift-add selection silently did nothing, while a plain click still worked.

**Migrating.** The registry `<NodeWrapper>` calls `setupNodeSelection` on its element itself; copies of the component added before that change (`@barefootjs/xyflow` 0.39.3) do not. If your copy of `<NodeWrapper>` calls `setupNodeSelection`, remove any manual `setupNodeSelection` calls your app makes on its elements. They are harmless now, but no longer needed.
