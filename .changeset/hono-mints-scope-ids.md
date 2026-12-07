---
"@barefootjs/hono": minor
"@barefootjs/shared": patch
"@barefootjs/router": patch
"@barefootjs/jsx": patch
---

Hono renders no longer put a random suffix in a component's `bf-s`. A compiled component names itself with the new `bfScope` (`@barefootjs/hono/scope-ids`), which mints `Name_<6 base36>` from where the instance renders (spec/scope-ids.md): the same page renders to the same ids on every request, whichever async boundary settles first. An id carries a unit tag (`.region`, `~permanent-key`) when the instance renders inside a `<Region>` or a `data-bf-permanent` element, and an `:n` tag when it renders inside an async component or `BfAsync`. An id a host passes in (`__instanceId`) is used only when it belongs to the instance's own unit. Ids are random only for a compiled component stringified outside every render entry (`renderToHtml`, `renderToStream`, a `jsxRenderer` request). `@barefootjs/shared` exports `BF_PERMANENT` and `permanentKeyOf` (the router and the Hono runtime read a permanent node's key the same way), and `@barefootjs/jsx` exports `containsComponentCall`.
