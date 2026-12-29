---
"@barefootjs/go-template": patch
"@barefootjs/jinja": patch
"@barefootjs/erb": patch
"@barefootjs/perl": patch
"@barefootjs/php": patch
"@barefootjs/rust": patch
"@barefootjs/pebble": patch
"@barefootjs/mojolicious": patch
"@barefootjs/xslate": patch
"@barefootjs/twig": patch
"@barefootjs/blade": patch
---

Server-rendered `toFixed()` now shows the same digits as JavaScript. Some values just below a midpoint were rounded up (`(0.015).toFixed(2)` rendered "0.02", JavaScript says "0.01"), negative midpoints rounded the wrong way (`(-2.5).toFixed(0)` rendered "-2", not "-3"), and a negative value rounding to zero lost its sign.
