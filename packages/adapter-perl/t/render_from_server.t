use strict;
use warnings;
use utf8;

use Test2::V0;

use lib 'lib';
use BarefootJS;

# render_from_server + client_root (#4100): a "use client" child that a
# server component's template renders is a hydration root of its own. Ported
# from packages/adapter-jinja/python/tests/test_render_from_server.py.
#
# The renderers below stand in for compiled templates: a client component's
# template calls `client_root` first, a server component's never does.

{
    package StubBackend;
    sub new         { bless {}, shift }
    sub materialize { ref($_[1]) eq 'CODE' ? $_[1]->() : $_[1] }
    # Sorted keys, strings only: enough for the payloads these cases pass.
    sub encode_json {
        my ($self, $data) = @_;
        return '{' . join(',', map { qq{"$_":"$data->{$_}"} } sort keys %$data) . '}';
    }
}
{
    package Mojo::ByteStream;
    sub new { my ($class, $s) = @_; bless \$s, $class }
}

sub new_bf { BarefootJS->new(undef, { backend => StubBackend->new }) }

# What the host's child renderer does: a child instance on the caller's slot.
sub child_of {
    my ($caller, $props) = @_;
    my $child = new_bf();
    my $slot = $props->{_bf_slot};
    $child->_scope_id($caller->_scope_id . '_' . $slot);
    $child->_is_child(1);
    $child->_bf_parent($caller->_scope_id);
    $child->_bf_mount($slot);
    $child->_child_renderers($caller->_child_renderers);
    return $child;
}

sub marker {
    my ($bf) = @_;
    return '<b bf-s="' . $bf->scope_attr . '" ' . $bf->hydration_attrs . $bf->props_attr . '></b>';
}

sub client_renderer {
    my ($name, $inner) = @_;
    return sub {
        my ($props, $caller) = @_;
        my $child = child_of($caller, $props);
        $child->client_root($name);
        return marker($child) . ($inner ? $inner->($child) : '');
    };
}

subtest 'a client child of a server component is its own root' => sub {
    my $bf = new_bf();
    $bf->_scope_id('Page_test');
    $bf->register_child_renderer('avatar', client_renderer('Avatar'));

    my $out = $bf->render_from_server('avatar', name => 'Ada', _bf_slot => 's0', key => 'k1');

    like $out, qr/\A<b bf-s="Avatar_\d{6}" bf-r="" bf-p='\{&#34;name&#34;:&#34;Ada&#34;\}'><\/b>\z/,
        'own scope, a root, no host/slot identity, its own props without the render-only keys';
};

subtest 'captured JSX is not serialized' => sub {
    my $bf = new_bf();
    $bf->_scope_id('Page_test');
    $bf->register_child_renderer('card', client_renderer('Card'));

    my $out = $bf->render_from_server(
        'card',
        title    => 'T',
        children => sub { Mojo::ByteStream->new('<i>secret-markup</i>') },
        header   => Mojo::ByteStream->new('<h1>x</h1>'),
        _bf_slot => 's0',
    );

    like $out, qr/bf-p='\{&#34;title&#34;:&#34;T&#34;\}'/, 'only the data prop is in bf-p';
    unlike $out, qr/secret-markup|children|header/, 'markup the engine rendered stays out';
};

subtest 'a client child of a client component stays a child' => sub {
    my $bf = new_bf();
    $bf->_scope_id('Panel_test');
    $bf->register_child_renderer('avatar', client_renderer('Avatar'));

    my $out = $bf->render_child('avatar', name => 'Ada', _bf_slot => 's0');

    is $out, '<b bf-s="Panel_test_s0" bf-h="Panel_test" bf-m="s0"></b>', 'slot identity, no bf-r, no bf-p';
};

subtest 'a nested client child does not take the outer call' => sub {
    my $bf = new_bf();
    $bf->_scope_id('Page_test');
    $bf->register_child_renderer('avatar', client_renderer('Avatar'));
    $bf->register_child_renderer('panel', client_renderer('Panel', sub {
        my ($panel) = @_;
        return $panel->render_child('avatar', name => 'inner', _bf_slot => 's0');
    }));

    my $out = $bf->render_from_server('panel', title => 'T', _bf_slot => 's0');

    my ($panel_id) = $out =~ /bf-s="(Panel_\d{6})"/;
    ok $panel_id, 'the panel is a root with its own scope id';
    like $out, qr/bf-s="\Q$panel_id\E_s0" bf-h="\Q$panel_id\E" bf-m="s0"><\/b>\z/,
        'its child hangs off the panel scope, as a child, without props of its own';
    unlike $out, qr/inner/, 'the inner call passes nothing to bf-p';
};

subtest 'a server child keeps the slot scope and its client child is a root' => sub {
    my $bf = new_bf();
    $bf->_scope_id('Page_test');
    $bf->register_child_renderer('avatar', client_renderer('Avatar'));
    # A server component's template: no client_root, bare bf-s, render_from_server.
    $bf->register_child_renderer('row', sub {
        my ($props, $caller) = @_;
        my $child = child_of($caller, $props);
        return '<li bf-s="' . $child->scope_attr . '">'
            . $child->render_from_server('avatar', name => $props->{name}, _bf_slot => 's0') . '</li>';
    });

    my $out = $bf->render_from_server('row', name => 'Ada', token => 'tok_SECRET', _bf_slot => 's3');

    like $out, qr/\A<li bf-s="Page_test_s3"><b bf-s="Avatar_\d{6}" bf-r="" bf-p='\{&#34;name&#34;:&#34;Ada&#34;\}'><\/b><\/li>\z/,
        'server row on its slot scope, client child a root';
    unlike $out, qr/tok_SECRET/, 'the server child serializes nothing';
};

subtest 'a root client component is unchanged' => sub {
    my $bf = new_bf();
    $bf->_scope_id('Counter_abc123');
    $bf->_props({ initial => '1' });

    is $bf->client_root('Counter'), '', 'returns the empty string';
    is marker($bf), q{<b bf-s="Counter_abc123" bf-r="" bf-p='{&#34;initial&#34;:&#34;1&#34;}'></b>},
        'scope id and props are the ones the host set';
};

done_testing;
