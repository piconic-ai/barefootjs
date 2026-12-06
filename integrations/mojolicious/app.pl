#!/usr/bin/env perl
use Mojolicious::Lite -signatures;
# `lib` is populated by scripts/copy-plugin.pl at build time (used in the
# container); `../../packages/adapter-mojolicious/lib` is the workspace source (used
# in local dev). Both are listed so either location resolves.
use lib 'lib', '../../packages/adapter-mojolicious/lib';
use Mojo::JSON qw(true false encode_json decode_json);
use Mojo::ByteStream qw(b);
use Mojo::Util qw(xml_escape);

# Load BarefootJS plugin
plugin 'BarefootJS';

# URL prefix the app is mounted under. Defaults to /integrations/mojolicious so
# the app is deploy-ready for barefootjs.dev/integrations/mojolicious.
my $BASE_PATH = $ENV{BASE_PATH} // '/integrations/mojolicious';
app->defaults(base_path => $BASE_PATH);
# Default title so routes that render the `default` layout without setting one
# (e.g. /counter) don't trip strict-vars on `<%= $title %>` under modern
# Mojolicious. Routes that set their own title override this.
app->defaults(title => 'BarefootJS + Mojolicious Example');

# Dev-only browser auto-reload (no-op in production). The companion snippet
# is emitted in the layout below via `bf_dev_snippet`. The plugin registers
# its route at the app root, so the endpoint must include $BASE_PATH
# explicitly.
plugin 'BarefootJS::DevReload' => { endpoint => "$BASE_PATH/_bf/reload" };

# Static file roots: dist/ for generated client JS and templates; ../shared
# for design-system stylesheets shared across all example backends.
app->static->paths->[0] = app->home->child('dist');
push @{app->static->paths}, app->home->child('../shared');

# Template directory
app->renderer->paths->[0] = app->home->child('dist/templates');

# In development mode, disable template caching so edits picked up by
# `bun run build:watch` reload on each request without restarting the server.
# Production mode (MOJO_MODE=production) keeps the default cache for speed.
if (app->mode eq 'development') {
    app->renderer->cache->max_keys(0);
}

# ---------------------------------------------------------------------------
# Per-session in-memory todo storage
#
# Each browser gets an opaque session id via a cookie scoped to $BASE_PATH;
# %sessions keys on that id so one visitor's list is never visible to
# another. LRU-bounded so memory usage stays predictable.
# ---------------------------------------------------------------------------

use constant {
    SESSION_COOKIE     => 'bf_session',
    SESSION_TTL_SEC    => 60 * 60 * 24 * 30, # 30d
    SESSION_STORE_MAX  => 1000,
};

# Explicit Cache-Control for routes confirmed session-free (no cookie/session
# access anywhere in the handler). Setting this here makes the route
# cacheable by integrations/shared/lib/cache-control.ts's withCacheControl
# regardless of whether the visitor's browser happens to still be sending a
# stale bf_session cookie (its Path is the whole $BASE_PATH, not scoped to
# /todos, so once a visitor has ever hit /todos it rides along on every
# request to this integration). Must match HTML_CACHE_CONTROL there verbatim.
use constant CACHEABLE_CACHE_CONTROL => 'public, max-age=3600, stale-while-revalidate=86400';

my %sessions;          # id => { todos => [...], next_id => N }
my @session_order;     # ids in access order, oldest at index 0

sub seed_todos {
    return [
        { id => 1, text => 'Setup project',     done => false, editing => false },
        { id => 2, text => 'Create components', done => false, editing => false },
        { id => 3, text => 'Write tests',       done => true,  editing => false },
    ];
}

sub new_session_id {
    # 16 bytes of /dev/urandom, hex-encoded (32 chars). Fall back to a
    # time+rand combo if urandom is unavailable — good enough for a demo.
    if (open my $fh, '<:raw', '/dev/urandom') {
        read $fh, my $bytes, 16;
        close $fh;
        return unpack 'H*', $bytes if length $bytes == 16;
    }
    return sprintf '%d-%d', time, int(rand(2 ** 31));
}

sub get_session ($c) {
    my $id = $c->cookie(SESSION_COOKIE);
    unless (defined $id && length $id && exists $sessions{$id}) {
        unless (defined $id && length $id) {
            $id = new_session_id();
            $c->cookie(
                SESSION_COOKIE,
                $id,
                {
                    path     => $BASE_PATH,
                    httponly => 1,
                    samesite => 'Lax',
                    max_age  => SESSION_TTL_SEC,
                },
            );
        }
        if (!exists $sessions{$id}) {
            $sessions{$id} = { todos => seed_todos(), next_id => 4 };
            push @session_order, $id;
            # Evict oldest if over capacity.
            while (scalar @session_order > SESSION_STORE_MAX) {
                my $oldest = shift @session_order;
                delete $sessions{$oldest};
            }
        }
    }
    else {
        # Touch LRU: move to back of access order.
        @session_order = grep { $_ ne $id } @session_order;
        push @session_order, $id;
    }
    return $sessions{$id};
}

