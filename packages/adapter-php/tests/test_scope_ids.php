<?php

declare(strict_types=1);

/**
 * Scope ids in the runtime (spec/scope-ids.md): a root mints from its name and
 * the render's occurrence number, a child from its host's slot scope and the
 * row path, an instance in another unit than its host is an independent root,
 * and an unsendable prop is refused at the crossing.
 * `test_scope_id_vectors.php` holds the id arithmetic itself to the golden
 * vectors; these tests hold the runtime's use of it.
 */

namespace {
    require_once __DIR__ . '/_harness.php';
    bf_require_runtime();
    bf_reset();

    use Barefoot\BarefootJS;
    use Barefoot\ScopeId;

    const BFSI_REGION_MAIN = ['kind' => 'region', 'id' => 'main'];
    const BFSI_PERMANENT_DOCK = ['kind' => 'permanent', 'key' => 'dock'];

    $bfsiBackend = new class {
        public function materialize($value)
        {
            return is_callable($value) ? $value() : $value;
        }

        public function ident(string $name): string
        {
            return $name;
        }

        public function encode_json($value): string
        {
            return \Barefoot\Json::canonicalEncode($value);
        }

        public function mark_raw($html)
        {
            return $html;
        }

        public function render_named(string $template, BarefootJS $bf, array $vars)
        {
            // An island's template: it names its instance first.
            $bf->client_root($template);
            return '<b bf-s="' . $bf->scope_attr() . '"></b>';
        }
    };

    /** A page root no host named: its template's `client_root` mints its id. */
    function bfsi_new_bf(): BarefootJS
    {
        global $bfsiBackend;
        return new BarefootJS(null, ['backend' => $bfsiBackend]);
    }

    function bfsi_root_id(string $name, int $k = 0): string
    {
        return ScopeId::id($name, ['kind' => 'root', 'unit' => ScopeId::DOCUMENT_UNIT, 'path' => ''], $k);
    }

    function bfsi_child_id(string $name, string $parent, string $row = '', array $unit = ScopeId::DOCUMENT_UNIT): string
    {
        return ScopeId::id($name, ['kind' => 'child', 'unit' => $unit, 'parent' => $parent, 'row' => $row]);
    }

    /**
     * Register the component `$key` with a host-style renderer over a template
     * that starts with its scope entry and renders the root element.
     */
    function bfsi_register(BarefootJS $bf, string $key, bool $client = true, ?array $own = null): void
    {
        $name = ucfirst($key);
        $bf->register_child_renderer($key, function (array $props, $caller) use ($bf, $name, $client, $own) {
            $child = $bf->child_of($caller, $props);
            if ($client) {
                $child->client_root($name, $own);
                return '<b bf-s="' . $child->scope_attr() . '" ' . $child->hydration_attrs() . $child->props_attr() . '></b>';
            }
            $child->server_root($name, $own);
            return '<i bf-s="' . $child->scope_attr() . '" ' . $child->hydration_attrs(false) . '></i>';
        });
    }

    function bfsi_host(): BarefootJS
    {
        $bf = bfsi_new_bf();
        $bf->client_root('Host');
        return $bf;
    }

    function bfsi_throws(callable $fn, string $class): \Throwable
    {
        try {
            $fn();
        } catch (\Throwable $e) {
            bf_assert($e instanceof $class, 'expected ' . $class . ', got ' . get_class($e) . ': ' . $e->getMessage());
            return $e;
        }
        bf_assert(false, 'expected ' . $class);
    }

    // ---- roots ----------------------------------------------------------

    bf_test('a root mints from its name with an empty call path', function () {
        $bf = bfsi_new_bf();
        $bf->client_root('Shell');
        bf_assert_eq($bf->scope_attr(), bfsi_root_id('Shell'));
    });

    bf_test('roots of one name are told apart by render order', function () {
        $page = bfsi_new_bf();
        $first = bfsi_new_bf();
        $second = bfsi_new_bf();
        $page->shareWith($first);
        $page->shareWith($second);
        $first->client_root('Counter');
        $second->client_root('Counter');
        bf_assert_eq([$first->scope_attr(), $second->scope_attr()], [bfsi_root_id('Counter', 0), bfsi_root_id('Counter', 1)]);
    });

