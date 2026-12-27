---
"@barefootjs/shared": patch
"@barefootjs/jsx": patch
"@barefootjs/blade": patch
"@barefootjs/erb": patch
"@barefootjs/go-template": patch
"@barefootjs/jinja": patch
"@barefootjs/mojolicious": patch
"@barefootjs/pebble": patch
"@barefootjs/minijinja": patch
"@barefootjs/twig": patch
"@barefootjs/xslate": patch
---

An attribute written without a value (`<div data-active>`, `<p draggable>`) now renders `="true"` on every template adapter and in client-side rendering, as the Hono reference does. Names in the reference's boolean attribute set (`disabled`, `hidden`, …) still render as the name alone.

This changes browser behaviour to match the reference: a bare `popover` or `alt` now gets the value `"true"`. Write `popover="auto"` or `alt=""` to keep the previous behaviour. Go still renders a bare `<script type>` by name.
