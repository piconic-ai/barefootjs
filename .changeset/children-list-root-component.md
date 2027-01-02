---
'@barefootjs/jsx': patch
'@barefootjs/client': patch
'@barefootjs/shared': patch
'@barefootjs/hono': patch
'@barefootjs/blade': patch
'@barefootjs/erb': patch
'@barefootjs/go-template': patch
'@barefootjs/jinja': patch
'@barefootjs/mojolicious': patch
'@barefootjs/pebble': patch
'@barefootjs/rust': patch
'@barefootjs/twig': patch
'@barefootjs/xslate': patch
---

Fix a list passed as `children` to a component: its rows are now found wherever that component renders them, instead of throwing `ReferenceError`, duplicating rows or running a handler for the wrong item.

Such children are now written between `<!--bf-children:<scope>-->` and `<!--bf-/children:<scope>-->`. Update `@barefootjs/client` and your adapter together and rebuild templates and client JS: client JS built by this version does not wire such a list in a template built by an older one.

`render()` now keeps the `bf-scope` comment pair around a component whose root is another component, as server rendering does.