    bf_test('a second render gives the same ids, and a new render starts from an empty used-set', function () {
        $render = function (): array {
            $bf = bfsi_new_bf();
            $ids = [];
            for ($i = 0; $i < 3; $i++) {
                $ids[] = (string) preg_replace('/^<b bf-s="|"><\/b>$/', '', (string) $bf->island('Counter', ['n' => $i]));
            }
            return $ids;
        };
        $first = $render();
        bf_assert_eq($render(), $first);
        bf_assert_eq($first, [bfsi_root_id('Counter', 0), bfsi_root_id('Counter', 1), bfsi_root_id('Counter', 2)]);
    });

    bf_test('islands of different names do not advance each other', function () {
        $bf = bfsi_new_bf();
        $bf->island('Alpha', []);
        bf_assert_eq((string) $bf->island('Beta', []), '<b bf-s="' . bfsi_root_id('Beta') . '"></b>');
    });

    bf_test('the first entry settles the instance; a second one in the same unit changes nothing', function () {
        $bf = bfsi_new_bf();
        $bf->client_root('Dock', BFSI_PERMANENT_DOCK);
        $settled = $bf->scope_attr();
        $bf->root_unit(BFSI_PERMANENT_DOCK);
        bf_assert_eq($bf->scope_attr(), $settled);
    });

    bf_test('a root element that opens another unit names the instance again; the first id stays reserved', function () {
        $bf = bfsi_new_bf();
        $bf->client_root('Dock');
        $first = $bf->scope_attr();
        bf_assert_eq($first, bfsi_root_id('Dock'));
        $bf->root_unit(BFSI_PERMANENT_DOCK);
        $dock = ScopeId::id('Dock', ['kind' => 'root', 'unit' => BFSI_PERMANENT_DOCK, 'path' => '']);
        bf_assert_eq($bf->scope_attr(), $dock);
        // The id of the context's unit was minted and is not emitted: the next
        // root of the name lands on the next occurrence there.
        $next = bfsi_new_bf();
        $bf->shareWith($next);
        $next->client_root('Dock');
        bf_assert_eq($next->scope_attr(), bfsi_root_id('Dock', 1));
    });

    bf_test('a root_unit with no unit keeps the instance as it is', function () {
        $bf = bfsi_new_bf();
        $bf->client_root('Dock');
        $settled = $bf->scope_attr();
        $bf->root_unit(null);
        bf_assert_eq($bf->scope_attr(), $settled);
    });

    bf_test('a scope id set by hand is kept', function () {
        $bf = bfsi_new_bf();
        $bf->_scope_id('Widget_test');
        $bf->client_root('Widget');
        bf_assert_eq($bf->scope_attr(), 'Widget_test');
    });

    // ---- children -------------------------------------------------------

    bf_test('a slotted child of a client host takes the host slot scope and link', function () {
        $bf = bfsi_host();
        bfsi_register($bf, 'note');
        $html = $bf->render_child('note', ['_bf_slot' => 's0']);
        $host = $bf->scope_attr();
        bf_assert(str_contains($html, "bf-s=\"{$host}_s0\" bf-h=\"{$host}\" bf-m=\"s0\""), $html);
        bf_assert(!str_contains($html, 'bf-r'), $html);
    });

    bf_test('a row root mints from the row path and keeps the link', function () {
        $bf = bfsi_host();
        bfsi_register($bf, 'note');
        $host = $bf->scope_attr();
        foreach (['a', 'b'] as $key) {
            $bf->row_push($key);
            $html = $bf->render_child('note', ['_bf_slot' => 's0', '_bf_own' => true]);
            $bf->row_pop();
            $id = bfsi_child_id('Note', $host . '_s0', ScopeId::rowPath('', $key));
            bf_assert(str_contains($html, "bf-s=\"{$id}\" bf-h=\"{$host}\" bf-m=\"s0\""), $html);
        }
    });

