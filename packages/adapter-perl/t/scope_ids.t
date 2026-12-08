use strict;
use warnings;
use utf8;

use Test2::V0;

use lib 'lib';
use BarefootJS;

# Scope ids in the runtime (spec/scope-ids.md): a root mints from its name and
# the render's occurrence number, a child from its host's slot scope and the
# row path, an instance in another unit than its host is an independent root,
# and an unsendable prop is refused at the crossing. t/scope_id_vectors.t holds
# the id arithmetic itself to the golden vectors; these tests hold the
# runtime's use of it. Ported from
# packages/adapter-jinja/python/tests/test_scope_ids.py.

{
    package StubBackend;
    sub new         { bless {}, shift }
    sub materialize { ref($_[1]) eq 'CODE' ? $_[1]->() : $_[1] }
    sub encode_json { JSON::PP->new->canonical->allow_nonref->encode($_[1]) }
}

my $DOC    = $BarefootJS::ScopeId::DOCUMENT_UNIT;
my $REGION = { kind => 'region',    id  => 'main' };
my $DOCK   = { kind => 'permanent', key => 'dock' };

# A page root no host named: its template's `client_root` mints its id.
sub new_bf { BarefootJS->new(undef, { backend => StubBackend->new }) }

# A second instance of the same render (an island, a second root).
sub sibling { my ($bf) = @_; return $bf->share_with(BarefootJS->new(undef, { backend => $bf->backend })) }

