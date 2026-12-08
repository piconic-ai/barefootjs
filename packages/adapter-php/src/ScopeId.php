<?php

declare(strict_types=1);

namespace Barefoot;

/**
 * Deterministic, position-only scope ids (spec/scope-ids.md).
 *
 * PHP port of `packages/shared/src/scope-id.ts`, held to
 * `packages/adapter-tests/vectors/scope-ids.json` by
 * `tests/test_scope_id_vectors.php`. A server render names every component
 * instance with a `bf-s` id: `Name_` + 6 base36 characters + a unit tag (+ an
 * async tag).
 *
 * - The UNIT is what the router swaps or keeps as a whole: the document (the
 *   shell), the children of one `<Region>`, one permanent node, one fragment
 *   response. Its tag is spelled from the name the author wrote by an
 *   injective escape, so the ids of two units never share a text.
 * - The 6 characters hash the instance's POSITION in its unit, never its
 *   props. A component a compiled parent renders (`child`) is placed by the
 *   parent's slot scope and its row path; a component nothing compiled placed
 *   (`root`) is placed by its call path.
 * - Within one async domain a per-render set of the id bases already used
 *   settles the rest (duplicate loop keys, a hash collision): the occurrence
 *   number `k` advances until the base is free. This runtime has no async
 *   domains, so a render holds one set.
 *
 * A unit is an array `['kind' => 'document']`, `['kind' => 'region', 'id' =>
 * ...]`, `['kind' => 'permanent', 'key' => ...]` or `['kind' => 'fragment',
 * 'namespace' => ...]`. A position is an array:
 *
 *     ['kind' => 'child', 'unit' => $unit, 'parent' => $slotScope, 'row' => $rowPath]
 *     ['kind' => 'root',  'unit' => $unit, 'path' => $callPath]
 *
 * each with an optional `'async'` list of boundary ordinals.
 */
final class ScopeId
{
    /** Length of the base36 part after `Name_`. Existing selectors expect 6. */
    public const SUFFIX_LENGTH = 6;

    /** 36^6: the suffix space. Below 2^32, so a 32-bit hash covers it. */
    private const SUFFIX_SPACE = 2_176_782_336;

    public const DOCUMENT_UNIT = ['kind' => 'document'];

    /** The tag sigil per unit kind. `!` is reserved for ids the browser mints. */
    private const UNIT_SIGIL = ['region' => '.', 'permanent' => '~', 'fragment' => '^'];

    /** FNV-1a, 32 bits, over the UTF-8 bytes of `$text` (a PHP string is bytes). */
    public static function fnv1a32(string $text): int
    {
        $h = 0x811C9DC5;
        $length = strlen($text);
        for ($i = 0; $i < $length; $i++) {
            // 64-bit ints: h < 2^32 and the prime < 2^25, so the product fits.
            $h = (($h ^ ord($text[$i])) * 0x01000193) & 0xFFFFFFFF;
        }
        return $h;
    }

    /** `$n` (a non-negative integer) in lowercase base36. */
    public static function toBase36(int $n): string
    {
        return base_convert((string) $n, 10, 36);
    }

    /**
     * Spell an author-written name in the tag alphabet: `[A-Za-z0-9]` as it
     * is, every other UTF-8 byte as `-` and two lowercase hex digits.
     */
    public static function escapeUnitName(string $text): string
    {
        $out = '';
        $length = strlen($text);
        for ($i = 0; $i < $length; $i++) {
            $byte = ord($text[$i]);
            $alnum = ($byte >= 48 && $byte <= 57) || ($byte >= 65 && $byte <= 90) || ($byte >= 97 && $byte <= 122);
            $out .= $alnum ? $text[$i] : sprintf('-%02x', $byte);
        }
        return $out;
    }

    /** The tag a unit appends to every id minted in it. */
    public static function unitTag(array $unit): string
    {
        switch ($unit['kind']) {
            case 'document':
                return '';
            case 'region':
                return self::UNIT_SIGIL['region'] . self::escapeUnitName((string) $unit['id']);
            case 'permanent':
                return self::UNIT_SIGIL['permanent'] . self::escapeUnitName((string) $unit['key']);
            case 'fragment':
                return self::UNIT_SIGIL['fragment'] . self::escapeUnitName((string) $unit['namespace']);
        }
        throw new \InvalidArgumentException('[barefootjs] unknown scope unit kind ' . var_export($unit['kind'], true));
    }

    /**
     * `:` and the boundary's ordinal in base36 for each async boundary around
     * an instance, outermost first. `''` outside async boundaries.
     *
     * @param list<int>|null $ordinals
     */
    public static function asyncTag(?array $ordinals = null): string
    {
        $out = '';
        foreach ($ordinals ?? [] as $n) {
            if (!is_int($n) || $n < 0) {
                throw new \InvalidArgumentException('[barefootjs] an async boundary ordinal must be a non-negative integer, got ' . var_export($n, true));
            }
            $out .= ':' . self::toBase36($n);
        }
        return $out;
    }