# ---------------------------------------------------------------------------
# Build manifest: each component's `ssrDefaults` (#3251)
# ---------------------------------------------------------------------------

# The build manifest -- a plain build artifact (dist/templates/manifest.json)
# -- lists each component's `ssrDefaults`: the template vars a render needs
# bound, each with its static fallback and, for a prop, the prop it comes
# from. `render_component` and the blog helpers below derive a component's
# vars from it, so a route passes a prop once (as `props`) and no signal
# default by hand.
my $MANIFEST = do {
    my $f = app->home->child('dist/templates/manifest.json');
    -r $f ? decode_json($f->slurp) : {};
};

# Component name -> its `ssrDefaults`. A source file with several components
# (Toggle.tsx: ToggleItem + Toggle) lists each under `components`, and its
# file-level `ssrDefaults` belong to only one of them, so the per-component
# entry wins.
my %SSR_DEFAULTS;
for my $entry (values %$MANIFEST) {
    next unless ref $entry eq 'HASH' && ref $entry->{components} eq 'HASH';
    for my $name (keys %{ $entry->{components} }) {
        my $component = $entry->{components}{$name};
        $SSR_DEFAULTS{$name} = $component->{ssrDefaults}
            if ref $component eq 'HASH' && $component->{ssrDefaults};
    }
}
for my $name (keys %$MANIFEST) {
    my $entry = $MANIFEST->{$name};
    $SSR_DEFAULTS{$name} //= $entry->{ssrDefaults} if ref $entry eq 'HASH';
}

