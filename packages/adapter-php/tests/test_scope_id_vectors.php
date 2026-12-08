<?php

declare(strict_types=1);

/**
 * Golden scope-id vectors (spec/scope-ids.md).
 *
 * Runs every section of `packages/adapter-tests/vectors/scope-ids.json` --
 * generated from the JS reference `packages/shared/src/scope-id.ts` -- against
 * `Barefoot\ScopeId`: the hash, the id for each position kind, unit and async
 * domain (through this runtime's own `rowPath`), and the occurrence rule
 * within and across domains. Cases are reported by their `note`.
 *
 * Like `test_helper_vectors.php`, a missing corpus is a LOUD failure, not a
 * silent skip: a runtime that is not held to the vectors can drift.
 */

require_once __DIR__ . '/_harness.php';
bf_require_runtime();
bf_reset();

use Barefoot\ScopeId;

$VECTORS_PATH = __DIR__ . '/../../adapter-tests/vectors/scope-ids.json';

if (!is_file($VECTORS_PATH)) {
    bf_test('scope-id vectors are present', function () use ($VECTORS_PATH) {
        bf_assert(false, "scope-ids.json not found at {$VECTORS_PATH} -- regenerate it (cd packages/adapter-tests && bun run generate:scope-id-vectors) or check this path after a corpus move");
    });
    return bf_finish();
}

$vectors = json_decode((string) file_get_contents($VECTORS_PATH), true, 512, JSON_THROW_ON_ERROR);

/**
 * The position of a vector case, built through this runtime's `rowPath`: the
 * case's own `path` / `row` / `tag` are then what it must reproduce.
 */
$positionOf = function (array $raw): array {
    $position = ['kind' => $raw['kind'], 'unit' => $raw['unit']];
    if ($raw['kind'] === 'child') {
        $position['parent'] = $raw['parent'];
        $position['row'] = ScopeId::rowPath('', ...$raw['rowKeys']);
    } else {
        $position['path'] = ScopeId::rowPath('', ...$raw['pathOrdinals']);
    }
    if (isset($raw['async'])) {
        $position['async'] = $raw['async'];
    }
    return $position;
};

foreach ($vectors['hash'] as $case) {
    bf_test("hash: {$case['note']}", function () use ($case) {
        bf_assert_eq(ScopeId::fnv1a32($case['text']), $case['expect']);
    });
}

foreach ($vectors['ids'] as $case) {
    bf_test("ids: {$case['note']}", function () use ($case, $positionOf) {
        $raw = $case['position'];
        $position = $positionOf($raw);
        $key = $raw['kind'] === 'child' ? 'row' : 'path';
        bf_assert_eq($position[$key], $raw[$key], 'the encoded path');
        bf_assert_eq(ScopeId::unitTag($raw['unit']) . ScopeId::asyncTag($raw['async'] ?? null), $raw['tag'], 'the tags');
        bf_assert_eq(ScopeId::input($case['name'], $position, $case['k']), $case['input'], 'the hash input');
        bf_assert_eq(ScopeId::id($case['name'], $position, $case['k']), $case['expect']);
    });
}

foreach (['mint', 'domains'] as $section) {
    foreach ($vectors[$section] as $case) {
        bf_test("{$section}: {$case['note']}", function () use ($case, $positionOf) {
            // One used-set per async domain: a domain is its ordinals.
            $domains = [];
            $minted = [];
            foreach ($case['mints'] as $mint) {
                $position = $positionOf($mint['position']);
                $domain = implode(',', $position['async'] ?? []);
                $domains[$domain] ??= new \ArrayObject();
                $minted[] = ScopeId::mint($domains[$domain], $mint['name'], $position);
            }
            bf_assert_eq($minted, $case['expect']);
        });
    }
}

bf_test('rowPath: appending equals encoding the whole list', function () {
    bf_assert_eq(ScopeId::rowPath(ScopeId::rowPath('', 'a'), 3), ScopeId::rowPath('', 'a', 3));
});

bf_test('rowPath: an integer key and its string are one key', function () {
    bf_assert_eq(ScopeId::rowPath('', 10), ScopeId::rowPath('', '10'));
});

bf_test('rowPath: the length is in UTF-8 bytes', function () {
    bf_assert_eq(ScopeId::rowPath('', 'é'), "2:é");
});

bf_test('rowPath: a float with an integer value reads as the integer', function () {
    bf_assert_eq(ScopeId::rowPath('', 3.0), '1:3');
});

bf_test('rowPath: a non-finite number is refused', function () {
    foreach ([INF, -INF, NAN] as $value) {
        $refused = false;
        try {
            ScopeId::rowPath('', $value);
        } catch (\InvalidArgumentException $e) {
            $refused = str_contains($e->getMessage(), 'must be finite');
        }
        bf_assert($refused, 'a non-finite row key must be refused');
    }
});

bf_test('fnv1a32: hashes the bytes of a string holding NUL and non-ASCII text', function () {
    // Values of the JS reference (`fnv1a32` in packages/shared/src/scope-id.ts):
    // the NUL is one byte, a non-ASCII character is its UTF-8 bytes.
    bf_assert_eq(ScopeId::fnv1a32("\u{e9}"), 513665217);
    bf_assert_eq(ScopeId::fnv1a32("a\0b"), 284404690);
    bf_assert_eq(ScopeId::fnv1a32("\u{65e5}\u{672c}"), 2670128721);
});

return bf_finish();
