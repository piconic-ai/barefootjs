---
"@barefootjs/jsx": patch
"@barefootjs/blade": patch
"@barefootjs/erb": patch
"@barefootjs/jinja": patch
"@barefootjs/mojolicious": patch
"@barefootjs/pebble": patch
"@barefootjs/rust": patch
"@barefootjs/twig": patch
"@barefootjs/xslate": patch
---

A value in a template-literal attribute that also holds a ternary between string literals or a `Record` lookup now prints as it does in the same literal without it, and as Hono prints it. An absent optional value prints `undefined` instead of nothing (`/x/` is now `/x/undefined`). On Mojolicious and Xslate, a prop typed `boolean` prints `true` / `false` instead of `1` / `0`, and a required prop typed as an array of strings, numbers or booleans prints its items instead of a memory address; other arrays, untyped values, and props read through a props object not named `props` print there as before when present. Give the prop a default (`{ d = '' }`) to print nothing. Recompile the templates to get the new output.
