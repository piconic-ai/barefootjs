---
"@barefootjs/client": patch
---

Two lifecycle fixes for `data-bf-permanent` child scopes. A permanent element that was disposed and then put back into the page can be initialized again: disposal now clears its hydration mark, whether the element itself or its parent is disposed first. And when a top-level reconcile runs `init` again on the same permanent element, every root it made is disposed together, so an earlier root's effects no longer keep running after disposal.
