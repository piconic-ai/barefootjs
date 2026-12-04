---
"@barefootjs/perl": patch
"@barefootjs/jinja": patch
"@barefootjs/erb": patch
"@barefootjs/php": patch
"@barefootjs/rust": patch
"@barefootjs/pebble": patch
---

Resolve every export of a `ui/<name>/index` manifest entry, scoped by its export name.

- `register_components_from_manifest` (Python, Ruby, PHP, Rust) registered such an entry only under its directory name, so a compiled template's `bf.render_child('toggle_group', ...)` for `ui/toggle-group/index` (and any second export of the module) failed with "no renderer registered". Each export in the entry's `components` map is now also registered under the snake_case key compiled templates call, with its own template and `ssrDefaults`, as the Perl runtime and Java `ManifestLoader` already did. An export key wins over another module's directory key whatever order the manifest lists them, and a renderer registered under a key before the bulk registration runs (by the host, or by an earlier registration the first `island` call repeats) is kept.
- A slotless child (a loop row's root) minted its scope id from its template path (`ui/badge/Badge_<suffix>`) or, in Java, from the directory name (`badge_<suffix>`). It is now scoped by its export name (`Badge_<suffix>`), the `<Name>_<suffix>` form every other render path emits; a build whose manifest has no `components` map keeps the template name.
