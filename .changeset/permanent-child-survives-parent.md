---
"@barefootjs/client": patch
---

A `data-bf-permanent` node that is a child component's root now keeps working after a router swap disposes its parent. The router moves the live node into the incoming page and disposes the outgoing content. A child component's effects were owned through its parent, so disposing the parent stopped them, and the node stayed on the page frozen. The blog's "Now playing" bar did this when a post was opened directly and the reader then moved to the next post. A permanent child scope now runs in a root of its own under its parent. When the parent is disposed after the node has moved out of it, that root is detached first.
