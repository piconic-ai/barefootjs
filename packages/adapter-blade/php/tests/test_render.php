<?php

declare(strict_types=1);

/**
 * Real end-to-end Blade render, modeled on packages/adapter-xslate/t/render.t
 * and the Python port's test_render.py.
 *
 * Writes a `.blade.php` template equivalent to what the `@barefootjs/blade`
 * compile-time adapter emits, then renders it through the runtime +
 * BladeBackend. Exercises scope markers, hydration attrs, text slots via
 * HTML comment markers, autoescaping, `spread_attrs`, and (being the one
 * place a REAL BladeBackend is available) Blade-specific reserved-word
 * mangling end-to-end.
 *
 * Needs `illuminate/view` installed (`composer install`); skips gracefully
 * with a notice (not a failure) when `vendor/autoload.php` is absent, per
 * the design doc.
 *
 * This is the only test file left in this package (the engine-agnostic
 * runtime's test suite moved to `packages/adapter-php/tests`, see #2100) --
 * it requires that package's `_harness.php` directly via a relative path
 * rather than keeping a local copy or a single-file `run.php` here, and
 * still runs standalone via `php test_render.php` (`bf_finish()` prints +
 * `exit()`s when `BF_RUNNER` is undefined, which it is here).
 */

require_once __DIR__ . '/../../../adapter-php/tests/_harness.php';
bf_require_runtime();
bf_reset();

$vendorAutoload = __DIR__ . '/../vendor/autoload.php';
if (!is_file($vendorAutoload)) {
    bf_skip_file('illuminate/view not installed -- run `composer install --working-dir=' . dirname(__DIR__) . '` to enable this test');
    return bf_finish();
}
require_once $vendorAutoload;

use Barefoot\BarefootJS;
use Barefoot\BladeBackend;

$tmpDir = sys_get_temp_dir() . '/barefoot-blade-render-test-' . bin2hex(random_bytes(6));
mkdir($tmpDir, 0777, true);
register_shutdown_function(function () use ($tmpDir) {
    foreach (glob($tmpDir . '/*') ?: [] as $f) {
        @unlink($f);
    }
    @rmdir($tmpDir);
});

// Blade idiom note: helpers that return already-safe HTML syntax but are NOT
// wrapped by the backend's `mark_raw` (`scope_attr`, `hydration_attrs`,
// `text_start`, `text_end`, `comment`, `scope_comment`) need the explicit
// `{!! ... !!}` raw-echo form at the call site -- the Blade-syntax
// equivalent of Twig's `| raw` filter / Kolon's `| mark_raw` pipe.
// `spread_attrs` already returns an `Illuminate\Support\HtmlString` value
// (via `backend.mark_raw`), which `Illuminate\Support\e()` passes through
// unescaped when handed to plain `{{ }}` (the `Htmlable` fast path), so it
// needs no `{!! !!}`.
$widgetTemplate = '<div bf-s="{{ $bf->scope_attr() }}" {!! $bf->hydration_attrs() !!}>'
    . "count: {!! \$bf->text_start('s0') !!}{{ \$count }}{!! \$bf->text_end() !!} "
    . '<span {{ $bf->spread_attrs($attrs) }}>{{ $label }}</span>'
    . '</div>';

file_put_contents($tmpDir . '/widget.blade.php', $widgetTemplate);

$backend = new BladeBackend(['paths' => [$tmpDir]]);
$bf = new BarefootJS(null, ['backend' => $backend]);
$bf->_scope_id('Widget_test');

$vars = ['count' => 7, 'label' => '<x>', 'attrs' => ['id' => 'n', 'class' => 'c']];

bf_test('scope and hydration markers', function () use ($backend, $bf, $vars) {
    $out = $backend->render_named('widget', $bf, $vars);
    bf_assert(str_contains($out, 'bf-s="Widget_test" bf-r=""'), "got: {$out}");
});

bf_test('reactive text slot with comment markers', function () use ($backend, $bf, $vars) {
    $out = $backend->render_named('widget', $bf, $vars);
    bf_assert(str_contains($out, 'count: <!--bf:s0-->7<!--/-->'), "got: {$out}");
});

bf_test('plain interpolation is autoescaped', function () use ($backend, $bf, $vars) {
    $out = $backend->render_named('widget', $bf, $vars);
    bf_assert(str_contains($out, '&lt;x&gt;'), "got: {$out}");
});