# A component's template vars derived from its `ssrDefaults`: the caller's
# prop where one is given, the static default otherwise.
sub ssr_vars ($component, $props) {
    my $defaults = $SSR_DEFAULTS{$component} or return ();
    return BarefootJS::_derive_stash_from_defaults($defaults, $props // {});
}

# ---------------------------------------------------------------------------
# Helper: set up bf and render a component
# ---------------------------------------------------------------------------

helper render_component => sub ($c, $component, %opts) {
    my $title    = $opts{title}    // "$component - BarefootJS";
    my $heading  = $opts{heading}  // '';
    my $stash    = $opts{stash}    // {};
    my $children = $opts{children} // {};
    my $props    = $opts{props};     # JSON-serializable props for bf-p attribute

    # Root vars: the component's ssrDefaults applied to `props`, then the
    # route's `stash` on top (#3251).
    my %vars = (ssr_vars($component, $props), %$stash);
    for my $key (keys %vars) {
        $c->stash($key => $vars{$key});
    }

    my $bf = $c->bf;
    my $scope_id = $component . '_' . BarefootJS::scope_id_suffix();
    $bf->_scope_id($scope_id);

    # Set props for bf-p attribute (used by client JS for hydration)
    $bf->_props($props) if $props;

    # Register child component renderers
    my $signal_inits = $opts{signal_init} // {};
    for my $child_name (keys %$children) {
        my $child_template = $children->{$child_name};
        my $child_init = $signal_inits->{$child_name};
        $bf->register_child_renderer($child_name, sub {
            my ($props) = @_;
            my $parent_bf = $c->stash->{'bf.instance'};
            my $child_bf = BarefootJS->new($c, {});
            # Use slot ID from IR for scope (client JS uses $c(__scope, 'sN') to find children)
            # Falls back to child component name + random suffix for loop children
            my $slot_id = delete $props->{_bf_slot};
            my $child_scope = $slot_id
                ? $scope_id . '_' . $slot_id
                : $child_template . '_' . BarefootJS::scope_id_suffix();
            $child_bf->_scope_id($child_scope);
            $child_bf->_is_child(1);
            # Share script collector with parent
            $child_bf->_scripts($parent_bf->_scripts);
            $child_bf->_script_seen($parent_bf->_script_seen);
            # Shares the SAME arrayref as `_scripts` above (#3119): an
            # `ssrPortalOwnerScope`-flagged element (DialogContent,
            # DropdownMenuContent, PopoverContent, the explicit `<Portal>`
            # component) inside a hand-registered child like this one needs
            # to reach the SAME collector the layout reads back via
            # `bf->portals`.
            $child_bf->_portal_elements($parent_bf->_portal_elements);

            # The child's ssrDefaults applied to its props, then the props
            # themselves, then the route's `signal_init` for a signal whose
            # initial value the manifest cannot express statically.
            my %defaults = ssr_vars($child_template, $props);
            my %extra = $child_init ? $child_init->($props) : ();

            $c->stash->{'bf.instance'} = $child_bf;
            my $html = $c->render_to_string(
                template => $child_template, %defaults, %$props, %extra,
            );
            $c->stash->{'bf.instance'} = $parent_bf;
            chomp $html;
            return $html;
        });
    }

    $c->stash(title => $title, heading => $heading);
    $c->render(template => $component, layout => 'default');
};

# ---------------------------------------------------------------------------
# Routes (grouped under $BASE_PATH)
# ---------------------------------------------------------------------------

my $r = app->routes->under($BASE_PATH);

# Proxy static asset URLs that include the base-path prefix into the standard
# static paths. Mojolicious's built-in static serving does not support URL
# prefixes natively, so we forward /$BASE_PATH/client/* and
# /$BASE_PATH/styles/* to reply->static.
$r->get('/client/*asset' => sub ($c) {
    $c->reply->static('client/' . ($c->stash('asset') // '')) or $c->reply->not_found;
});
$r->get('/styles/*asset' => sub ($c) {
    $c->reply->static('styles/' . ($c->stash('asset') // '')) or $c->reply->not_found;
});

$r->get('/' => sub ($c) {
    $c->res->headers->cache_control(CACHEABLE_CACHE_CONTROL);
    $c->stash(
        title     => 'BarefootJS + Mojolicious Example',
        heading   => 'BarefootJS + Mojolicious Example',
        back_href => '',
    );
    $c->render(template => 'home', layout => 'default');
});

$r->get('/counter' => sub ($c) {
    $c->res->headers->cache_control(CACHEABLE_CACHE_CONTROL);
    $c->stash(heading => 'Counter Component');
    $c->render(template => 'Counter', layout => 'default');
});

$r->get('/toggle' => sub ($c) {
    $c->res->headers->cache_control(CACHEABLE_CACHE_CONTROL);
    my $items = [
        { label => 'Setting 1', defaultOn => \1 },
        { label => 'Setting 2', defaultOn => \0 },
        { label => 'Setting 3', defaultOn => \0 },
    ];
    $c->render_component('Toggle',
        children    => { toggle_item => 'ToggleItem' },
        signal_init => {
            toggle_item => sub {
                my ($props) = @_;
                return (on => ($props->{defaultOn} // 0));
            },
        },
        props => { toggleItems => $items },
        heading => 'Toggle Component',
    );
});

# Partial adoption: an app-owned template (`islands.html.ep`, not compiled by
# BarefootJS) embeds compiled components with `bf->island`. Each call is its
# own hydration root; the layout's one `bf->scripts` emits every island's
# scripts once.
$r->get('/islands' => sub ($c) {
    $c->res->headers->cache_control(CACHEABLE_CACHE_CONTROL);
    $c->stash(heading => 'Islands in a host template');
    $c->render(template => 'islands', layout => 'default', toggle_items => [
        { label => 'Setting 1', defaultOn => true },
        { label => 'Setting 2', defaultOn => false },
    ]);
});

$r->get('/form' => sub ($c) {
    $c->res->headers->cache_control(CACHEABLE_CACHE_CONTROL);
    $c->render_component('Form',
        props   => {},
        stash   => { accepted => 0 },
        heading => 'Form Example',
    );
});

$r->get('/reactive-props' => sub ($c) {
    $c->res->headers->cache_control(CACHEABLE_CACHE_CONTROL);
    $c->render_component('ReactiveProps',
        children => { reactive_child => 'ReactiveChild' },
        props    => {},
        stash    => { count => 0, doubled => 0 },
        heading  => 'Reactive Props Test',
    );
});

$r->get('/conditional-return' => sub ($c) {
    $c->res->headers->cache_control(CACHEABLE_CACHE_CONTROL);
    $c->render_component('ConditionalReturn',
        props => { variant => '' },
        stash => { count => 0 },
        heading => 'Conditional Return Example',
    );
});

$r->get('/conditional-return-link' => sub ($c) {
    $c->res->headers->cache_control(CACHEABLE_CACHE_CONTROL);
    $c->render_component('ConditionalReturn',
        props => { variant => 'link' },
        stash => { count => 0 },
        heading => 'Conditional Return Example (Link)',
    );
});

$r->get('/todos' => sub ($c) {
    my $session = get_session($c);
    my @current_todos = map { {%$_} } @{ $session->{todos} };  # shallow copy
    my $done_count = scalar grep { $_->{done} } @current_todos;

    $c->render_component('TodoApp',
        children => { todo_item => 'TodoItem' },
        props    => { initialTodos => \@current_todos },
        stash    => {
            todos     => \@current_todos,
            newText   => '',
            filter    => 'all',
            doneCount => $done_count,
        },
    );
});

$r->get('/todos-ssr' => sub ($c) {
    my $session = get_session($c);
    my @current_todos = map { {%$_} } @{ $session->{todos} };
    my $done_count = scalar grep { $_->{done} } @current_todos;

    $c->render_component('TodoAppSSR',
        children => { todo_item => 'TodoItem' },
        props    => { initialTodos => \@current_todos },
        stash    => {
            todos     => \@current_todos,
            newText   => '',
            filter    => 'all',
            doneCount => $done_count,
        },
    );
});

# The createQuery / createMutation todo app. `initialTodos` seeds its query
# (mode A): the list is rendered here, and the client sends no request on
# mount. Writes go through the API below and re-fetch the list.
$r->get('/todos-query' => sub ($c) {
    my $session = get_session($c);
    my @current_todos = map { {%$_} } @{ $session->{todos} };

    $c->render_component('QueryTodoApp',
        title    => 'TodoMVC (createQuery) - BarefootJS',
        children => { query_todo_item => 'QueryTodoItem' },
        props    => { initialTodos => \@current_todos },
        stash    => {
            newText => '',
            filter  => 'all',
        },
    );
});

$r->get('/props-reactivity' => sub ($c) {
    $c->res->headers->cache_control(CACHEABLE_CACHE_CONTROL);
    $c->render_component('PropsReactivityComparison',
        children => {
            props_style_child        => 'PropsStyleChild',
            destructured_style_child => 'DestructuredStyleChild',
        },
        signal_init => {
            props_style_child => sub {
                my ($props) = @_;
                return (displayValue => ($props->{value} // 0) * 10);
            },
            destructured_style_child => sub {
                my ($props) = @_;
                return (displayValue => ($props->{value} // 0) * 10);
            },
        },
        props   => {},
        stash   => { count => 1 },
        heading => 'Props Reactivity Comparison',
    );
});

$r->get('/portal' => sub ($c) {
    $c->res->headers->cache_control(CACHEABLE_CACHE_CONTROL);
    $c->render_component('PortalExample',
        props   => {},
        stash   => { open => 0 },
        heading => 'Portal Example',
    );
});

# A server component with client islands (#4100): `ServerIslands` has no
# "use client", so `token` and `user.email` stay on the server. Only the
# values it passes to its client children are sent.
$r->get('/server-islands' => sub ($c) {
    $c->res->headers->cache_control(CACHEABLE_CACHE_CONTROL);
    $c->render_component('ServerIslands',
        children => {
            island_counter        => 'IslandCounter',
            island_theme_provider => 'IslandThemeProvider',
            island_theme_label    => 'IslandThemeLabel',
            island_dialog         => 'IslandDialog',
            server_islands_note   => 'ServerIslandsNote',
        },
        stash => {
            token => 'tok_4100_SECRET',
            user  => { name => 'Ada', email => 'ada@example.test' },
            theme => 'dark',
            items => [
                { id => 'a', label => 'first',  count => 10 },
                { id => 'b', label => 'second', count => 20 },
                { id => 'c', label => 'third',  count => 30 },
            ],
        },
        heading => 'Server component with client islands',
    );
});

# ---------------------------------------------------------------------------
# AI Chat — SSE Streaming Example
# ---------------------------------------------------------------------------

my @ai_responses = (
    "[Dummy response] This text is streaming one character at a time via SSE. In production, replace /api/ai-chat with a real LLM API.",
    "[Dummy response] BarefootJS compiles JSX to Mojolicious templates + client JS. Signals drive reactivity on any backend.",
    "[Dummy response] SSE (Server-Sent Events) lets the server push data to the client over a single HTTP connection.",
    "[Dummy response] The Mojolicious backend streams each character with a 30ms delay to simulate token-by-token LLM output.",
    "[Dummy response] Out-of-Order Streaming SSR and interactive SSE streaming are two different features of BarefootJS.",
);

$r->get('/ai-chat' => sub ($c) {
    $c->res->headers->cache_control(CACHEABLE_CACHE_CONTROL);
    $c->render_component('AIChatInteractive',
        title   => 'AI Chat — SSE Streaming (Mojolicious)',
        heading => 'AI Chat — SSE Streaming',
        stash   => {
            messages      => [],
            input         => '',
            streamingText => '',
            isStreaming   => 0,
            extra_css     => qq{<link rel="stylesheet" href="$BASE_PATH/styles/ai-chat.css">},
        },
    );
});

$r->get('/api/ai-chat' => sub ($c) {
    my $text = $ai_responses[int(rand(scalar @ai_responses))];
    my @chars = split //, $text;

    $c->res->headers->content_type('text/event-stream');
    $c->res->headers->cache_control('no-cache');
    $c->res->headers->connection('keep-alive');

    my $i = 0;
    my $timer_id;
    $c->on(finish => sub { Mojo::IOLoop->remove($timer_id) if $timer_id });
    $timer_id = Mojo::IOLoop->recurring(0.03 => sub ($loop) {
        if ($i < scalar @chars) {
            my $char = $chars[$i++];
            $c->write('data: ' . encode_json($char) . "\n\n");
        } else {
            Mojo::IOLoop->remove($timer_id);
            undef $timer_id;
            $c->write("data: [DONE]\n\n" => sub { $c->finish });
        }
    });
});

# ---------------------------------------------------------------------------
# Todo API
# ---------------------------------------------------------------------------

$r->get('/api/todos' => sub ($c) {
    my $session = get_session($c);
    $c->render(json => $session->{todos});
});

$r->post('/api/todos' => sub ($c) {
    my $session = get_session($c);
    my $input = $c->req->json;
    my $todo = {
        id      => $session->{next_id}++,
        text    => $input->{text},
        done    => false,
        editing => false,
    };
    push @{ $session->{todos} }, $todo;
    $c->render(json => $todo, status => 201);
});

# The two list-wide writes of /todos-query, one request each. Registered
# before the `:id` routes so `completed` is not captured as an id.
$r->put('/api/todos' => sub ($c) {
    my $session = get_session($c);
    my $input = $c->req->json;
    return $c->render(json => { error => 'invalid input' }, status => 400)
        unless ref $input eq 'HASH';
    my $done = $input->{done} ? true : false;
    $_->{done} = $done for @{ $session->{todos} };
    $c->render(json => $session->{todos});
});

$r->delete('/api/todos/completed' => sub ($c) {
    my $session = get_session($c);
    $session->{todos} = [ grep { !$_->{done} } @{ $session->{todos} } ];
    $c->rendered(204);
});

$r->put('/api/todos/:id' => sub ($c) {
    my $session = get_session($c);
    my $id = $c->param('id');
    my $input = $c->req->json;
    for my $todo (@{ $session->{todos} }) {
        if ($todo->{id} == $id) {
            $todo->{text} = $input->{text} if exists $input->{text};
            $todo->{done} = $input->{done} ? true : false if exists $input->{done};
            return $c->render(json => $todo);
        }
    }
    $c->render(json => { error => 'not found' }, status => 404);
});

$r->delete('/api/todos/:id' => sub ($c) {
    my $session = get_session($c);
    my $id = $c->param('id');
    $session->{todos} = [ grep { $_->{id} != $id } @{ $session->{todos} } ];
    $c->rendered(204);
});

$r->post('/api/todos/reset' => sub ($c) {
    my $session = get_session($c);
    $session->{todos}   = seed_todos();
    $session->{next_id} = 4;
    $c->rendered(200);
});

# ---------------------------------------------------------------------------
# Blog — the @barefootjs/router showcase (mojolicious)
#
# Mirrors integrations/hono/blog.tsx: a region-shell layout (header +
# ThemeToggle in the shell, a hand-authored sidebar region `nav:0` + the
# compiled <PageShell> nested content regions in the main column) whose islands
# are the shared blog components in ../shared/blog, compiled by this
# integration's Vite build (vite.config.ts). The client router
# (client/router-entry.ts, its bundled URL resolved into
# $BLOG_ASSETS->{RouterEntry}) swaps only the content region on navigation.
#
# No import map is needed (unlike the pre-Vite build): the router bundle's
# @barefootjs/client/runtime import and every compiled island's own
# @barefootjs/client import are ordinary ESM imports Rollup/Vite resolve
# through their real module graph, collapsing into ONE shared chunk (build)
# or ONE cached module (dev) automatically — a single reactive runtime
# instance without any hand-wired specifier redirection. That this
# hand-written wiring could simply be deleted is the point of the
# Vite-based design, not an incidental cleanup.
#
# Unlike Hono — where the whole page is one JSX tree — there is no server JSX
# here: the page is composed in Perl from individually-rendered island
# templates (`blog_island`), each sharing the request's script collector so
# `bf->scripts` emits the full set once.
#
# searchParams() SSR (router v0.5): the derived `params` / `visible` memos of
# PostList are not statically lowerable to a template-string adapter, so their
# SSR defaults are null (the same class of limitation the Go adapter has). We
# seed `params` from the request query (correct sort/tag labels on the server)
# and seed `visible` with the full item list as a graceful fallback; the client
# re-derives the sorted/filtered list from `searchParams()` on hydration.
# ---------------------------------------------------------------------------

# The Vite-generated asset map (dist/bf-assets.json, written by
# `@barefootjs/mojolicious/vite`'s `afterEmit` hook) — resolves a
# hand-written, non-component script entry's bundled URL (dev: Vite origin
# URL; production: content-hashed manifest path). Read once at startup:
# there is no compile step needing the URL baked in ahead of time — a fresh
# copy lands under gitignored dist/ on every build (dev AND production).
my $BLOG_ASSETS = do {
    my $f = app->home->child('dist/bf-assets.json');
    -r $f ? decode_json($f->slurp) : {};
};
my $BLOG_DATA = do {
    my $f = app->home->child('dist/blog-data.json');
    -r $f ? decode_json($f->slurp) : { posts => [], listItems => [], allTags => [] };
};

# Register a renderer for a flat (non-`ui/*`) child component the build manifest
# knows about (`post_list_item` → PostListItem, `reader_toolbar` → ReaderToolbar).
# Mirrors the closure `register_components_from_manifest` builds for UI-registry
# entries: a fresh child scope chained off the caller's slot, the shared script
# collector + renderer registry, and the manifest's ssrDefaults seeded (the
# caller's matching prop wins).
sub _register_blog_child ($c, $parent_bf, $slot, $component, $extra_seed = {}) {
    my $entry = $MANIFEST->{$component} or return;
    my $defaults = $entry->{ssrDefaults};
    $parent_bf->register_child_renderer($slot, sub {
        my ($props, $caller) = @_;
        my $host = $caller // $parent_bf;
        my $host_scope = $host->_scope_id;
        my $child = BarefootJS->new($c, { backend => $parent_bf->backend });
        my $slot_id  = delete $props->{_bf_slot};
        my $data_key = delete $props->{key};
        $child->_data_key($data_key) unless BarefootJS::Undefined::is_nullish($data_key);
        $child->_scope_id($slot_id ? $host_scope . '_' . $slot_id : $component . '_' . BarefootJS::scope_id_suffix());
        $child->_is_child(1);
        if ($slot_id) { $child->_bf_parent($host_scope); $child->_bf_mount($slot_id) }
        $child->_child_renderers($parent_bf->_child_renderers);
        $child->_scripts($parent_bf->_scripts);
        $child->_script_seen($parent_bf->_script_seen);
        # Shares the SAME arrayref as `_scripts` above (#3119) so a portal-
        # owning element nested inside this child reaches the same
        # collector the page root reads back via `bf->portals`.
        $child->_portal_elements($parent_bf->_portal_elements);
        my %extra = $defaults
            ? BarefootJS::_derive_stash_from_defaults($defaults, $props) : ();
        # Per-child SSR seeds the static extractor can't supply (e.g. NowPlaying's
        # `Math` → `{ min => 0 }` for the progress-bar width).
        my $html = $parent_bf->backend->render_named(
            $component, $child, { %extra, %$extra_seed, %$props });
        chomp $html;
        return $html;
    });
}

# Render a single top-level island template to an HTML string. The island gets
# its own scope id but shares the request bf's script collector + renderer
# registry, so multiple islands compose into one page and `bf->scripts` emits
# the union once.
#
#   $props    — the component's props. Serialised into `bf-p` (so the client
#               hydration sees them) AND fed to SSR as template vars. PostList's
#               `visible()` memo reactively reads `props.items`, so these MUST
#               reach the client, not just the server.
#   $extra    — SSR-only template vars: the derived memo / getter values that
#               are not statically lowerable (`params`, `visible`, the
#               sort/tag class+href scalars). The client re-derives these from
#               `searchParams()` on hydration, so they stay out of `bf-p`.
#   $children — slot key → child template to register for this island's nested
#               `render_child` calls.
helper blog_island => sub ($c, $component, $props = {}, $extra = {}, $children = {}) {
    my $root = $c->bf;
    my $bf = BarefootJS->new($c, { backend => $root->backend });
    $bf->_scope_id($component . '_' . BarefootJS::scope_id_suffix());
    $bf->_props($props) if %$props;
    $bf->_scripts($root->_scripts);
    $bf->_script_seen($root->_script_seen);
    $bf->_child_renderers($root->_child_renderers);
    # Shares the SAME arrayref as `_scripts` above (#3119): an
    # `ssrPortalOwnerScope`-flagged element inside this island needs to
    # reach the SAME collector `_blog_page` reads back via `$root->portals`.
    $bf->_portal_elements($root->_portal_elements);
    # Each child is `slot => 'Template'` or `slot => ['Template', \%extra_seed]`.
    for my $slot (keys %$children) {
        my $spec = $children->{$slot};
        my ($tpl, $seed) = ref($spec) eq 'ARRAY' ? @$spec : ($spec, {});
        _register_blog_child($c, $bf, $slot, $tpl, $seed);
    }
    my $defaults = ($MANIFEST->{$component} // {})->{ssrDefaults};
    my %seed = $defaults
        ? BarefootJS::_derive_stash_from_defaults($defaults, $props) : ();
    # `%seed` first, then props (provide `$items`/`$tags`/`$base`), then `%extra`
    # (the computed `params`/`visible`/… override the seeded nulls).
    return $root->backend->render_named($component, $bf, { %seed, %$props, %$extra });
};

# Assemble the full region-shell page around already-rendered content HTML.
sub _blog_page ($c, $title, $base, $content_html) {
    my $theme   = $c->blog_island('ThemeToggle');
    my $sidebar = $c->blog_island('Sidebar');
    my $shell   = $c->blog_island(
        'PageShell',
        {},                                       # no client props
        { children => b($content_html) },         # SSR-only: the page content
        { reader_toolbar => 'ReaderToolbar' },
    );
    my $router_entry = $BLOG_ASSETS->{RouterEntry} // '';
    my $scripts = $c->bf->scripts;
    # #3119: `$c->bf` is the shared render-tree anchor every island above
    # closes over, so an `ssrPortalOwnerScope`-flagged element anywhere in
    # that tree registers its markup with it rather than returning it
    # inline -- flush it here (same outlet the layout template now wires
    # in via `<%== bf->portals %>`) or it would be silently dropped from
    # the page instead of rendered.
    my $portals = $c->bf->portals;
    my $esc_title = xml_escape($title);
    return <<"HTML";
<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>$esc_title</title>
<link rel="stylesheet" href="$BASE_PATH/styles/blog.css">
</head>
<body>
<header class="shell">
<a class="shell-brand" href="$base">\x{1F4F0} Barefoot Blog</a>
<div class="shell-island">$theme</div>
</header>
<div class="layout">
<aside bf-region="nav:0">$sidebar</aside>
<main>$shell</main>
</div>
$portals
$scripts
<script type="module" src="$router_entry"></script>
</body>
</html>
HTML
}

my $r_blog = $r;

# Index — PostList + NowPlaying in the content region. NowPlaying lives on the
# index too (data-bf-permanent) so the router moves the same live node between
# the list and a post.
$r_blog->get('/blog' => sub ($c) {
    $c->res->headers->cache_control(CACHEABLE_CACHE_CONTROL);
    my $sort  = $c->param('sort') // 'date';
    my $tag   = $c->param('tag')  // '';
    my $base  = "$BASE_PATH/blog";
    my $items = $BLOG_DATA->{listItems};
    my $post_list = $c->blog_island(
        'PostList',
        # Client props (→ bf-p): `visible()` re-derives from these on every
        # `searchParams()` change, so they must reach the client.
        { items => $items, tags => $BLOG_DATA->{allTags}, base => $base },
        {
            # SSR-only derived values. `params` is seeded from the request query
            # for correct server-side labels; `visible` falls back to the full
            # list (the client re-sorts/filters on hydration). The per-link sort
            # /tag class+href getters collapse to one SSR scalar each (the
            # compiler can't tell `sortClass('date')` from `sortClass('title')`
            # statically), so seed neutral defaults — the client sets the
            # correct active highlight + hrefs per link from `searchParams()`.
            params    => { sort => $sort, tag => $tag },
            visible   => $items,
            sortClass => 'sort',
            sortHref  => $base,
            tagClass  => 'tag',
            tagHref   => $base,
            # `bf->query($root, ...)`'s first arg is the plain base-URL STRING
            # every per-link sort/tag href builds against (see
            # BarefootJS.pm's `query`, and integrations/php's/integrations/
            # flask's identical `'root' => $base` seed) -- unrelated to the
            # Vite migration, but was missing here, so every PostList render
            # died with "Global symbol '$root' requires explicit package
            # name" the first time this route was exercised against a real
            # perl/Mojolicious (previously always skipped in `bun test`).
            root      => $base,
        },
        { post_list_item => 'PostListItem' },
    );
    my $now = $c->blog_island('NowPlaying', {}, { Math => { min => 0 } });
    my $title = length $tag ? "#$tag \x{2014} Barefoot Blog" : "Barefoot Blog \x{2014} Latest posts";
    $c->render(text => _blog_page($c, $title, $base, $post_list . $now), format => 'html');
});

$r_blog->get('/blog/posts/:slug' => sub ($c) {
    my $slug  = $c->param('slug');
    # Sort newest-first (the index's default display order) so the article pager
    # walks down the list the reader is browsing; the corpus is authored oldest-first.
    my $posts = [ sort { $b->{date} cmp $a->{date} } @{ $BLOG_DATA->{posts} } ];
    my ($i) = grep { $posts->[$_]{slug} eq $slug } 0 .. $#$posts;
    return $c->reply->not_found unless defined $i;
    $c->res->headers->cache_control(CACHEABLE_CACHE_CONTROL);
    my $p    = $posts->[$i];
    my $prev = $i > 0        ? $posts->[$i - 1] : undef;
    my $next = $i < $#$posts ? $posts->[$i + 1] : undef;
    my $base = "$BASE_PATH/blog";
    # The whole article is the shared <PostArticle> island; the interactive
    # widgets are its nested children (NowPlaying needs Math seeded for the
    # progress-bar width).
    my $content = $c->blog_island(
        'PostArticle',
        {
            slug => $p->{slug}, title => $p->{title}, date => $p->{date},
            tags => $p->{tags}, body => $p->{body},
            position => $i + 1, total => scalar(@$posts), base => $base,
            prevSlug  => $prev ? $prev->{slug}  : undef,
            prevTitle => $prev ? $prev->{title} : undef,
            nextSlug  => $next ? $next->{slug}  : undef,
            nextTitle => $next ? $next->{title} : undef,
        },
        {},
        {
            like_button   => 'LikeButton',
            reading_timer => 'ReadingTimer',
            now_playing   => [ 'NowPlaying', { Math => { min => 0 } } ],
        },
    );
    $c->render(
        text   => _blog_page($c, "$p->{title} \x{2014} Barefoot Blog", $base, $content),
        format => 'html',
    );
});

app->start;

__DATA__

@@ layouts/default.html.ep
% my $bp = stash('base_path') // '';
<!DOCTYPE html>
<html lang="en" class="dark">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title><%= $title %></title>
    <link rel="stylesheet" href="<%= $bp %>/styles/tokens.css">
    <link rel="stylesheet" href="<%= $bp %>/styles/layout.css">
    <link rel="stylesheet" href="<%= $bp %>/styles/components.css">
    <link rel="stylesheet" href="<%= $bp %>/styles/todo-app.css">
    % my $extra_css = stash('extra_css') // '';
    % if ($extra_css) {
    <%== $extra_css %>
    % }
</head>
<body>
    %= include 'partials/site_header'
    % if ($heading) {
    <h1><%= $heading %></h1>
    % }
    <div id="app"><%= content %></div>
    % # Subpages link back to the example list ($bp/); the list page itself
    % # passes back_href => '' to suppress the link (the header breadcrumb
    % # already navigates up to /integrations).
    % my $back_href = stash('back_href') // "$bp/";
    % if ($back_href ne '') {
    <p><a href="<%= $back_href %>">← Back</a></p>
    % }
    <%== bf->portals %>
    <%== bf->scripts %>
    <%== bf_dev_snippet %>
</body>
</html>

@@ partials/site_header.html.ep
<header class="bf-header">
    <div class="bf-header-inner">
        <a href="https://barefootjs.dev" class="bf-header-logo" aria-label="BarefootJS">
            <span class="bf-header-logo-img" role="img" aria-hidden="true"></span>
        </a>
        <div class="bf-header-sep"></div>
        <nav class="bf-header-crumbs" aria-label="Breadcrumb">
            <a href="/integrations" class="bf-header-link">Integrations</a>
            <span class="bf-header-crumb-sep" aria-hidden="true">/</span>
            <span class="bf-header-current" aria-current="page">Mojolicious</span>
        </nav>
    </div>
</header>

@@ islands.html.ep
<section class="islands-host">
    <p class="host-note">This markup belongs to the app's own template.</p>
    <div class="island-slot" data-slot="a"><%= bf->island('Counter', { initial => 3 }) %></div>
    <div class="island-slot" data-slot="b"><%= bf->island('Counter', { initial => 10 }) %></div>
    <div class="island-slot" data-slot="c"><%= bf->island('Toggle', { toggleItems => $toggle_items }) %></div>
</section>

@@ home.html.ep
% my $bp = stash('base_path') // '';
<p>This example demonstrates server-side rendering with Mojolicious and BarefootJS.</p>
<ul>
    <li><a href="<%= $bp %>/counter">Counter</a></li>
    <li><a href="<%= $bp %>/toggle">Toggle</a></li>
    <li><a href="<%= $bp %>/islands">Islands in a host template</a></li>
    <li><a href="<%= $bp %>/todos">Todo (@client)</a></li>
    <li><a href="<%= $bp %>/todos-ssr">Todo (no @client markers)</a></li>
    <li><a href="<%= $bp %>/todos-query">Todo (createQuery / createMutation)</a></li>
    <li><a href="<%= $bp %>/ai-chat">AI Chat (SSE Streaming)</a></li>
    <li><a href="<%= $bp %>/blog">Blog (@barefootjs/router - partial navigation)</a></li>
</ul>
