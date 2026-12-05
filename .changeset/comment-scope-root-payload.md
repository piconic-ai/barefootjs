---
"@barefootjs/client": patch
"@barefootjs/hono": patch
---

A fragment-rooted component that is a hydration root now hydrates when one of its string props contains `|h=`. The runtime looked for that text anywhere in the `<!--bf-scope:…-->` comment and took the root for a slot child; it now reads the scope id, the `h=` / `m=` segment and the props JSON by position.

Hono writes `<` and `>` in that comment's props JSON as `\u003c` / `\u003e`, so a prop value containing `-->` can no longer end the comment and put the rest of the value into the page as markup. A plain data record that has `tag` and `props` keys is no longer dropped from `bf-p` as if it were a JSX node.
