<?php

declare(strict_types=1);

/**
 * Golden style-value vectors: every case of
 * `packages/adapter-tests/vectors/style-values.json`, generated from the JS
 * reference `packages/shared/src/style-value.ts`, runs through `style_object`
 * and through a spread's object-valued `style`.
 */

require_once __DIR__ . '/_harness.php';
bf_require_runtime();
bf_reset();

use Barefoot\BarefootJS;

$path = __DIR__ . '/../../adapter-tests/vectors/style-values.json';

if (!is_file($path)) {
    bf_test('style-value vectors are present', function () use ($path) {
        bf_assert(false, "style-values.json not found at {$path} (cd packages/adapter-tests && bun run generate:style-value-vectors)");
    });
    return bf_finish();
}

$backend = new class {
    public function mark_raw($s)
    {
        return $s;
    }
};
$bf = new BarefootJS(null, ['backend' => $backend]);
$special = ['NaN' => NAN, 'Infinity' => INF, '-Infinity' => -INF, '-0' => -0.0];

foreach (json_decode(file_get_contents($path), true)['cases'] as $case) {
    bf_test("style value: {$case['note']}", function () use ($case, $bf, $special) {
        $value = is_array($case['value']) ? $special[$case['value']['$num']] : $case['value'];
        bf_assert_eq((string) $bf->style_object($case['cssName'], $value), "{$case['cssName']}:{$case['expect']}");
        $spreadName = preg_replace_callback('/[A-Z]/', fn ($m) => '-' . strtolower($m[0]), $case['key']);
        bf_assert_eq(
            (string) $bf->spread_attrs(['style' => [$case['key'] => $value]]),
            "style=\"{$spreadName}:{$case['expect']}\""
        );
    });
}

$css = fn ($attr) => html_entity_decode(
    preg_replace('/^style="|"$/', '', (string) $attr),
    ENT_QUOTES | ENT_HTML5,
    'UTF-8'
);

foreach (json_decode(file_get_contents($path), true)['declarations'] as $case) {
    bf_test("style declaration: {$case['note']}", function () use ($case, $bf, $css) {
        ['key' => $key, 'value' => $value, 'expect' => $own] = $case;
        bf_assert_eq($css($bf->spread_attrs(['style' => [$key => $value]])), (string) $own);
        bf_assert_eq(
            $css($bf->spread_attrs(['style' => [$key => $value, 'zIndex' => 2]])),
            $own === null ? 'z-index:2' : "{$own};z-index:2"
        );
        if ($key === 'content') {
            bf_assert_eq($css($bf->style_object($key, $value)), (string) $own);
        }
    });
}

return bf_finish();
