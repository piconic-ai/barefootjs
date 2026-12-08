<?php

declare(strict_types=1);

/**
 * `render_from_server` + `client_root` (#4100): a "use client" child that a
 * server component's template renders is a hydration root of its own.
 * Ported from packages/adapter-perl/t/render_from_server.t.
 *
 * The renderers below stand in for compiled templates: `child_of` places
 * the child from what the caller passed, and a client component's template
 * calls `client_root` first (a server component's, `server_root`), which
 * settles the instance's scope id.
 */

namespace Illuminate\Contracts\Support {
    if (!interface_exists(Htmlable::class)) {
        interface Htmlable
        {
        }
    }
}

namespace {
    require_once __DIR__ . '/_harness.php';
    bf_require_runtime();
    bf_reset();

    $bfsBackend = new class {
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
    };

    /** Stands in for an engine's raw-markup value. */
    final class BfsMarkup implements \Illuminate\Contracts\Support\Htmlable
    {
        public function __construct(public string $html)
        {
        }
    }

    function bfs_new_bf(): \Barefoot\BarefootJS
    {
        global $bfsBackend;
        return new \Barefoot\BarefootJS(null, ['backend' => $bfsBackend]);
    }

    /** What the host's child renderer does: the runtime places the child from what the call passed. */
    function bfs_child_of(\Barefoot\BarefootJS $caller, array $props): \Barefoot\BarefootJS
    {
        return $caller->child_of($caller, $props);
    }

    /** The id a child minted below `$parent` (in the document, outside loops) gets. */
    function bfs_child_id(string $name, string $parent): string
    {
        return \Barefoot\ScopeId::id($name, ['kind' => 'child', 'unit' => \Barefoot\ScopeId::DOCUMENT_UNIT, 'parent' => $parent, 'row' => '']);
    }

    function bfs_marker(\Barefoot\BarefootJS $bf): string
    {
        return '<b bf-s="' . $bf->scope_attr() . '" ' . $bf->hydration_attrs() . $bf->props_attr() . '></b>';
    }

    function bfs_client_renderer(string $name, ?callable $inner = null): \Closure
    {
        return function (array $props, \Barefoot\BarefootJS $caller) use ($name, $inner) {
            $child = bfs_child_of($caller, $props);
            $child->client_root($name);
            return bfs_marker($child) . ($inner ? $inner($child) : '');
        };
    }

    bf_test('a client child of a server component is its own root', function () {
        $bf = bfs_new_bf();
        $bf->_scope_id('Page_test');
        $bf->register_child_renderer('avatar', bfs_client_renderer('Avatar'));

        $out = $bf->render_from_server('avatar', ['name' => 'Ada', '_bf_slot' => 's0', 'key' => 'k1']);

        bf_assert_eq(
            $out,
            '<b bf-s="' . bfs_child_id('Avatar', 'Page_test_s0') . '" bf-r="" bf-p=\'{&#34;name&#34;:&#34;Ada&#34;}\'></b>',
            'own scope, a root, no host/slot identity, its own props without the render-only keys',
        );
    });

    bf_test('captured JSX is not serialized', function () {
        $bf = bfs_new_bf();
        $bf->_scope_id('Page_test');
        $bf->register_child_renderer('card', bfs_client_renderer('Card'));

        $out = $bf->render_from_server('card', [
            'title' => 'T',
            'children' => fn () => new BfsMarkup('<i>secret-markup</i>'),
            'header' => new BfsMarkup('<h1>x</h1>'),
            '_bf_slot' => 's0',
        ]);

        bf_assert(str_contains($out, "bf-p='{&#34;title&#34;:&#34;T&#34;}'"), 'only the data prop is in bf-p: ' . $out);
        bf_assert(preg_match('/secret-markup|children|header/', $out) === 0, 'markup the engine rendered stays out');
    });

    bf_test('a client child of a client component stays a child', function () {
        $bf = bfs_new_bf();
        $bf->_scope_id('Panel_test');
        $bf->register_child_renderer('avatar', bfs_client_renderer('Avatar'));

        $out = $bf->render_child('avatar', ['name' => 'Ada', '_bf_slot' => 's0']);

        bf_assert_eq($out, '<b bf-s="Panel_test_s0" bf-h="Panel_test" bf-m="s0"></b>');
    });