sub root_id {
    my ($name, $k) = @_;
    return BarefootJS::ScopeId::scope_id($name, { kind => 'root', unit => $DOC, path => '' }, $k // 0);
}

sub child_id {
    my ($name, $parent, $row, $unit) = @_;
    return BarefootJS::ScopeId::scope_id(
        $name, { kind => 'child', unit => $unit // $DOC, parent => $parent, row => $row // '' });
}

sub row_path { BarefootJS::ScopeId::row_path('', @_) }

# Register the component `$key` with a host-style renderer over a template that
# starts with its scope entry and renders the root element.
sub register {
    my ($bf, $key, %opt) = @_;
    my $name   = $opt{name} // ucfirst $key;
    my $client = $opt{client} // 1;
    $bf->register_child_renderer($key, sub {
        my ($props, $caller) = @_;
        my $child = $bf->child_of($caller, $props);
        if ($client) {
            $child->client_root($name, $opt{own}, $opt{reserve});
            return '<b bf-s="' . $child->scope_attr . '" ' . $child->hydration_attrs . $child->props_attr . '></b>';
        }
        $child->server_root($name, $opt{own}, $opt{reserve});
        return '<i bf-s="' . $child->scope_attr . '" ' . $child->hydration_attrs(0) . '></i>';
    });
}

subtest 'root' => sub {
    subtest 'a root mints from its name with an empty call path' => sub {
        my $bf = new_bf();
        $bf->client_root('Shell');
        is $bf->scope_attr, root_id('Shell');
    };

    subtest 'roots of one name are told apart by render order' => sub {
        my $bf = new_bf();
        my ($first, $second) = (sibling($bf), sibling($bf));
        $first->client_root('Counter');
        $second->client_root('Counter');
        is [$first->scope_attr, $second->scope_attr], [root_id('Counter', 0), root_id('Counter', 1)];
    };

    subtest 'a second render gives the same ids' => sub {
        my $render = sub {
            my $bf = new_bf();
            sibling($bf)->client_root('Counter') for 1 .. 2;
            return [sort keys %{ $bf->_used }];
        };
        is $render->(), $render->();
    };

    subtest 'a new render starts from an empty used-set' => sub {
        my @ids = map { my $bf = new_bf(); $bf->client_root('Counter'); $bf->scope_attr } 1 .. 2;
        is $ids[0], root_id('Counter', 0);
        is $ids[1], root_id('Counter', 0), 'k is 0 again: nothing is shared between renders';
    };

    subtest 'the first scope entry settles the instance' => sub {
        # A template whose roots differ names its scope where each root
        # element is written; if two render, the second changes nothing.
        my $bf = new_bf();
        $bf->client_root('Dock', $DOCK);
        my $settled = $bf->scope_attr;
        $bf->client_root('Dock');
        is $bf->scope_attr, $settled;
        is [sort keys %{ $bf->_used }], [(split /~/, $settled)[0]];
    };

    subtest 'a branch that opens a unit reserves the id of the unit it renders in' => sub {
        # A component whose root branches differ mints in the unit it renders
        # in first, and again in its branch's unit: a later instance at the
        # same position is the second of its unit, as Hono counts it.
        my $bf = new_bf();
        $bf->client_root('Shell');
        register($bf, 'pinned', name => 'Dock', own => $DOCK, reserve => 1);
        register($bf, 'plain',  name => 'Dock');
        my $slot = $bf->scope_attr . '_s0';
        my $pinned = $bf->render_child('pinned', { _bf_slot => 's0', _bf_own => 1 });
        my $plain  = $bf->render_child('plain',  { _bf_slot => 's0', _bf_own => 1 });
        like $pinned, qr/\Qbf-s="@{[ child_id('Dock', $slot, '', $DOCK) ]}"\E/, 'the branch id is minted in its own unit';
        my $second = BarefootJS::ScopeId::scope_id(
            'Dock', { kind => 'child', unit => $DOC, parent => $slot, row => '' }, 1);
        like $plain, qr/\Qbf-s="$second"\E/, 'the unit it renders in already has one reserved';
    };

    subtest 'a host-placed root whose branch opens a unit reserves the id of the unit it renders in' => sub {
        # Two islands of one varying component in one response: the one that
        # renders its permanent branch holds occurrence 0 of the document
        # unit, so the plain one is the second, as Hono counts it.
        my $bf = new_bf();
        my ($pinned, $plain) = (sibling($bf), sibling($bf));
        $pinned->client_root('Dock', $DOCK, 1);
        $plain->client_root('Dock');
        is $pinned->scope_attr, BarefootJS::ScopeId::scope_id('Dock', { kind => 'root', unit => $DOCK, path => '' }, 0);
        is $plain->scope_attr, root_id('Dock', 1);
    };

    subtest 'a scope id set by hand is kept' => sub {
        my $bf = new_bf();
        $bf->_scope_id('Widget_test');
        $bf->client_root('Widget');
        is $bf->scope_attr, 'Widget_test';
    };
};

subtest 'child' => sub {
    my $host = sub { my $bf = new_bf(); $bf->client_root('Host'); return $bf };

    subtest 'a slotted child of a client host takes the host slot scope and link' => sub {
        my $bf = $host->();
        register($bf, 'note');
        my $html = $bf->render_child('note', { _bf_slot => 's0' });
        my $host_id = $bf->scope_attr;
        like $html, qr/\Qbf-s="${host_id}_s0" bf-h="$host_id" bf-m="s0"\E/;
        unlike $html, qr/bf-r/;
    };

    subtest 'a row root mints from the row path and keeps the link' => sub {
        my $bf = $host->();
        register($bf, 'note');
        my @htmls;
        for my $key (qw(a b)) {
            $bf->row_push($key);
            push @htmls, $bf->render_child('note', { _bf_slot => 's0', _bf_own => 1 });
            $bf->row_pop;
        }
        my $host_id = $bf->scope_attr;
        for my $i (0, 1) {
            my $key = (qw(a b))[$i];
            my $id  = child_id('Note', "${host_id}_s0", row_path($key));
            like $htmls[$i], qr/\Qbf-s="$id" bf-h="$host_id" bf-m="s0"\E/;
        }
    };

    subtest 'an integer key and its string are one row' => sub {
        my $bf = $host->();
        register($bf, 'note');
        my @htmls;
        for my $key (10, '10') {
            $bf->row_push($key);
            push @htmls, $bf->render_child('note', { _bf_own => 1 });
            $bf->row_pop;
        }
        # Both mint the same base, so the second is the next occurrence.
        my $first = child_id('Note', $bf->scope_attr, row_path(10));
        like $htmls[0], qr/\Qbf-s="$first"\E/;
        unlike $htmls[1], qr/\Qbf-s="$first"\E/;
    };

    subtest 'a nested loop extends the row path' => sub {
        my $bf = $host->();
        register($bf, 'note');
        $bf->row_push('outer');
        $bf->row_push(3);
        my $html = $bf->render_child('note', { _bf_own => 1 });
        $bf->row_pop for 1 .. 2;
        my $id = child_id('Note', $bf->scope_attr, row_path('outer', 3));
        like $html, qr/\Qbf-s="$id"\E/;
    };

    subtest 'a loop that counts its kept rows gives each the index after filtering' => sub {
        my $bf = $host->();
        register($bf, 'note');
        $bf->row_count_reset('l0');
        my @htmls;
        for my $source (0 .. 3) {
            next if $source == 1;    # the filter drops the second source row
            $bf->row_push_counted('l0');
            push @htmls, $bf->render_child('note', { _bf_own => 1 });
            $bf->row_pop;
        }
        my @ids = map { child_id('Note', $bf->scope_attr, row_path($_)) } 0 .. 2;
        like $htmls[$_], qr/\Qbf-s="$ids[$_]"\E/, "kept row $_ is row $_" for 0 .. 2;
    };

    subtest 'row_next hands out each index once and restarts with the loop' => sub {
        my $bf = $host->();
        is [map { $bf->row_next('l0') } 1 .. 3], [0, 1, 2];
        $bf->row_count_reset('l0');
        is $bf->row_next('l0'), 0;
        is $bf->row_next('l1'), 0, 'another loop counts on its own';
    };

    subtest 'a non-finite row key is refused' => sub {
        my $bf = $host->();
        for my $bad (9**9**9, -(9**9**9), 9**9**9 - 9**9**9) {
            like dies { $bf->row_push($bad) }, qr/must be finite/;
        }
    };

    subtest 'a child of a server component mints below the scope' => sub {
        my $bf = $host->();
        register($bf, 'note');
        my $html = $bf->render_from_server('note', { _bf_slot => 's1' });
        my $id = child_id('Note', $bf->scope_attr . '_s1');
        like $html, qr/\Qbf-s="$id" bf-r=""\E/;
    };
};

subtest 'unit' => sub {
    my $host = sub { my $bf = new_bf(); $bf->client_root('Shell'); return $bf };

    subtest 'a child in a region is an independent root' => sub {
        my $bf = $host->();
        register($bf, 'note');
        my $html = $bf->render_child('note', { label => 'Ada', _bf_slot => 's0', _bf_unit => $bf->region_unit('main') });
        my $host_id = $bf->scope_attr;
        my $id = child_id('Note', "${host_id}_s0", '', $REGION);
        like $html, qr/\Qbf-s="$id"\E/;
        like $html, qr/\Qbf-call="${host_id}_s0"\E/;
        like $html, qr/bf-r=""/;
        unlike $html, qr/bf-h=|bf-m=/;
        like $html, qr/bf-p='\{&#34;label&#34;:&#34;Ada&#34;\}'/;
    };

    subtest 'a child in a permanent node carries its key' => sub {
        my $bf = $host->();
        register($bf, 'note');
        my $html = $bf->render_child('note', { _bf_slot => 's0', _bf_unit => $bf->permanent_unit('dock') });
        my $id = child_id('Note', $bf->scope_attr . '_s0', '', $DOCK);
        like $html, qr/\Qbf-s="$id"\E/;
    };

    subtest 'children of that unit stay in it' => sub {
        my $bf = $host->();
        register($bf, 'note');
        $bf->register_child_renderer('panel', sub {
            my ($props, $caller) = @_;
            my $child = $bf->child_of($caller, $props);
            $child->client_root('Panel');
            my $inner = $child->render_child('note', { _bf_slot => 's0' });
            return '<div bf-s="' . $child->scope_attr . '">' . $inner . '</div>';
        });
        my $html = $bf->render_child('panel', { _bf_slot => 's0', _bf_unit => $bf->region_unit('main') });
        my $panel = child_id('Panel', $bf->scope_attr . '_s0', '', $REGION);
        # In the panel's own unit, the note adopts the panel's slot scope, with the panel as its host.
        like $html, qr/\Q<b bf-s="${panel}_s0" bf-h="$panel" bf-m="s0">\E/;
    };

    subtest 'a root element that opens a unit makes its component a root' => sub {
        my $bf = $host->();
        register($bf, 'dock', own => $DOCK);
        my $html = $bf->render_child('dock', { _bf_slot => 's0' });
        my $id = child_id('Dock', $bf->scope_attr . '_s0', '', $DOCK);
        like $html, qr/\Qbf-s="$id"\E/;
        like $html, qr/bf-r/;
    };

    subtest 'a permanent key that is empty opens no unit' => sub {
        my $bf = $host->();
        is $bf->permanent_unit('', undef), undef;
        is $bf->permanent_unit(undef, ''), undef;
        is $bf->permanent_unit('', 'fallback'), { kind => 'permanent', key => 'fallback' };
    };

    subtest 'a server component stays in its hosts unit' => sub {
        my $bf = $host->();
        register($bf, 'note', client => 0);
        my $html = $bf->render_child('note', { _bf_slot => 's0' });
        my $id = $bf->scope_attr . '_s0';
        like $html, qr/\Qbf-s="$id"\E/;
    };
};

subtest 'unsendable props' => sub {
    my $bf = new_bf();
    $bf->client_root('Shell');
    register($bf, 'note');

    subtest 'a signal crossing a unit is refused' => sub {
        my $err = dies {
            $bf->render_child('note', {
                _bf_slot => 's0', _bf_unit => $bf->region_unit('main'), _bf_unsendable => [['count', 'signal']],
            });
        };
        like $err, qr/<Note> is rendered in the region "main", outside the unit of 'Shell'/;
        like $err, qr/'count' \(signal\)/;
    };

    subtest 'every marked prop is named, in the order the compiler gave' => sub {
        my $err = dies {
            $bf->render_child('note', {
                _bf_slot => 's0', _bf_unit => $bf->region_unit('main'),
                _bf_unsendable => [['total', 'memo'], ['count', 'reactive-read']],
            });
        };
        like $err, qr/'total' \(memo\), 'count' \(reactive-read\)/;
    };

    subtest 'the same props inside the unit are fine' => sub {
        my $html = $bf->render_child('note', { _bf_slot => 's0', _bf_unsendable => [['count', 'signal']] });
        like $html, qr/bf-h=/;
    };

    subtest 'a server component refuses nothing: it initializes no JS of its own' => sub {
        my $server = new_bf();
        $server->client_root('Shell');
        register($server, 'note', client => 0);
        my $html = $server->render_child('note', {
            _bf_slot => 's0', _bf_unit => $server->region_unit('main'), _bf_unsendable => [['count', 'signal']],
        });
        my $id = child_id('Note', $server->scope_attr . '_s0', '', $REGION);
        like $html, qr/\Qbf-s="$id"\E/, 'minted in the region, as a child of the slot scope';
        unlike $html, qr/bf-h=|bf-m=/, 'no host link across the unit';
    };
};

done_testing;
