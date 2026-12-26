---
"@barefootjs/jinja": patch
"@barefootjs/twig": patch
"@barefootjs/blade": patch
"@barefootjs/mojolicious": patch
"@barefootjs/xslate": patch
"@barefootjs/rust": patch
"@barefootjs/pebble": patch
"@barefootjs/perl": patch
"@barefootjs/php": patch
---

Attribute values are now escaped consistently, including JSX a component receives as a prop or as `children` and then uses in an attribute.

Rebuild your templates and update the runtime in the same step: compiled templates call a new runtime helper, `attr_value`. JSX rendered as element content is unchanged. On Twig, Blade and Pebble, a template literal or `+` over received JSX now reads its HTML, where it printed `[object Object]` or stopped the render.