    bf_test('a nested client child does not take the outer call', function () {
        $bf = bfs_new_bf();
        $bf->_scope_id('Page_test');
        $bf->register_child_renderer('avatar', bfs_client_renderer('Avatar'));
        $bf->register_child_renderer('panel', bfs_client_renderer('Panel', function ($panel) {
            return $panel->render_child('avatar', ['name' => 'inner', '_bf_slot' => 's0']);
        }));

        $out = $bf->render_from_server('panel', ['title' => 'T', '_bf_slot' => 's0']);

        $panelId = bfs_child_id('Panel', 'Page_test_s0');
        bf_assert(str_contains($out, 'bf-s="' . $panelId . '"'), 'the panel is a root with its own scope id');
        $id = preg_quote($panelId, '/');
        bf_assert(
            preg_match('/bf-s="' . $id . '_s0" bf-h="' . $id . '" bf-m="s0"><\/b>\z/', $out) === 1,
            'its child hangs off the panel scope, as a child, without props of its own: ' . $out,
        );
        bf_assert(!str_contains($out, 'inner'), 'the inner call passes nothing to bf-p');
    });

    bf_test('a server child keeps the slot scope and its client child is a root', function () {
        $bf = bfs_new_bf();
        $bf->_scope_id('Page_test');
        $bf->register_child_renderer('avatar', bfs_client_renderer('Avatar'));
        // A server component's template: no client_root, bare bf-s, render_from_server.
        $bf->register_child_renderer('row', function (array $props, $caller) {
            $child = bfs_child_of($caller, $props);
            $child->server_root('Row');
            return '<li bf-s="' . $child->scope_attr() . '" ' . $child->hydration_attrs(false) . '>'
                . $child->render_from_server('avatar', ['name' => $props['name'], '_bf_slot' => 's0']) . '</li>';
        });

        $out = $bf->render_from_server('row', ['name' => 'Ada', 'token' => 'tok_SECRET', '_bf_slot' => 's3']);

        bf_assert_eq(
            $out,
            '<li bf-s="Page_test_s3" ><b bf-s="' . bfs_child_id('Avatar', 'Page_test_s3_s0') . '" bf-r="" bf-p=\'{&#34;name&#34;:&#34;Ada&#34;}\'></b></li>',
            'server row on its slot scope, client child a root',
        );
        bf_assert(!str_contains($out, 'tok_SECRET'), 'the server child serializes nothing');
    });

    /** A server component's template: `hydration_attrs(false)` on an element
     * root, `scope_comment(false)` on a fragment root. */
    function bfs_server_renderer(): \Closure
    {
        return function (array $props, \Barefoot\BarefootJS $caller) {
            $child = bfs_child_of($caller, $props);
            $child->server_root('Cell');
            return '<td bf-s="' . $child->scope_attr() . '" ' . $child->hydration_attrs(false) . '></td>'
                . $child->scope_comment(false) . '<i></i>' . $child->scope_comment_end();
        };
    }

    bf_test('a server child of a client component keeps its host link', function () {
        $bf = bfs_new_bf();
        $bf->_scope_id('Panel_test');
        $bf->register_child_renderer('cell', bfs_server_renderer());

        $out = $bf->render_child('cell', ['token' => 'tok_SECRET', '_bf_slot' => 's0']);

        bf_assert_eq(
            $out,
            '<td bf-s="Panel_test_s0" bf-h="Panel_test" bf-m="s0"></td>'
            . '<!--bf-scope:Panel_test_s0|h=Panel_test|m=s0--><i></i><!--bf-/scope:Panel_test_s0-->',
        );
    });

