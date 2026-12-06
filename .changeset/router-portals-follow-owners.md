---
"@barefootjs/router": patch
---

A region swap now carries portals with the scopes that own them. A portaled element sits outside its owner's region (at the `<BfPortals />` outlet or under `document.body`), so a soft navigation used to leave the outgoing page's portals in the document and drop the incoming page's: after navigating, a dialog either opened nothing or opened the previous page's panel. The swap now moves the outgoing page's portals out with the old region, so they are disposed with their owners, and imports the incoming page's portals. A portaled child component (which names its owner in `bf-h`) is followed like an explicit `<Portal>` wrapper, and so is ownership through a portal (a scope inside a portal that owns another portal). A scope carried by the region element itself stays, with its portals; a morph-preserved `[data-bf-permanent]` node keeps its live portals, and portals owned by the shell are left alone.

The region diff also counts a region's portals as its content, so a navigation that changes only a server-rendered panel behind an unchanged trigger swaps that region instead of keeping the previous page's panel. Portal ids (`bf-po`, `bf-pi`, `bf-pp`) are ignored by the diff, like scope ids.