bf_test('spread_attrs renders raw with sorted keys', function () use ($backend, $bf, $vars) {
    $out = $backend->render_named('widget', $bf, $vars);
    bf_assert(str_contains($out, '<span class="c" id="n">'), "got: {$out}");
});

// Fragment-rooted scope comment pair (#2289): `renderFragment`'s Blade
// output shape -- begin marker, children, end marker -- rendered through
// real Blade so the `{!! ... !!}` raw-echo form is exercised, not just the
// underlying PHP methods (see the runtime-level pin in
// packages/adapter-php/tests/test_scope_comment.php).
file_put_contents($tmpDir . '/frag.blade.php', '{!! $bf->scope_comment() !!}<span>A</span><span>{{ $count }}</span>{!! $bf->scope_comment_end() !!}');

bf_test('fragment scope: begin/end markers pair with the same scope id', function () use ($backend, $tmpDir) {
    $fragBf = new BarefootJS(null, ['backend' => $backend]);
    $fragBf->_scope_id('FragmentDemo_test');
    $out = $backend->render_named('frag', $fragBf, ['count' => 3]);
    bf_assert(str_starts_with($out, '<!--bf-scope:FragmentDemo_test-->'), "expected leading begin marker, got: {$out}");
    bf_assert(str_ends_with($out, '<!--bf-/scope:FragmentDemo_test-->'), "expected trailing end marker, got: {$out}");
});

bf_test('backend unit operations', function () use ($backend) {
    bf_assert_eq($backend->materialize('plain'), 'plain');
    bf_assert_eq($backend->materialize(fn () => 'lazy'), 'lazy');
    $encoded = $backend->encode_json(['b' => 2, 'a' => 1]);
    bf_assert_eq($encoded, '{"a":1,"b":2}'); // canonical (sorted) key order
});

bf_test('render_named mangles reserved-word props', function () use ($backend, $bf, $tmpDir) {
    file_put_contents($tmpDir . '/kw.blade.php', '{{ $__bf_bf }}-{{ $__bf_this }}');
    $out = $backend->render_named('kw', $bf, ['bf' => 'X', 'this' => 'Y']);
    bf_assert_eq($out, 'X-Y');
});

bf_test('render_child end-to-end (parent -> renderer -> render_named)', function () use ($backend, $bf, $tmpDir) {
    file_put_contents($tmpDir . '/parent.blade.php', "parent:{!! \$bf->render_child('child', 'bf', 'c1', 'label', 'hi') !!}");
    file_put_contents($tmpDir . '/child.blade.php', '[{{ $__bf_bf }}:{{ $label }}]');

    $childRenderer = function ($props, $caller) use ($backend) {
        $childBf = new BarefootJS(null, ['backend' => $backend]);
        return $backend->render_named('child', $childBf, $props);
    };
    $bf->register_child_renderer('child', $childRenderer);
    $out = $backend->render_named('parent', $bf, []);
    bf_assert_eq($out, 'parent:[c1:hi]');
});

bf_test('render_child mangles reserved-word props via backend->ident (Blade-specific)', function () use ($backend, $bf) {
    // `BarefootJS::render_child` (packages/adapter-php) delegates key
    // mangling to the backend's `ident()` rather than hard-coding Blade's
    // reserved-word set. This probes that delegation directly (a renderer
    // that reads its raw `$props`, not routed back through
    // `render_named`'s OWN mangling pass) so the contract is verified in
    // isolation, not just as an accidental side effect of `render_named`
    // mangling everything a second time. Uses `bf` and `this`, the
    // Blade-specific reserved words (naming.php's BLADE_RESERVED_WORDS,
    // frozen per the design doc) -- Blade templates bind raw PHP variables
    // via `extract()`, so Twig/Jinja keywords like `for`/`class` are NOT
    // reserved here; instead the render-time PHP scope itself (`$bf`, and
    // PHP's own `$this` restriction) is what a prop name must avoid.
    $seen = [];
    $bf->register_child_renderer('probe', function ($props, $caller) use (&$seen) {
        $seen['props'] = $props;
        return 'ok';
    });
    $bf->render_child('probe', 'bf', 'x', 'this', 'y');
    bf_assert_eq($seen['props']['__bf_bf'], 'x');
    bf_assert_eq($seen['props']['__bf_this'], 'y');
    bf_assert(!array_key_exists('bf', $seen['props']), 'expected the raw "bf" key to be gone after mangling');
});