    bf_test('a server grandchild of a client component keeps a host link', function () {
        $bf = bfs_new_bf();
        $bf->_scope_id('Panel_test');
        $bf->register_child_renderer('cell', bfs_server_renderer());
        $bf->register_child_renderer('avatar', bfs_client_renderer('Avatar'));
        $bf->register_child_renderer('section', function (array $props, \Barefoot\BarefootJS $caller) {
            $child = bfs_child_of($caller, $props);
            $child->server_root('Section');
            return '<section bf-s="' . $child->scope_attr() . '" ' . $child->hydration_attrs(false) . '>'
                . $child->render_from_server('cell', ['_bf_slot' => 's0'])
                . $child->render_from_server('avatar', ['name' => 'Ada', '_bf_slot' => 's1'])
                . '</section>';
        });

        $out = $bf->render_child('section', ['_bf_slot' => 's2']);

        // The child names its host, and the grandchild does too (element and
        // comment): its id still starts with the client component's.
        bf_assert(str_starts_with($out, '<section bf-s="Panel_test_s2" bf-h="Panel_test" bf-m="s2">'), $out);
        bf_assert(
            str_contains($out, '<td bf-s="Panel_test_s2_s0" bf-h="Panel_test_s2" bf-m="s0"></td>'
                . '<!--bf-scope:Panel_test_s2_s0|h=Panel_test_s2|m=s0-->'),
            $out,
        );
        // A client child down there is still its own root, and the only one.
        bf_assert(str_contains($out, '<b bf-s="' . bfs_child_id('Avatar', 'Panel_test_s2_s1') . '" bf-r="" bf-p='), $out);
        bf_assert_eq(substr_count($out, 'bf-r'), 1);
    });

    bf_test('a server-only tree in an island names no host', function () {
        $backend = new class {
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

            public function mark_raw(string $html): string
            {
                return $html;
            }

            public function render_named(string $template, \Barefoot\BarefootJS $bf, array $vars): string
            {
                $bf->server_root($template);
                $open = '<i bf-s="' . $bf->scope_attr() . '" ' . $bf->hydration_attrs(false) . '>';
                return $template === 'Row'
                    ? $open . 'row</i>'
                    : $open . $bf->render_from_server('row', ['_bf_slot' => 's0']) . '</i>';
            }
        };
        $manifest = ['Page' => ['markedTemplate' => 'Page', 'components' => [
            'Page' => ['markedTemplate' => 'Page'],
            'Row' => ['markedTemplate' => 'Row'],
        ]]];
        $root = new \Barefoot\BarefootJS(null, ['backend' => $backend, 'manifest' => $manifest]);
        $root->_scope_id('Panel_test');
        // The island is rendered while a client component's template runs:
        // the enclosing `render_child` call is linked.
        $root->register_child_renderer('host', fn (array $props, \Barefoot\BarefootJS $caller) => (string) $root->island('Page'));

        $out = $root->render_child('host', ['_bf_slot' => 's0']);

        $page = \Barefoot\ScopeId::id('Page', ['kind' => 'root', 'unit' => \Barefoot\ScopeId::DOCUMENT_UNIT, 'path' => '']);
        bf_assert_eq($out, '<i bf-s="' . $page . '" ><i bf-s="' . $page . '_s0" >row</i></i>');
    });

    bf_test('a server child of a server component names no host', function () {
        $bf = bfs_new_bf();
        $bf->_scope_id('Page_test');
        $bf->register_child_renderer('cell', bfs_server_renderer());

        $out = $bf->render_from_server('cell', ['token' => 'tok_SECRET', '_bf_slot' => 's0']);

        bf_assert_eq($out, '<td bf-s="Page_test_s0" ></td><!--bf-scope:Page_test_s0--><i></i><!--bf-/scope:Page_test_s0-->');
    });

    bf_test('the record is cleared when the child render throws', function () {
        $bf = bfs_new_bf();
        $bf->_scope_id('Page_test');
        $bf->register_child_renderer('boom', function () {
            throw new \RuntimeException('renderer exploded');
        });
        try {
            $bf->render_from_server('boom', ['name' => 'Ada', '_bf_slot' => 's0']);
        } catch (\RuntimeException $e) {
        }
        $root = bfs_new_bf();
        $root->_scope_id('Counter_abc123');
        $root->client_root('Counter');
        bf_assert_eq($root->_scope_id(), 'Counter_abc123');
    });

    bf_test('a root client component is unchanged', function () {
        $bf = bfs_new_bf();
        $bf->_scope_id('Counter_abc123');
        $bf->_props(['initial' => '1']);

        bf_assert_eq($bf->client_root('Counter'), '');
        bf_assert_eq(bfs_marker($bf), '<b bf-s="Counter_abc123" bf-r="" bf-p=\'{&#34;initial&#34;:&#34;1&#34;}\'></b>');
    });

    return bf_finish();
}
