---
"@barefootjs/perl": patch
"@barefootjs/jinja": patch
"@barefootjs/erb": patch
"@barefootjs/php": patch
"@barefootjs/rust": patch
"@barefootjs/pebble": patch
---

Scope a slotless child registered from a `ui/<name>/index` manifest entry by its export name. `register_components_from_manifest` (Java: `ManifestLoader.loadFromBuildManifest`) minted such a child's scope id from its template path (`ui/badge/Badge_<suffix>`) or, in Java, from the directory name (`badge_<suffix>`). The client hydrates a root by the scope id's prefix, so a `ui` component rendered as a loop row's root never hydrated. The child is now scoped by the export the entry's row renders (`Badge_<suffix>`); a build whose manifest has no `components` map keeps the template name.
