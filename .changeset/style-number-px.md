---
"@barefootjs/client": patch
"@barefootjs/shared": patch
"@barefootjs/go-template": patch
"@barefootjs/erb": patch
"@barefootjs/jinja": patch
"@barefootjs/pebble": patch
"@barefootjs/perl": patch
"@barefootjs/php": patch
"@barefootjs/rust": patch
"@barefootjs/xslate": patch
---

A number in a `style` object now gets `px` in the browser and on every template adapter, as it does on Hono, so `style={{ width: 3 }}` is `width:3px` instead of the invalid `width:3`.

Custom properties (`--*`) and properties that take a plain number (`lineHeight`, `zIndex`, `opacity`, their vendor-prefixed spellings, and the others React treats as unitless) get no unit, and a string is written as it is. Zero is written `0px`, as Hono writes it. An object-valued `style` in a spread also renders as CSS on Pebble instead of `[object Object]`.