// Custom-escaper sanity check (design doc §2): plain `{{ }}` interpolation
// uses Blade's OWN default `e()` escaper (named entities), while the
// runtime's mark_raw-wrapped helpers (spread_attrs) use numeric entities.
// Both are exercised here on a `"` and a `'`.
bf_test('autoescape vs. spread_attrs escaping on quote characters', function () use ($tmpDir) {
    file_put_contents($tmpDir . '/quotes.blade.php', '{{ $raw }} | <span {{ $bf->spread_attrs($attrs) }}></span>');
    $backend2 = new BladeBackend(['paths' => [$tmpDir]]);
    $bf2 = new BarefootJS(null, ['backend' => $backend2]);
    $out = $backend2->render_named('quotes', $bf2, ['raw' => "he said \"hi\" & 'bye'", 'attrs' => ['title' => "quote\" and 'apos'"]]);
    // Blade's default `e()` escaper: &quot;/&#039; (htmlspecialchars,
    // ENT_QUOTES); the runtime's own spread_attrs escaper: &#34;/&#39;
    // (numeric, both sides).
    bf_assert(str_contains($out, '&amp;'), "expected an escaped '&' in: {$out}");
    bf_assert(str_contains($out, 'title="quote&#34; and &#39;apos&#39;"'), "expected numeric-entity escaping from spread_attrs in: {$out}");
});

// `bf.island(name, props)` from a host template the app owns (partial
// adoption): two instances of one component, each its own hydration root,
// the returned HtmlString left unescaped by Blade's `{{ }}`, and one
// `bf.scripts()` collecting the script once. The component template mirrors
// what `@barefootjs/blade` emits for `LikeButton({ id, initial })`.
file_put_contents($tmpDir . '/LikeButton.blade.php',
    "@php(\$bf->client_root('LikeButton'))@php(\$bf->register_script('/client/LikeButton.js'))\n"
    . "@php(\$likes = \$initial)\n"
    . '<button bf-s="{{ $bf->scope_attr() }}" {!! $bf->hydration_attrs() !!} {!! $bf->props_attr() !!}>'
    . "@if (\$liked){{ \$bf->string('♥') }}@else{{ \$bf->string('♡') }}@endif {{ \$bf->string(\$likes) }}</button>\n");
file_put_contents($tmpDir . '/islands.blade.php',
    "@foreach (\$entries as \$e)<li>{{ \$e['title'] }} {{ \$bf->island('LikeButton', ['id' => \$e['id'], 'initial' => \$e['likes']]) }}</li>\n@endforeach"
    . '{!! $bf->scripts() !!}');
$islandManifest = json_decode(json_encode(['LikeButton' => [
    'markedTemplate' => 'LikeButton.blade.php',
    'components' => ['LikeButton' => [
        'markedTemplate' => 'LikeButton.blade.php',
        'ssrDefaults' => ['id' => ['propName' => 'id'], 'initial' => ['propName' => 'initial'], 'liked' => ['value' => false]],
    ]],
]]));

bf_test('island: instances, bf-p, raw output, scripts once', function () use ($backend, $islandManifest) {
    $root = new BarefootJS(null, ['backend' => $backend, 'manifest' => $islandManifest]);
    $out = $backend->render_named('islands', $root, ['entries' => [
        ['id' => 1, 'title' => '<A>', 'likes' => 12], ['id' => 2, 'title' => 'B', 'likes' => 3],
    ]]);
    preg_match_all('/bf-s="([^"]+)"/', $out, $m);
    bf_assert_eq(count(array_unique($m[1])), 2, 'distinct scope ids');
    $expected = array_map(fn (int $k) => \Barefoot\ScopeId::id('LikeButton', ['kind' => 'root', 'unit' => \Barefoot\ScopeId::DOCUMENT_UNIT, 'path' => ''], $k), [0, 1]);
    bf_assert_eq(array_values(array_unique($m[1])), $expected, 'host-placed roots: empty call path, k in render order');
    bf_assert(preg_match('/<li>&lt;A&gt; <button bf-s="LikeButton_[0-9a-z]{6}" bf-r=""  bf-p=\'\{&#34;id&#34;:1,&#34;initial&#34;:12\}\'>♡ 12<\/button><\/li>/', $out) === 1, "got: {$out}");
    bf_assert(str_contains($out, "bf-p='{&#34;id&#34;:2,&#34;initial&#34;:3}'>♡ 3</button>"), "got: {$out}");
    bf_assert_eq(substr_count($out, '<script type="module" src="/client/LikeButton.js"></script>'), 1, 'script once');
});