    /**
     * The text a row key contributes. A string is used as it is, an integer in
     * decimal (`'10'` and `10` are one key). Any other value is stringified the
     * way JS `String()` does (`Evaluator::toStringJs`); ids built from such keys
     * are deterministic here but not guaranteed equal across adapters. A
     * non-finite number is refused.
     *
     * @param mixed $key
     */
    public static function rowKeyText($key): string
    {
        if (is_string($key)) {
            return $key;
        }
        if (is_int($key)) {
            return (string) $key;
        }
        if (is_float($key) && !is_finite($key)) {
            throw new \InvalidArgumentException('[barefootjs] a scope row key must be finite, got ' . Evaluator::toStringJs($key));
        }
        return Evaluator::toStringJs($key);
    }

    /**
     * Append row keys to an encoded row path. Each key is written as
     * `<utf8 bytes>:<text>`, so no key text, NUL included, can make two
     * different paths read the same, and appending to a received path equals
     * encoding the whole key list at once.
     *
     * @param mixed ...$keys
     */
    public static function rowPath(string $prefix, ...$keys): string
    {
        $out = $prefix;
        foreach ($keys as $key) {
            $text = self::rowKeyText($key);
            // `strlen` is the byte length of a PHP string.
            $out .= strlen($text) . ':' . $text;
        }
        return $out;
    }

    /** The hash input for one position and occurrence. Fields are joined by NUL. */
    public static function input(string $name, array $position, int $k): string
    {
        $tag = self::unitTag($position['unit']);
        if ($position['kind'] === 'child') {
            return implode("\0", ['c', $tag, $position['parent'], $position['row'], $name, (string) $k]);
        }
        return implode("\0", ['r', $tag, $position['path'], $name, (string) $k]);
    }

    private static function base(string $name, array $position, int $k): string
    {
        $suffix = str_pad(
            self::toBase36(self::fnv1a32(self::input($name, $position, $k)) % self::SUFFIX_SPACE),
            self::SUFFIX_LENGTH,
            '0',
            STR_PAD_LEFT
        );
        return $name . '_' . $suffix;
    }

    private static function tag(array $position): string
    {
        return self::unitTag($position['unit']) . self::asyncTag($position['async'] ?? null);
    }

    /** The id for one position and occurrence: `Name_`, 6 base36 characters, the unit tag and the async tag. */
    public static function id(string $name, array $position, int $k = 0): string
    {
        return self::base($name, $position, $k) . self::tag($position);
    }

    /**
     * The id for `$position` whose `Name_xxxxxx` base `$used` does not hold yet;
     * the base is recorded in `$used`. `k` starts at 0 and advances only when
     * the base is taken, so the first instance at a position always gets
     * `id($name, $position, 0)`. Pass one set per render of one response (and
     * per async domain, where a runtime has them).
     */
    public static function mint(\ArrayObject $used, string $name, array $position): string
    {
        // Validate the tag before recording anything, so a refused position leaves `$used` as it was.
        $tag = self::tag($position);
        $k = 0;
        $base = self::base($name, $position, $k);
        while (isset($used[$base])) {
            $k++;
            $base = self::base($name, $position, $k);
        }
        $used[$base] = true;
        return $base . $tag;
    }

    /** The unit as a phrase in a message. */
    public static function describeUnit(array $unit): string
    {
        switch ($unit['kind']) {
            case 'document':
                return 'the document';
            case 'region':
                return 'the region "' . $unit['id'] . '"';
            case 'permanent':
                return 'the permanent node "' . $unit['key'] . '"';
        }
        return 'the fragment "' . $unit['namespace'] . '"';
    }

    /**
     * The refusal for `$props` (`name => why`) of `<$component>` rendered in
     * `$unit` (a phrase), outside the unit of `$host` (a component name; the
     * phrase "the component that renders it" when unknown). The words are
     * `unsendableCrossingMessage` in `packages/shared/src/unit-ownership.ts`.
     *
     * @param array<string, string> $props
     */
    public static function unsendableCrossingMessage(string $component, string $unit, ?string $host, array $props): string
    {
        $hostText = ($host !== null && $host !== '') ? "'{$host}'" : 'the component that renders it';
        $listed = implode(', ', array_map(fn ($name, $why) => "'{$name}' ({$why})", array_keys($props), array_values($props)));
        $ways = "Create the state inside <{$component}> and pass it data only; or share it with provideContext in the layout and useContext in <{$component}>; "
            . 'or keep it in a signal created at module scope, which a client navigation does not reload.';
        return "<{$component}> is rendered in {$unit}, outside the unit of {$hostText}. It initializes on its own there and takes props that can be serialized; "
            . "it cannot take {$listed}: a function, a signal or a memo belongs to {$hostText}. {$ways}";
    }
}
