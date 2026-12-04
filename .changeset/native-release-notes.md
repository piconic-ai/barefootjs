---
"@barefootjs/perl": patch
"@barefootjs/mojolicious": patch
"@barefootjs/xslate": patch
"@barefootjs/erb": patch
"@barefootjs/jinja": patch
"@barefootjs/twig": patch
"@barefootjs/blade": patch
---

The packages on native registries now ship their release notes, taken from the package's `CHANGELOG.md` that the release PR writes. The CPAN dists (`BarefootJS`, `Mojolicious::Plugin::BarefootJS`, `BarefootJS::Backend::Xslate`) fill each `Changes` entry from it, and every earlier release that shipped with an empty entry is backfilled. The `barefoot_js` gem includes `CHANGELOG.md` and links it as `changelog_uri`, the `barefootjs` PyPI project links it as `Changelog`, and the `barefootjs/twig` and `barefootjs/blade` Packagist mirrors carry it (`barefootjs/php` already did).
