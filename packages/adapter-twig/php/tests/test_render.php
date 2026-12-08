<?php

declare(strict_types=1);

/**
 * Real end-to-end Twig render, modeled on packages/adapter-xslate/t/render.t
 * and the Python port's test_render.py.
 *
 * Writes a `.twig` template equivalent to what the `@barefootjs/twig`
 * compile-time adapter emits, then renders it through the runtime +
 * TwigBackend. Exercises scope markers, hydration attrs, text slots via
 * HTML comment markers, autoescaping, `spread_attrs`, and (being the one
 * place a REAL TwigBackend is available) Twig-specific reserved-word
 * mangling end-to-end.
 *
 * Needs `twig/twig` installed (`composer install`); skips gracefully with a
 * notice (not a failure) when `vendor/autoload.php` is absent, per the
 * design doc.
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

// BF_TWIG_AUTOLOAD points at another install's autoloader (CI runs this file
// against the lowest Twig `composer.json` allows, as well as the locked one).
$vendorAutoload = getenv('BF_TWIG_AUTOLOAD') ?: __DIR__ . '/../vendor/autoload.php';
if (!is_file($vendorAutoload)) {
    bf_skip_file('twig/twig not installed -- run `composer install --working-dir=' . dirname(__DIR__) . '` to enable this test');
    return bf_finish();
}
require_once $vendorAutoload;

use Barefoot\BarefootJS;
use Barefoot\TwigBackend;

$tmpDir = sys_get_temp_dir() . '/barefoot-twig-render-test-' . bin2hex(random_bytes(6));
mkdir($tmpDir, 0777, true);
register_shutdown_function(function () use ($tmpDir) {
    foreach (glob($tmpDir . '/*') ?: [] as $f) {
        @unlink($f);
    }
    @rmdir($tmpDir);
});

// Twig idiom note: helpers that return already-safe HTML syntax but are NOT
// wrapped by the backend's `mark_raw` (`scope_attr`, `hydration_attrs`,
// `text_start`, `text_end`, `comment`, `scope_comment`) need an explicit
// `| raw` filter at the call site -- the Twig-syntax equivalent of Kolon's
// `| mark_raw` pipe / Jinja's `| safe`. `spread_attrs` already returns a
// `Twig\Markup` value (via `backend.mark_raw`), so it needs no filter.
$widgetTemplate = '<div bf-s="{{ bf.scope_attr() }}" {{ bf.hydration_attrs() | raw }}>'
    . "count: {{ bf.text_start('s0') | raw }}{{ count }}{{ bf.text_end() | raw }} "
    . '<span {{ bf.spread_attrs(attrs) }}>{{ label }}</span>'
    . '</div>';

file_put_contents($tmpDir . '/widget.twig', $widgetTemplate);

$backend = new TwigBackend(['paths' => [$tmpDir]]);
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

// Fragment-rooted scope comment pair (#2289): `renderFragment`'s Twig
// output shape -- begin marker, children, end marker -- rendered through
// real Twig so the `| raw` filter chain is exercised, not just the
// underlying PHP methods (see the runtime-level pin in
// packages/adapter-php/tests/test_scope_comment.php).
file_put_contents($tmpDir . '/frag.twig', '{{ bf.scope_comment() | raw }}<span>A</span><span>{{ count }}</span>{{ bf.scope_comment_end() | raw }}');

bf_test('fragment scope: begin/end markers pair with the same scope id', function () use ($backend, $tmpDir) {
    $fragBf = new BarefootJS(null, ['backend' => $backend]);
    $fragBf->_scope_id('FragmentDemo_test');
    $out = $backend->render_named('frag', $fragBf, ['count' => 3]);
    bf_assert(str_starts_with($out, '<!--bf-scope:FragmentDemo_test-->'), "expected leading begin marker, got: {$out}");
    bf_assert(str_ends_with($out, '<!--bf-/scope:FragmentDemo_test-->'), "expected trailing end marker, got: {$out}");
});

// Value-position JS `||` / `&&` (#3824), spelled as the adapter emits them:
// `(l)|bf_js_or((__bf_lazy) => r)`. They must parse on the lowest Twig
// `composer.json` allows (an arrow is a method argument only since 3.15, a
// filter argument before that), keep the operand JS yields, and leave `r`
// unevaluated when JS skips it.
bf_test('bf_js_or / bf_js_and filters: operand values, short circuit, chains', function () use ($tmpDir) {
    $or = fn(string $l, string $r): string => "(({$l})|bf_js_or((__bf_lazy) => {$r}))";
    $and = fn(string $l, string $r): string => "(({$l})|bf_js_and((__bf_lazy) => {$r}))";
    $chain = 'zero';
    foreach (['empty', 'nil', 'zero', 'empty', 'nil', 'zero', 'empty', 'nil', 'zero', 'empty', 'nil', 'zero', 'empty', 'nil', 's'] as $next) {
        $chain = $or($chain, $next);
    }
    $cases = [
        'or_skips_falsy' => [$or('zero', 's'), 's'],
        'or_keeps_truthy' => [$or('s', 'nil.k'), 's'],
        'and_keeps_falsy' => [$and('zero', 'nil.k'), '0'],
        'and_takes_right' => [$and('s', 't'), 't'],
        'mixed' => [$or($and('zero', 's'), $and('t', 's')), 's'],
        'chain16' => [$chain, 's'],
    ];
    $backend = new TwigBackend(['paths' => [$tmpDir], 'environment_options' => ['strict_variables' => true]]);
    foreach ($cases as $name => [$expr, $want]) {
        file_put_contents("{$tmpDir}/logical_{$name}.twig", "{{ {$expr} }}");
        $got = $backend->env()->render("logical_{$name}.twig", ['zero' => 0, 'empty' => '', 'nil' => null, 's' => 's', 't' => 't']);
        bf_assert($got === $want, "{$name}: expected '{$want}', got '{$got}'");
    }
});

// A JS `l ?? r` whose left operand Twig's `??` rejects (a nested `??`, a
// conditional; #3839), spelled as the adapter emits it:
// `(l)|bf_js_nullish((__bf_lazy) => r)`. Only null falls through; `0`, `''`
// and `false` are kept, and `r` is left unevaluated when `l` is kept.
bf_test('bf_js_nullish filter: operand values, short circuit, chains', function () use ($tmpDir) {
    $nullish = fn(string $l, string $r): string => "(({$l})|bf_js_nullish((__bf_lazy) => {$r}))";
    $chain = '(nil ?? nil)';
    foreach (['nil', 'nil', 'nil', 'nil', 'nil', 'nil', 'nil', 'nil', 'nil', 'nil', 'nil', 'nil', 'nil', 's'] as $next) {
        $chain = $nullish($chain, $next);
    }
    $cases = [
        'keeps_zero' => [$nullish('(nil ?? zero)', 's'), '0'],
        'keeps_empty' => [$nullish('(nil ?? empty)', 's'), ''],
        'keeps_false' => [$nullish('(no ? no : no)', 's') . ' ? "t" : "f"', 'f'],
        'falls_through' => [$nullish('(nil ?? nil)', 's'), 's'],
        'short_circuit' => [$nullish('(nil ?? s)', 'nil.k'), 's'],
        'chain16' => [$chain, 's'],
    ];
    $backend = new TwigBackend(['paths' => [$tmpDir], 'environment_options' => ['strict_variables' => true]]);
    foreach ($cases as $name => [$expr, $want]) {
        file_put_contents("{$tmpDir}/nullish_{$name}.twig", "{{ {$expr} }}");
        $got = $backend->env()->render("nullish_{$name}.twig", ['zero' => 0, 'empty' => '', 'no' => false, 'nil' => null, 's' => 's']);
        bf_assert($got === $want, "{$name}: expected '{$want}', got '{$got}'");
    }
});

bf_test('backend unit operations', function () use ($backend) {
    bf_assert_eq($backend->materialize('plain'), 'plain');
    bf_assert_eq($backend->materialize(fn () => 'lazy'), 'lazy');
    $encoded = $backend->encode_json(['b' => 2, 'a' => 1]);
    bf_assert_eq($encoded, '{"a":1,"b":2}'); // canonical (sorted) key order
});

bf_test('render_named mangles reserved-word props', function () use ($backend, $bf, $tmpDir) {
    file_put_contents($tmpDir . '/kw.twig', '{{ for_ }}-{{ if_ }}');
    $out = $backend->render_named('kw', $bf, ['for' => 'X', 'if' => 'Y']);
    bf_assert_eq($out, 'X-Y');
});

bf_test('render_child end-to-end (parent -> renderer -> render_named)', function () use ($backend, $bf, $tmpDir) {
    file_put_contents($tmpDir . '/parent.twig', "parent:{{ bf.render_child('child', 'for', 'c1', 'label', 'hi') }}");
    file_put_contents($tmpDir . '/child.twig', '[{{ for_ }}:{{ label }}]');

    $childRenderer = function ($props, $caller) use ($backend) {
        $childBf = new BarefootJS(null, ['backend' => $backend]);
        return $backend->render_named('child', $childBf, $props);
    };
    $bf->register_child_renderer('child', $childRenderer);
    $out = $backend->render_named('parent', $bf, []);
    bf_assert_eq($out, 'parent:[c1:hi]');
});

bf_test('render_child mangles reserved-word props via backend->ident (Twig-specific)', function () use ($backend, $bf) {
    // `BarefootJS::render_child` (packages/adapter-php) delegates key
    // mangling to the backend's `ident()` rather than hard-coding Twig's
    // reserved-word set. This probes that delegation directly (a renderer
    // that reads its raw `$props`, not routed back through
    // `render_named`'s OWN mangling pass) so the contract is verified in
    // isolation, not just as an accidental side effect of `render_named`
    // mangling everything a second time. Uses `for`, the Twig-specific
    // reserved word (naming.php's TWIG_RESERVED_WORDS, frozen per the
    // design doc) -- differs from Jinja/Python's set (`class` is Python-
    // reserved but not Twig-reserved, and vice versa for `for`).
    $seen = [];
    $bf->register_child_renderer('probe', function ($props, $caller) use (&$seen) {
        $seen['props'] = $props;
        return 'ok';
    });
    $bf->render_child('probe', 'for', 'x', 'id', 'y');
    bf_assert_eq($seen['props']['for_'], 'x');
    bf_assert_eq($seen['props']['id'], 'y');
    bf_assert(!array_key_exists('for', $seen['props']), 'expected the raw "for" key to be gone after mangling');
});

// Custom-escaper sanity check (design doc §2): plain `{{ }}` interpolation
// uses Twig's OWN default 'html' escaper (named entities), while the
// runtime's mark_raw-wrapped helpers (spread_attrs) use numeric entities.
// Both are exercised here on a `"` and a `'`.
bf_test('autoescape vs. spread_attrs escaping on quote characters', function () use ($tmpDir) {
    file_put_contents($tmpDir . '/quotes.twig', '{{ raw }} | <span {{ bf.spread_attrs(attrs) }}></span>');
    $backend2 = new TwigBackend(['paths' => [$tmpDir]]);
    $bf2 = new BarefootJS(null, ['backend' => $backend2]);
    $out = $backend2->render_named('quotes', $bf2, ['raw' => "he said \"hi\" & 'bye'", 'attrs' => ['title' => "quote\" and 'apos'"]]);
    // Twig's default autoescaper: &#34;/&#039; (or &quot;); the runtime's
    // own spread_attrs escaper: &#34;/&#39; (numeric, both sides).
    bf_assert(str_contains($out, '&amp;'), "expected an escaped '&' in: {$out}");
    bf_assert(str_contains($out, 'title="quote&#34; and &#39;apos&#39;"'), "expected numeric-entity escaping from spread_attrs in: {$out}");
});

// `bf.island(name, props)` from a host template the app owns (partial
// adoption): two instances of one component, each its own hydration root,
// the returned Markup left unescaped by Twig's autoescape, and one
// `bf.scripts()` collecting the script once. The component template mirrors
// what `@barefootjs/twig` emits for `LikeButton({ id, initial })`.
file_put_contents($tmpDir . '/LikeButton.twig',
    "{{ bf.client_root('LikeButton') }}{% set _bf_reg0 = bf.register_script('/client/LikeButton.js') %}\n"
    . "{% set likes = initial %}\n"
    . '<button bf-s="{{ bf.scope_attr() }}" {{ bf.hydration_attrs() | raw }} {{ bf.props_attr() | raw }}>'
    . "{% if liked %}{{ bf.string('♥') }}{% else %}{{ bf.string('♡') }}{% endif %} {{ bf.string(likes) }}</button>\n");
file_put_contents($tmpDir . '/islands.twig',
    "{% for e in entries %}<li>{{ e.title }} {{ bf.island('LikeButton', {id: e.id, initial: e.likes}) }}</li>\n{% endfor %}"
    . '{{ bf.scripts() | raw }}');
$islandManifest = json_decode(json_encode(['LikeButton' => [
    'markedTemplate' => 'LikeButton.twig',
    'components' => ['LikeButton' => [
        'markedTemplate' => 'LikeButton.twig',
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
file_put_contents($tmpDir . '/Panel.twig', "{{ bf.client_root('Panel') }}<div bf-s=\"{{ bf.scope_attr() }}\">{{ bf.render_child('panel_item', {label: 'a'}) | raw }}</div>\n");
file_put_contents($tmpDir . '/Wrapper.twig', "{{ bf.client_root('Wrapper') }}<p bf-s=\"{{ bf.scope_attr() }}\">{{ bf.render_child('panel_item', {label: 'b'}) | raw }}</p>\n");
file_put_contents($tmpDir . '/PanelItem.twig', "{{ bf.client_root('PanelItem') }}<i bf-s=\"{{ bf.scope_attr() }}\">{{ label }}:{{ on ? 'on' : 'off' }}</i>\n");
$panelManifest = json_decode(json_encode(['Panel' => [
    'markedTemplate' => 'PanelItem.twig',
    'components' => [
        'PanelItem' => ['markedTemplate' => 'PanelItem.twig', 'ssrDefaults' => ['on' => ['propName' => 'defaultOn', 'value' => false]]],
        'Panel' => ['markedTemplate' => 'Panel.twig'],
    ],
], 'Wrapper' => ['markedTemplate' => 'Wrapper.twig'], 'Shelf' => ['markedTemplate' => 'Shelf.twig'],
'widgets/Chip' => ['markedTemplate' => 'widgets/Chip.twig', 'components' => ['Chip' => ['markedTemplate' => 'widgets/Chip.twig']]]]));
file_put_contents($tmpDir . '/Shelf.twig', "{{ bf.client_root('Shelf') }}<p bf-s=\"{{ bf.scope_attr() }}\">{{ bf.render_child('chip', {}) | raw }}</p>\n");
@mkdir($tmpDir . '/widgets');
file_put_contents($tmpDir . '/widgets/Chip.twig', "{{ bf.client_root('Chip') }}<b bf-s=\"{{ bf.scope_attr() }}\">c</b>\n");

// A child rendered through `register_components_from_manifest` (a loop row's
// root) names its own instance: its template's `bf.client_root('Badge')` gives
// the `Badge_<suffix>` scope id the client hydrates by, whatever the template
// path (`ui/badge/Badge`) or the key it was reached under. Each export is also
// reachable under the snake_case key a compiled template calls (`toggle_group`),
// not only under its directory name (`toggle-group`).
foreach (['ui/badge/Badge', 'ui/toggle-group/ToggleGroup', 'ui/toggle-group/ToggleGroupItem', 'ui/legacy/index'] as $tplName) {
    @mkdir($tmpDir . '/' . dirname($tplName), 0777, true);
    file_put_contents($tmpDir . '/' . $tplName . '.twig', "{{ bf.client_root('" . basename($tplName) . "') }}<b bf-s=\"{{ bf.scope_attr() }}\"></b>\n");
}
bf_test('manifest: ui children resolve under their export and snake_case keys', function () use ($backend) {
    $bf = new BarefootJS(null, ['backend' => $backend]);
    $bf->register_components_from_manifest(json_decode(json_encode([
        'ui/badge/index' => ['markedTemplate' => 'ui/badge/Badge.twig', 'components' => ['Badge' => ['markedTemplate' => 'ui/badge/Badge.twig']]],
        'ui/toggle-group/index' => ['markedTemplate' => 'ui/toggle-group/ToggleGroup.twig', 'components' => [
            'ToggleGroupItem' => ['markedTemplate' => 'ui/toggle-group/ToggleGroupItem.twig'],
            'ToggleGroup' => ['markedTemplate' => 'ui/toggle-group/ToggleGroup.twig'],
        ]],
        'ui/legacy/index' => ['markedTemplate' => 'ui/legacy/index.twig'],
    ])));
    $badge = (string) $bf->render_child('badge', []);
    bf_assert(preg_match('/^<b bf-s="Badge_[0-9a-z]{6}"><\/b>/', $badge) === 1, "directory key -> export: {$badge}");
    $group = (string) $bf->render_child('toggle_group', []);
    bf_assert(preg_match('/^<b bf-s="ToggleGroup_[0-9a-z]{6}"><\/b>/', $group) === 1, "the key a compiled template calls: {$group}");
    $item = (string) $bf->render_child('toggle_group_item', []);
    bf_assert(preg_match('/^<b bf-s="ToggleGroupItem_[0-9a-z]{6}"><\/b>/', $item) === 1, "a second export of the module: {$item}");
    $legacy = (string) $bf->render_child('legacy', []);
    bf_assert(preg_match('#^<b bf-s="index_[0-9a-z]{6}"></b>#', $legacy) === 1, "a build without components still renders: {$legacy}");
});

// A renderer the host registered before the bulk registration (which the
// first `island` call runs) is kept, and an export key wins over another
// module's directory key whatever order the manifest lists them.
foreach (['ui/cards/Header', 'ui/header/SiteHeader', 'ui/toast/ToastProvider', 'ui/toast/Toast', 'ui/alert/AlertProvider', 'ui/alert/Alert'] as $tplName) {
    @mkdir($tmpDir . '/' . dirname($tplName), 0777, true);
    file_put_contents($tmpDir . '/' . $tplName . '.twig', "{{ bf.client_root('" . basename($tplName) . "') }}<b bf-s=\"{{ bf.scope_attr() }}\"></b>\n");
}
bf_test('manifest: held renderers are kept and export keys win across modules', function () use ($backend) {
    $bf = new BarefootJS(null, ['backend' => $backend]);
    $bf->register_child_renderer('toggle_group', fn ($props, $caller = null) => 'custom');
    $bf->register_child_renderer('toast', fn ($props, $caller = null) => 'custom toast');
    $manifest = json_decode(json_encode([
        'ui/cards/index' => ['markedTemplate' => 'ui/cards/Header.twig', 'components' => ['Header' => ['markedTemplate' => 'ui/cards/Header.twig']]],
        'ui/header/index' => ['markedTemplate' => 'ui/header/SiteHeader.twig', 'components' => ['SiteHeader' => ['markedTemplate' => 'ui/header/SiteHeader.twig']]],
        'ui/toggle-group/index' => ['markedTemplate' => 'ui/toggle-group/ToggleGroup.twig', 'components' => ['ToggleGroup' => ['markedTemplate' => 'ui/toggle-group/ToggleGroup.twig']]],
        // The entry template is the provider; `toast` is both the directory
        // key and the key of the `Toast` export.
        'ui/toast/index' => ['markedTemplate' => 'ui/toast/ToastProvider.twig', 'components' => [
            'ToastProvider' => ['markedTemplate' => 'ui/toast/ToastProvider.twig'],
            'Toast' => ['markedTemplate' => 'ui/toast/Toast.twig'],
        ]],
        'ui/alert/index' => ['markedTemplate' => 'ui/alert/AlertProvider.twig', 'components' => [
            'AlertProvider' => ['markedTemplate' => 'ui/alert/AlertProvider.twig'],
            'Alert' => ['markedTemplate' => 'ui/alert/Alert.twig'],
        ]],
    ]));
    // A second registration (the first `island` call after the host ran it)
    // keeps what the first one resolved.
    $bf->register_components_from_manifest($manifest);
    $bf->register_components_from_manifest($manifest);
    bf_assert((string) $bf->render_child('toggle_group', []) === 'custom', 'a renderer the host registered is kept');
    bf_assert((string) $bf->render_child('toast', []) === 'custom toast', 'a held directory key is kept');
    $alert = (string) $bf->render_child('alert', []);
    bf_assert(preg_match('/^<b bf-s="Alert_[0-9a-z]{6}"><\/b>/', $alert) === 1, "the export, after registering twice: {$alert}");
    $header = (string) $bf->render_child('header', []);
    bf_assert(preg_match('/^<b bf-s="Header_[0-9a-z]{6}"><\/b>/', $header) === 1, "the export, not ui/header/index: {$header}");
    $site = (string) $bf->render_child('site_header', []);
    bf_assert(preg_match('/^<b bf-s="SiteHeader_[0-9a-z]{6}"><\/b>/', $site) === 1, $site);
});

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
