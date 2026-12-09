---
"@barefootjs/perl": patch
"@barefootjs/php": patch
"@barefootjs/erb": patch
"@barefootjs/jinja": patch
"@barefootjs/rust": patch
"@barefootjs/pebble": patch
---

A spread bag key that is not one attribute name is no longer written into the HTML on the Mojolicious, Xslate, Blade, Twig, ERB, Jinja, Rust (minijinja) and Pebble runtimes.

Before, a key such as `x onmouseover=alert(1)` became an attribute of its own, and `a b` or `q"` broke the markup, when a bag (`{...rest}`, a record prop, a signal getter) was built from untrusted input. Now such a key is dropped and the bag's valid keys still render, as in Hono, Go templates and the client runtime. A key is dropped when its attribute name has whitespace, `"`, `'`, `<`, `>`, `/` or `=`, or is empty.