bf_test('island: unknown component throws', function () use ($backend, $islandManifest) {
    $root = new BarefootJS(null, ['backend' => $backend, 'manifest' => $islandManifest]);
    try {
        $root->island('Nope');
        bf_assert(false, 'expected an exception');
    } catch (\InvalidArgumentException $e) {
        bf_assert(str_contains($e->getMessage(), 'island "Nope" is not a component in the build manifest'), $e->getMessage());
    }
});

// Components that share the island's source file (`Panel.tsx` exports
// `Panel` and `PanelItem`) render as its children without hand-registering;
// a renderer the request already holds under that name is kept.
file_put_contents($tmpDir . '/Panel.blade.php', "@php(\$bf->client_root('Panel'))<div bf-s=\"{{ \$bf->scope_attr() }}\">{!! \$bf->render_child('panel_item', ['label' => 'a']) !!}</div>\n");
file_put_contents($tmpDir . '/Wrapper.blade.php', "@php(\$bf->client_root('Wrapper'))<p bf-s=\"{{ \$bf->scope_attr() }}\">{!! \$bf->render_child('panel_item', ['label' => 'b']) !!}</p>\n");
file_put_contents($tmpDir . '/PanelItem.blade.php', "@php(\$bf->client_root('PanelItem'))<i bf-s=\"{{ \$bf->scope_attr() }}\">{{ \$label }}:{{ \$on ? 'on' : 'off' }}</i>\n");
$panelManifest = json_decode(json_encode(['Panel' => [
    'markedTemplate' => 'PanelItem.blade.php',
    'components' => [
        'PanelItem' => ['markedTemplate' => 'PanelItem.blade.php', 'ssrDefaults' => ['on' => ['propName' => 'defaultOn', 'value' => false]]],
        'Panel' => ['markedTemplate' => 'Panel.blade.php'],
    ],
], 'Wrapper' => ['markedTemplate' => 'Wrapper.blade.php'], 'Shelf' => ['markedTemplate' => 'Shelf.blade.php'],
'widgets/Chip' => ['markedTemplate' => 'widgets/Chip.blade.php', 'components' => ['Chip' => ['markedTemplate' => 'widgets/Chip.blade.php']]]]));
file_put_contents($tmpDir . '/Shelf.blade.php', "@php(\$bf->client_root('Shelf'))<p bf-s=\"{{ \$bf->scope_attr() }}\">{!! \$bf->render_child('chip', []) !!}</p>\n");
@mkdir($tmpDir . '/widgets');
file_put_contents($tmpDir . '/widgets/Chip.blade.php', "@php(\$bf->client_root('Chip'))<b bf-s=\"{{ \$bf->scope_attr() }}\">c</b>\n");

bf_test('island: manifest components become child renderers', function () use ($backend, $panelManifest) {
    $root = new BarefootJS(null, ['backend' => $backend, 'manifest' => $panelManifest]);
    $out = (string) $root->island('Panel');
    bf_assert(preg_match('/^<div bf-s="Panel_[0-9a-z]{6}"><i bf-s="PanelItem_[0-9a-z]{6}">a:off<\\/i><\\/div>$/', $out) === 1, $out);
    $wrapped = (string) $root->island('Wrapper');
    bf_assert(preg_match('/^<p bf-s="Wrapper_[0-9a-z]{6}"><i bf-s="PanelItem_[0-9a-z]{6}">b:off<\\/i><\\/p>$/', $wrapped) === 1, "a child imported from another source file: {$wrapped}");
    // A slotless child built under a subdirectory loads `widgets/Chip` but is
    // scoped by its export name, the prefix the client hydrates by.
    $shelf = (string) $root->island('Shelf');
    bf_assert(preg_match('/^<p bf-s="Shelf_[0-9a-z]{6}"><b bf-s="Chip_[0-9a-z]{6}">c<\\/b><\\/p>$/', $shelf) === 1, "a subdirectory child: {$shelf}");

    $kept = new BarefootJS(null, ['backend' => $backend, 'manifest' => $panelManifest]);
    $kept->register_child_renderer('panel_item', fn ($props, $caller = null) => 'kept');
    bf_assert(str_ends_with((string) $kept->island('Panel'), '>kept</div>'), 'kept renderer');
});

return bf_finish();
