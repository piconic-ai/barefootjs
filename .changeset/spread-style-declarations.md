---
"@barefootjs/client": patch
"@barefootjs/go-template": patch
"@barefootjs/erb": patch
"@barefootjs/jinja": patch
"@barefootjs/perl": patch
"@barefootjs/php": patch
"@barefootjs/rust": patch
---

An object-valued `style` in a spread, and in the browser every `style` object, now applies the same property-name and string-value checks as Hono, leaving out the declarations those checks reject. The other declarations are written as before. This is parity with Hono, not a general guarantee for untrusted CSS values.