    bf_test('an integer key and its string are one row', function () {
        $bf = bfsi_host();
        bfsi_register($bf, 'note');
        $htmls = [];
        foreach ([10, '10'] as $key) {
            $bf->row_push($key);
            $htmls[] = $bf->render_child('note', ['_bf_own' => true]);
            $bf->row_pop();
        }
        // Both mint the same base, so the second is the next occurrence.
        $first = bfsi_child_id('Note', $bf->scope_attr(), ScopeId::rowPath('', 10));
        bf_assert(str_contains($htmls[0], "bf-s=\"{$first}\""), $htmls[0]);
        bf_assert(!str_contains($htmls[1], "bf-s=\"{$first}\""), $htmls[1]);
    });

    bf_test('a nested loop extends the row path', function () {
        $bf = bfsi_host();
        bfsi_register($bf, 'note');
        $bf->row_push('outer');
        $bf->row_push(3);
        $html = $bf->render_child('note', ['_bf_own' => true]);
        $bf->row_pop();
        $bf->row_pop();
        $id = bfsi_child_id('Note', $bf->scope_attr(), ScopeId::rowPath('', 'outer', 3));
        bf_assert(str_contains($html, "bf-s=\"{$id}\""), $html);
    });

    bf_test('duplicate row keys advance k and stay unique', function () {
        $bf = bfsi_host();
        bfsi_register($bf, 'note');
        $ids = [];
        foreach (['x', 'x'] as $key) {
            $bf->row_push($key);
            preg_match('/bf-s="([^"]+)"/', $bf->render_child('note', ['_bf_own' => true]), $m);
            $ids[] = $m[1];
            $bf->row_pop();
        }
        bf_assert($ids[0] !== $ids[1], 'two rows with one key are told apart: ' . implode(', ', $ids));
    });

    bf_test('a non-finite row key is refused', function () {
        $bf = bfsi_host();
        $e = bfsi_throws(fn () => $bf->row_push(NAN), \InvalidArgumentException::class);
        bf_assert(str_contains($e->getMessage(), 'must be finite'), $e->getMessage());
    });

    bf_test('the row path a component receives is passed on to its children', function () {
        $bf = bfsi_host();
        bfsi_register($bf, 'note');
        // A server component adopts its host's slot scope and passes the row path on.
        $bf->register_child_renderer('wrap', function (array $props, $caller) use ($bf) {
            $child = $bf->child_of($caller, $props);
            $child->server_root('Wrap');
            return $child->render_child('note', ['_bf_own' => true]);
        });
        $bf->row_push('r1');
        $html = $bf->render_child('wrap', ['_bf_slot' => 's0']);
        $bf->row_pop();
        $id = bfsi_child_id('Note', $bf->scope_attr() . '_s0', ScopeId::rowPath('', 'r1'));
        bf_assert(str_contains($html, "bf-s=\"{$id}\""), $html);
    });

    bf_test('the index of a filtered loop counts the kept rows', function () {
        $bf = bfsi_new_bf();
        $counter = $bf->row_counter();
        bf_assert_eq([$counter->next(), $counter->next(), $counter->next()], [0, 1, 2]);
        bf_assert_eq($bf->row_counter()->next(), 0);
    });

    bf_test('a child of a server component mints below the scope', function () {
        $bf = bfsi_host();
        bfsi_register($bf, 'note');
        $html = $bf->render_from_server('note', ['_bf_slot' => 's1']);
        bf_assert(str_contains($html, 'bf-s="' . bfsi_child_id('Note', $bf->scope_attr() . '_s1') . '" bf-r=""'), $html);
    });

    // ---- units ----------------------------------------------------------

    bf_test('a child in a region is an independent root', function () {
        $bf = bfsi_host();
        bfsi_register($bf, 'note');
        $html = $bf->render_child('note', ['label' => 'Ada', '_bf_slot' => 's0', '_bf_unit' => $bf->region_unit('main')]);
        $host = $bf->scope_attr();
        bf_assert(str_contains($html, 'bf-s="' . bfsi_child_id('Note', $host . '_s0', '', BFSI_REGION_MAIN) . '"'), $html);
        bf_assert(str_contains($html, "bf-call=\"{$host}_s0\""), $html);
        bf_assert(str_contains($html, 'bf-r=""'), $html);
        bf_assert(!str_contains($html, 'bf-h='), $html);
        bf_assert(!str_contains($html, 'bf-m='), $html);
        bf_assert(str_contains($html, "bf-p='{&#34;label&#34;:&#34;Ada&#34;}'"), $html);
    });

