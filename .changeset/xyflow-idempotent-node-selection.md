---
"@barefootjs/xyflow": patch
---

`setupNodeSelection` is now idempotent per element: calling it again on an element that is already wired does nothing. Before, each call added another `mousedown` listener, so Shift+click toggled the node's selection twice and Shift-add selection silently did nothing, while a plain click still worked.

**Migrating from versions before 0.43.** `<NodeWrapper>` calls `setupNodeSelection` on its element itself since 0.43. If your app calls `setupNodeSelection` by hand on `<NodeWrapper>` elements (needed before 0.43), remove those calls. They are harmless now, but no longer needed.
