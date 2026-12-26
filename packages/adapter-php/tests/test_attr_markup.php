<?php

declare(strict_types=1);

/**
 * Markup bound into an attribute (`BarefootJS::attr_value`): every case of
 * `packages/adapter-tests/vectors/attr-markup.json`, shared with the other
 * template runtimes. The cases are skipped outside a monorepo checkout.
 */

require_once __DIR__ . '/_harness.php';
bf_require_runtime();
bf_reset();

use Barefoot\BarefootJS;

// A stand-in for an engine's markup wrapper (`Twig\Markup`, `HtmlString`).
final class AttrMarkupStandIn implements \Stringable
{
    public function __construct(private string $html)
    {
    }

    public function __toString(): string
    {
        return $this->html;
    }
}

$bf = new BarefootJS(null, ['backend' => new class {
    public function mark_raw($s)
    {
        return new AttrMarkupStandIn((string) $s);
    }
}]);

bf_test('markup is escaped for an attribute', function () use ($bf) {
    $path = __DIR__ . '/../../adapter-tests/vectors/attr-markup.json';
    if (!is_file($path)) {
        return;
    }
    foreach (json_decode((string) file_get_contents($path), true)['cases'] as $case) {
        bf_assert_eq((string) $bf->attr_value(new AttrMarkupStandIn($case['html'])), $case['expect']);
    }
});

bf_test('other values are left to autoescape', function () use ($bf) {
    foreach (['a "b" c', 3, true, null] as $value) {
        bf_assert_eq($bf->attr_value($value), $value);
    }
});

bf_test('markup in a spread bag or a style value is escaped once', function () use ($bf) {
    $markup = new AttrMarkupStandIn('<i title="a b">c</i>');
    $escaped = '&lt;i title=&#34;a b&#34;&gt;c&lt;/i&gt;';
    bf_assert_eq((string) $bf->spread_attrs(['title' => $markup]), 'title="' . $escaped . '"');
    bf_assert_eq((string) $bf->style_object('color', $markup), 'color:' . $escaped);
});

return bf_finish();
