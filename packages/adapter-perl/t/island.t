use strict;
use warnings;
use utf8;

use Test2::V0;

use lib 'lib';
use BarefootJS;

# `island($name, %props)`: render a compiled component as a self-contained
# hydration root inside a template the host app renders itself. A recording
# backend stands in for the engine: `render_named` captures what the island
# is rendered with, and `mark_raw` tags the returned HTML so the test can see
# it came back as the engine's raw-HTML value.
{
    package RecordingBackend;
    sub new { bless { calls => [] }, shift }
    sub materialize { ref $_[1] eq 'CODE' ? $_[1]->() : $_[1] }
    sub encode_json { JSON::PP->new->canonical->allow_nonref->encode($_[1]) }
    sub mark_raw { bless { html => $_[1] }, 'RawHTML' }
    sub render_named {
        my ($self, $name, $bf, $vars) = @_;
        push @{ $self->{calls} }, { name => $name, bf => $bf, vars => {%$vars} };
        # A compiled template starts by settling its scope id (`client_root`).
        my ($component) = $name =~ m{([^/]+)\z};
        $bf->client_root($component);
        $bf->register_script("/assets/$name.js");
        return '<div bf-s="' . $bf->scope_attr . '"' . $bf->props_attr . '>' . ($vars->{label} // '') . "</div>\n";
    }
}

my $manifest = {
    LikeButton => {
        markedTemplate => 'LikeButton.html.ep',
        ssrDefaults    => {
            id      => { propName => 'id' },
            initial => { propName => 'initial', value => 0 },
            liked   => { value => JSON::PP::false },
        },
        components => {
            LikeButton => {
                markedTemplate => 'LikeButton.html.ep',
                ssrDefaults    => {
                    id      => { propName => 'id' },
                    initial => { propName => 'initial', value => 0 },
                    liked   => { value => JSON::PP::false },
                },
            },
        },
    },
    # A second component exported from another source file (`Toggle.tsx`).
    Toggle => {
        markedTemplate => 'Toggle.html.ep',
        components => {
            Toggle     => { markedTemplate => 'Toggle.html.ep' },
            ToggleItem => {
                markedTemplate => 'ToggleItem.html.ep',
                ssrDefaults    => { on => { propName => 'defaultOn', value => JSON::PP::false } },
            },
        },
    },
    'ui/badge/index' => { markedTemplate => 'templates/ui/badge/index.html.ep' },
    # A component built under a subdirectory (`widgets/Chip.tsx`).
    'widgets/Chip' => {
        markedTemplate => 'widgets/Chip.html.ep',
        components     => { Chip => { markedTemplate => 'widgets/Chip.html.ep' } },
    },
};

sub new_root {
    my ($backend, %config) = @_;
    return BarefootJS->new(undef, { backend => $backend, manifest => $manifest, %config });
}

subtest 'each instance gets its own scope, props and defaults' => sub {
    my $backend = RecordingBackend->new;
    my $root = new_root($backend);

    my $a = $root->island('LikeButton', id => 1, initial => 12);
    my $b = $root->island('LikeButton', { id => 2, initial => 3 });
    my $t = $root->island('ToggleItem', label => 'x');

    is ref $a, 'RawHTML', 'returned as the engine raw-HTML value';
    my @calls = @{ $backend->{calls} };
    is [map { $_->{name} } @calls], [qw(LikeButton LikeButton ToggleItem)],
        'template resolved from the manifest, including a non-primary export';

    my @scopes = map { $_->{bf}->_scope_id } @calls;
    like $scopes[0], qr/^LikeButton_[0-9a-z]{6}$/, 'scope id is <Name>_<suffix>';
    isnt $scopes[0], $scopes[1], 'two instances of one component get distinct scope ids';
    is $scopes[0], BarefootJS::ScopeId::scope_id('LikeButton', { kind => 'root', unit => { kind => 'document' }, path => '' }, 0),
        'a host-placed root has an empty call path and k = 0';
    is $scopes[1], BarefootJS::ScopeId::scope_id('LikeButton', { kind => 'root', unit => { kind => 'document' }, path => '' }, 1),
        'the second island of that name gets the next occurrence, in render order';

    like $a->{html}, qr/bf-p='\{&#34;id&#34;:1,&#34;initial&#34;:12\}'/, 'bf-p carries the first instance props';
    like $b->{html}, qr/bf-p='\{&#34;id&#34;:2,&#34;initial&#34;:3\}'/, 'bf-p carries the second instance props';
    unlike $a->{html}, qr/\n$/, 'trailing newline chomped';

    is $calls[0]{vars}{initial}, 12, 'caller prop reaches the template';
    ok !$calls[0]{vars}{liked}, 'signal local seeded from ssrDefaults';
    is $calls[2]{vars}{on}, JSON::PP::false, 'aliased prop absent -> its static default';
    ok defined $calls[0]{vars}{searchParams}, 'searchParams reader seeded';
    is $calls[0]{bf}->_is_child, 0, 'an island is a hydration root (bf-r)';
};

subtest 'collectors are shared with the instance island() was called on' => sub {
    my $backend = RecordingBackend->new;
    my $root = new_root($backend);
    $root->island('LikeButton', id => 1);
    $root->island('LikeButton', id => 2);
    $root->island('ToggleItem');
    is $root->scripts,
        qq{<script type="module" src="/assets/LikeButton.js"></script>\n}
      . qq{<script type="module" src="/assets/ToggleItem.js"></script>},
        'each script emitted once on the root';
    ok $root->_child_renderers->{badge}, 'manifest child renderers registered for nested render_child';
};

subtest 'manifest components (same file or imported) become child renderers' => sub {
    my $backend = RecordingBackend->new;
    my $root = new_root($backend);
    $root->island('Toggle', toggleItems => []);
    my $toggle_item = $root->_child_renderers->{toggle_item};
    ok $toggle_item, 'ToggleItem (same source file as Toggle) registered as toggle_item';
    $toggle_item->({ defaultOn => JSON::PP::true }, $root);
    my $child = $backend->{calls}[-1];
    is $child->{name}, 'ToggleItem', 'the sibling renders its own template';
    is $child->{vars}{on}, JSON::PP::true, 'with its own ssrDefaults';
    ok $root->_child_renderers->{like_button}, 'a component from another source file is registered too';
    ok $root->_child_renderers->{badge}, 'the ui registry still registers under its slot key';
    $root->_child_renderers->{chip}->({}, $root);
    my $chip = $backend->{calls}[-1];
    is $chip->{name}, 'widgets/Chip', 'a subdirectory component loads its build path';
    ok $chip->{bf}->_recv, 'a child renderer places it (`child_of`), its template then names the component';

    my $other = new_root($backend);
    my $kept = sub { 'kept' };
    $other->register_child_renderer(toggle_item => $kept);
    $other->island('Toggle', toggleItems => []);
    is $other->_child_renderers->{toggle_item}, $kept, 'a renderer the request already holds is kept';
};

subtest 'a server-only tree in an island names no host' => sub {
    {
        package ServerTreeBackend;
        our @ISA = ('RecordingBackend');
        sub render_named {
            my ($self, $name, $bf, $vars) = @_;
            $bf->server_root($name);
            my $open = '<i bf-s="' . $bf->scope_attr . '" ' . $bf->hydration_attrs(0) . '>';
            return $open . 'row</i>' if $name eq 'Row';
            return $open . $bf->render_from_server('row', _bf_slot => 's0') . '</i>';
        }
    }
    my $backend = ServerTreeBackend->new;
    my $root = BarefootJS->new(undef, {
        backend  => $backend,
        manifest => { Page => { markedTemplate => 'Page', components => {
            Page => { markedTemplate => 'Page' }, Row => { markedTemplate => 'Row' } } } },
    });

    # As if a client component's template were rendering: an enclosing
    # `render_child` call is linked, and an enclosing `render_from_server`
    # call holds props. The island takes neither.
    local $BarefootJS::LINKED = 1;
    local $BarefootJS::ISLAND_PROPS = { leaked => 1 };
    my $html = $root->island('Page')->{html};

    like $html, qr/^<i bf-s="Page_[0-9a-z]{6}" ><i bf-s="Page_[0-9a-z]{6}_s0" >row<\/i><\/i>$/, 'no bf-h, no bf-m';
};

subtest 'an omitted prop is reported as not passed' => sub {
    my $backend = RecordingBackend->new;
    my $root = new_root($backend);
    $root->island('LikeButton', id => 1);
    my $island = $backend->{calls}[0]{bf};
    is $island->passed('id'), 1, 'a passed prop';
    is $island->passed('initial'), 0, 'an omitted prop';
};

subtest 'an unknown component dies loudly' => sub {
    my $root = new_root(RecordingBackend->new);
    like dies { $root->island('Nope') }, qr/island "Nope" is not a component in the build manifest/;
};

subtest 'manifest as a coderef; no manifest renders by name' => sub {
    my $backend = RecordingBackend->new;
    my $root = BarefootJS->new(undef, { backend => $backend, manifest => sub { $manifest } });
    $root->island('ToggleItem');
    is $backend->{calls}[0]{name}, 'ToggleItem', 'coderef manifest resolved';

    my $bare = BarefootJS->new(undef, { backend => $backend });
    $bare->island('Widget', n => 1);
    is $backend->{calls}[1]{name}, 'Widget', 'without a manifest the name is the template';
    is $backend->{calls}[1]{vars}{n}, 1, 'props still become template vars';
};

done_testing;
