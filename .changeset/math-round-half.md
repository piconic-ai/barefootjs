---
"@barefootjs/go-template": patch
"@barefootjs/erb": patch
"@barefootjs/jinja": patch
"@barefootjs/perl": patch
"@barefootjs/php": patch
"@barefootjs/rust": patch
"@barefootjs/pebble": patch
---

`Math.round` now matches JavaScript on the template adapters. Go rounded a negative half away from zero (`Math.round(-2.5)` rendered `-3`, now `-2`). Every runtime now rounds `0.49999999999999994` down and leaves odd integers above 2^52 unchanged, and the Perl, Ruby, Python, PHP, Java and Rust runtimes keep the sign of a zero result, so `1 / Math.round(-0.4)` renders `-Infinity`.
