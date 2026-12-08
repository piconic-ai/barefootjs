use Test2::V0;
use utf8;

# `bf->island(...)` from a host template the app owns (partial adoption): two
# instances of one component and one of another, placed in ordinary markup,
# each a separate hydration root, with one `bf->scripts` in the layout.
#
# The component templates mirror what `@barefootjs/mojolicious` emits for
# `LikeButton({ id, initial })` (a `liked` signal local, an `initial`-seeded
# `likes` signal) and `Counter({ start = 5 })`.

use FindBin qw($Bin);
use lib "$Bin/../lib";

use Mojo::File qw(tempdir);
use Mojo::JSON qw(encode_json false);
use Mojolicious::Lite;
use Test::Mojo;

my $dir = tempdir;
$dir->child('LikeButton.html.ep')->spew(<<'EP', 'UTF-8');
% bf->client_root('LikeButton');
% bf->register_preload('/client/runtime.js');
% bf->register_script('/client/LikeButton.js');
% my $likes = $initial;
<button class="like" bf-s="<%= bf->scope_attr %>" <%== bf->hydration_attrs %> <%== bf->props_attr %> bf="s2">\
% if ($liked) {
<%= '♥' %>\
% } else {
<%= '♡' %>\
% }
<%= ' ' %><%== bf->text_start("s1") %><%= bf->string($likes) %><%== bf->text_end %></button>
EP
$dir->child('Counter.html.ep')->spew(<<'EP', 'UTF-8');
% bf->client_root('Counter');
% bf->register_preload('/client/runtime.js');
% bf->register_script('/client/Counter.js');
% my $count = $start;
<button class="counter" bf-s="<%= bf->scope_attr %>" <%== bf->hydration_attrs %> <%== bf->props_attr %>><%= bf->string($count) %></button>
EP
my $defaults = {
    LikeButton => {
        id      => { propName => 'id' },
        initial => { propName => 'initial' },
        liked   => { value => false },
    },
    Counter => { start => { propName => 'start', value => 5 } },
};
$dir->child('manifest.json')->spew(encode_json({
    map {
        my $name = $_;
        ($name => {
            markedTemplate => "$name.html.ep",
            ssrDefaults    => $defaults->{$name},
            components     => { $name => { markedTemplate => "$name.html.ep", ssrDefaults => $defaults->{$name} } },
        })
    } keys %$defaults
}));

plugin 'BarefootJS' => { manifest_path => $dir->child('manifest.json')->to_string };
app->renderer->paths([$dir->to_string]);
push @{ app->renderer->classes }, 'main';

my @entries = ({ id => 1, title => 'First', likes => 12 }, { id => 2, title => 'Second', likes => 3 });
get '/' => sub { my $c = shift; $c->render(template => 'index', entries => \@entries) };

my $t = Test::Mojo->new;
my $html = $t->get_ok('/')->status_is(200)->tx->res->body;
utf8::decode($html);

my @scopes = $html =~ /bf-s="([^"]+)"/g;
is scalar(@scopes), 3, 'three islands rendered';
is scalar(keys %{ { map { $_ => 1 } @scopes } }), 3, 'every island has its own bf-s';
like $scopes[0], qr/^LikeButton_[0-9a-z]{6}$/, 'scope id is <Name>_<suffix>';
is $scopes[0], BarefootJS::ScopeId::scope_id('LikeButton', { kind => 'root', unit => { kind => 'document' }, path => '' }, 0),
    'a host-placed island is a root with an empty call path';
is $scopes[1], BarefootJS::ScopeId::scope_id('LikeButton', { kind => 'root', unit => { kind => 'document' }, path => '' }, 1),
    'the next island of that name is the next occurrence, in render order';

like $html, qr/bf-p='\{&#34;id&#34;:1,&#34;initial&#34;:12\}'/, 'first instance bf-p';
like $html, qr/bf-p='\{&#34;id&#34;:2,&#34;initial&#34;:3\}'/, 'second instance bf-p';
like $html, qr{♡ <!--bf:s1-->12<!--/-->}, 'first instance rendered with its own value';
like $html, qr{♡ <!--bf:s1-->3<!--/-->}, 'second instance rendered with its own value';
like $html, qr{class="counter"[^>]*bf-r=""[^>]*>5</button>}, 'omitted prop takes its ssrDefaults value';
unlike $html, qr/bf-p='[^']*'[^>]*class="counter"|class="counter"[^>]*bf-p=/, 'no props, no bf-p';

like $html, qr{<article><h2>First</h2>\n<button}, 'host markup untouched around the island';
my @scripts = $html =~ m{<script type="module" src="([^"]+)"}g;
is \@scripts, ['/client/LikeButton.js', '/client/Counter.js'], 'each client script once';
my @preloads = $html =~ m{<link rel="modulepreload" crossorigin href="([^"]+)"}g;
is \@preloads, ['/client/runtime.js'], 'shared preload once';

# An island rendered before a manifest page's own render does not consume
# the page-level auto-init (the page still gets its scope id and defaults). The
# island and the page are one render: the page's Counter is the first Counter
# of its own render, as the island's LikeButton is the first of its name.
get '/page' => sub {
    my $c = shift;
    $c->stash(aside => $c->bf->island('LikeButton', id => 9, initial => 1));
    $c->render(template => 'Counter');
};
$t->get_ok('/page')->status_is(200)->content_like(qr{class="counter" bf-s="Counter_[0-9a-z]{6}" bf-r=""\s*>5</button>});

like dies { app->build_controller->bf->island('Missing') },
    qr/island "Missing" is not a component in the build manifest/, 'unknown component dies';

done_testing;

__DATA__
@@ index.html.ep
% layout 'host';
% for my $e (@$entries) {
<article><h2><%= $e->{title} %></h2>
<%= bf->island('LikeButton', id => $e->{id}, initial => $e->{likes}) %>
</article>
% }
<%= bf->island('Counter') %>

@@ layouts/host.html.ep
<!doctype html><html><body><%= content %>
<%== bf->scripts %>
</body></html>