    bf_test('a child in a permanent node carries its key', function () {
        $bf = bfsi_host();
        bfsi_register($bf, 'note');
        $html = $bf->render_child('note', ['_bf_slot' => 's0', '_bf_unit' => $bf->permanent_unit('dock')]);
        bf_assert(str_contains($html, 'bf-s="' . bfsi_child_id('Note', $bf->scope_attr() . '_s0', '', BFSI_PERMANENT_DOCK) . '"'), $html);
    });

    bf_test('the children of that unit stay in it', function () {
        $bf = bfsi_host();
        bfsi_register($bf, 'note');
        $bf->register_child_renderer('panel', function (array $props, $caller) use ($bf) {
            $child = $bf->child_of($caller, $props);
            $child->client_root('Panel');
            $inner = $child->render_child('note', ['_bf_slot' => 's0']);
            return '<div bf-s="' . $child->scope_attr() . '">' . $inner . '</div>';
        });
        $html = $bf->render_child('panel', ['_bf_slot' => 's0', '_bf_unit' => $bf->region_unit('main')]);
        $panel = bfsi_child_id('Panel', $bf->scope_attr() . '_s0', '', BFSI_REGION_MAIN);
        // In the panel's own unit, the note adopts the panel's slot scope, with the panel as its host.
        bf_assert(str_contains($html, "<b bf-s=\"{$panel}_s0\" bf-h=\"{$panel}\" bf-m=\"s0\">"), $html);
    });

    bf_test('a root element that opens a unit makes its component a root', function () {
        $bf = bfsi_host();
        bfsi_register($bf, 'dock', true, BFSI_PERMANENT_DOCK);
        $html = $bf->render_child('dock', ['_bf_slot' => 's0']);
        bf_assert(str_contains($html, 'bf-s="' . bfsi_child_id('Dock', $bf->scope_attr() . '_s0', '', BFSI_PERMANENT_DOCK) . '"'), $html);
        bf_assert(str_contains($html, 'bf-r'), $html);
    });

    bf_test('a permanent key that is empty opens no unit', function () {
        $bf = bfsi_host();
        bf_assert_eq($bf->permanent_unit('', null), null);
        bf_assert_eq($bf->permanent_unit(null, ''), null);
        bf_assert_eq($bf->permanent_unit(\Barefoot\Undefined::value(), ''), null);
        bf_assert_eq($bf->permanent_unit('', 'fallback'), ['kind' => 'permanent', 'key' => 'fallback']);
        bf_assert_eq($bf->permanent_unit(false, null), ['kind' => 'permanent', 'key' => 'false']);
    });

    bf_test('a server component stays in its host unit', function () {
        $bf = bfsi_host();
        bfsi_register($bf, 'note', false);
        $html = $bf->render_child('note', ['_bf_slot' => 's0']);
        bf_assert(str_contains($html, 'bf-s="' . $bf->scope_attr() . '_s0"'), $html);
    });

    bf_test('a call written in a unit whose key came out empty falls back to its host unit', function () {
        $bf = bfsi_host();
        bfsi_register($bf, 'note');
        // `_bf_unit` is what a template computed: null when every unit around the call is unnamed.
        $html = $bf->render_child('note', ['_bf_slot' => 's0', '_bf_unit' => $bf->permanent_unit('', '')]);
        $host = $bf->scope_attr();
        bf_assert(str_contains($html, "bf-s=\"{$host}_s0\" bf-h=\"{$host}\" bf-m=\"s0\""), $html);
    });

    // ---- ownership ------------------------------------------------------

    bf_test('a signal crossing a unit is refused, naming the component, the prop and the unit', function () {
        $bf = bfsi_host();
        bfsi_register($bf, 'note');
        $e = bfsi_throws(fn () => $bf->render_child('note', [
            '_bf_slot' => 's0',
            '_bf_unit' => $bf->region_unit('main'),
            '_bf_unsendable' => ['count' => 'signal'],
        ]), \TypeError::class);
        bf_assert(str_contains($e->getMessage(), "<Note> is rendered in the region \"main\", outside the unit of 'Host'"), $e->getMessage());
        bf_assert(str_contains($e->getMessage(), "'count' (signal)"), $e->getMessage());
    });

