---
"@barefootjs/client": patch
"@barefootjs/go-template": patch
"@barefootjs/erb": patch
"@barefootjs/jinja": patch
"@barefootjs/perl": patch
"@barefootjs/php": patch
"@barefootjs/rust": patch
---

An object-valued `style` in a spread, and in the browser every `style` object, now leaves out the declarations Hono leaves out: an invalid property name, or a value that does not stay inside its own declaration. The other declarations are written as before.
