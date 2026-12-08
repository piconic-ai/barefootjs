use Test2::V0;
use utf8;
use File::Temp qw(tempdir);
use File::Spec;

use BarefootJS;
use BarefootJS::Backend::Xslate;

# `$bf.island(...)` called from a Kolon host template (partial adoption): the
# hashref call form, Kolon auto-escaping left off the returned markup, and a
# single `$bf.scripts()` collecting every island's script once. The component
# template mirrors what `@barefootjs/xslate` emits for `LikeButton({ id, initial })`.
my $dir = tempdir(CLEANUP => 1);
sub spew { my ($name, $body) = @_;
    open my $fh, '>:encoding(UTF-8)', File::Spec->catfile($dir, $name) or die $!;
    print $fh $body; close $fh }
spew('LikeButton.tx', <<'TX');
: my $_bf_root = $bf.client_root('LikeButton');
: my $_bf_reg0 = $bf.register_script('/client/LikeButton.js');
: my $likes = $initial;
<button bf-s="<: $bf.scope_attr() :>" <: $bf.hydration_attrs() | mark_raw :> <: $bf.props_attr() | mark_raw :>><: if ($liked) { :>♥<: } else { :>♡<: } :> <: $bf.string($likes) :></button>
TX
spew('index.tx', <<'TX');
<ul>
: for $entries -> $e {
<li><: $e.title :> <: $bf.island('LikeButton', { id => $e.id, initial => $e.likes }) :></li>
: }
</ul>
<: $bf.scripts() | mark_raw :>
TX

my $manifest = {
    LikeButton => {
        markedTemplate => 'LikeButton.tx',
        components => { LikeButton => {
            markedTemplate => 'LikeButton.tx',
            ssrDefaults    => {
                id => { propName => 'id' }, initial => { propName => 'initial' },
                liked => { value => JSON::PP::false },
            },
        } },
    },
};
my $backend = BarefootJS::Backend::Xslate->new(path => [$dir]);
my $bf = BarefootJS->new(undef, { backend => $backend, manifest => $manifest });
my $html = $backend->render_named('index', $bf, {
    entries => [{ id => 1, title => '<A>', likes => 12 }, { id => 2, title => 'B', likes => 3 }],
});

my @scopes = $html =~ /bf-s="([^"]+)"/g;
is scalar(@scopes), 2, 'two islands';
isnt $scopes[0], $scopes[1], 'distinct scope ids';
my $root = sub { BarefootJS::ScopeId::scope_id('LikeButton', { kind => 'root', unit => { kind => 'document' }, path => '' }, $_[0]) };
is \@scopes, [$root->(0), $root->(1)],
    'host-placed roots: empty call path, one occurrence per island in render order';
like $html, qr{<li>&lt;A&gt; <button bf-s="LikeButton_[0-9a-z]{6}" bf-r=""  bf-p='\{&#34;id&#34;:1,&#34;initial&#34;:12\}'>♡ 12</button></li>},
    'island markup emitted raw, host interpolation still escaped';
like $html, qr{bf-p='\{&#34;id&#34;:2,&#34;initial&#34;:3\}'>♡ 3</button>}, 'second instance';
is [$html =~ m{<script type="module" src="([^"]+)"}g], ['/client/LikeButton.js'], 'script once';

done_testing;
