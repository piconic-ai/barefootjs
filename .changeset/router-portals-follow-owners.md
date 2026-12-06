---
"@barefootjs/router": patch
---

A region swap now carries portals with the scopes that own them. A portaled element sits outside its owner's region (at the `<BfPortals />` outlet or under `document.body`), so a soft navigation used to leave the outgoing page's portals in the document and drop the incoming page's: after navigating, a dialog either opened nothing or opened the previous page's panel. The swap now moves the outgoing page's portals out with the old region, so they are disposed with their owners, and imports the incoming page's portals. Ownership through a portal (a scope inside a portal that owns another portal) is followed, a morph-preserved `[data-bf-permanent]` node keeps its live portals, and portals owned by the shell are left alone.