    bf_test('a function the call marked and the caller wrote is refused; a handler the template never passed is not', function () {
        $bf = bfsi_host();
        bfsi_register($bf, 'note');
        $marked = ['_bf_slot' => 's0', '_bf_unit' => $bf->region_unit('main'), '_bf_unsendable' => ['onPick' => 'function']];
        $e = bfsi_throws(fn () => $bf->render_child('note', $marked + ['onPick' => $bf->callback_mark()]), \TypeError::class);
        bf_assert(str_contains($e->getMessage(), "'onPick' (function)"), $e->getMessage());
        // `onLike={props.onLike}` may hold undefined: nothing the template received says it is a function.
        $html = $bf->render_child('note', $marked);
        bf_assert(str_contains($html, 'bf-r=""'), $html);
    });

    bf_test('a function the caller wrote is refused when the callee, not the compiler, put the call across a unit', function () {
        $bf = bfsi_host();
        bfsi_register($bf, 'note');
        // No `_bf_unsendable`: the call site could not tell the callee's root opens a unit. The call is in the unit
        // of its host (no `_bf_unit`) and the callee settles its own root in another one.
        $e = bfsi_throws(fn () => $bf->render_child('note', ['_bf_slot' => 's0', '_bf_unit' => $bf->region_unit('main'), 'onPick' => $bf->callback_mark()]), \TypeError::class);
        bf_assert(str_contains($e->getMessage(), "'onPick' (function)"), $e->getMessage());
        // Inside the unit nothing crosses, so the function is not refused.
        $html = $bf->render_child('note', ['_bf_slot' => 's0', 'onPick' => $bf->callback_mark()]);
        bf_assert(str_contains($html, 'bf-h='), $html);
    });

    bf_test('a callback mark a later prop spread replaced is not a function; the one in force is refused', function () {
        $bf = bfsi_host();
        bfsi_register($bf, 'note');
        $across = ['_bf_slot' => 's0', '_bf_unit' => $bf->region_unit('main')];
        $e = bfsi_throws(fn () => $bf->render_child('note', $across + ['onPick' => $bf->callback_mark()]), \TypeError::class);
        bf_assert(str_contains($e->getMessage(), "'onPick' (function)"), $e->getMessage());
        // `{...rest}` with `onPick: null` came after the callback and replaced it: Hono renders it.
        $html = $bf->render_child('note', $across + ['onPick' => null]);
        bf_assert(str_contains($html, 'bf-r=""'), $html);
    });

    bf_test('a callback mark does not reach the child or its bf-p', function () {
        $bf = bfsi_host();
        $seen = null;
        $bf->register_child_renderer('probe', function (array $props, $caller) use ($bf, &$seen) {
            $bf->child_of($caller, $props);
            $seen = $props;
            return '';
        });
        $bf->render_child('probe', ['label' => 'x', 'onPick' => $bf->callback_mark()]);
        bf_assert_eq(array_keys($seen), ['label'], 'props the child receives');
    });

    bf_test('a closure a host passed is refused', function () {
        $bf = bfsi_host();
        bfsi_register($bf, 'note');
        bfsi_throws(fn () => $bf->render_child('note', [
            '_bf_slot' => 's0', '_bf_unit' => $bf->region_unit('main'), 'onPick' => fn () => null,
        ]), \TypeError::class);
    });

    bf_test('the same props inside the unit are fine', function () {
        $bf = bfsi_host();
        bfsi_register($bf, 'note');
        $html = $bf->render_child('note', ['_bf_slot' => 's0', '_bf_unsendable' => ['count' => 'signal']]);
        bf_assert(str_contains($html, 'bf-h='), $html);
    });

    bf_test('the reserved call keys are not props of the child', function () {
        $bf = bfsi_host();
        $seen = null;
        $bf->register_child_renderer('probe', function (array $props, $caller) use ($bf, &$seen) {
            $bf->child_of($caller, $props);
            $seen = $props;
            return '';
        });
        $bf->render_child('probe', ['label' => 'x', '_bf_slot' => 's0', '_bf_own' => true, '_bf_unit' => null, '_bf_unsendable' => [], 'key' => 'k']);
        bf_assert_eq($seen, ['label' => 'x']);
    });

    return bf_finish();
}
