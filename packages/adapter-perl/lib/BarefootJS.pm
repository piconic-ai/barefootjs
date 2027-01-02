package BarefootJS;
our $VERSION = "0.47.1";
use strict;
use warnings;
use utf8;
use feature 'signatures';
no warnings 'experimental::signatures';

use B ();
use JSON::PP ();
use POSIX ();
use Time::Local ();
use Scalar::Util qw(blessed looks_like_number refaddr weaken);
use BarefootJS::Undefined ();
use BarefootJS::Evaluator ();

# JS `undefined` (BarefootJS/Undefined.pm); Perl's `undef` is JS `null`. A
# props hashref has JS's four states for a prop: the key left out (absent),
# `$BarefootJS::UNDEF` (present `undefined`), `undef` (`null`) and a value.
# `UNDEF` is `defined` in Perl's sense and `//` keeps it, so every nullish
# test in this runtime goes through `_nullish` (`is_nullish`), never
# `defined` / `//`.
our $UNDEF = $BarefootJS::Undefined::UNDEF;
sub _undef_p { BarefootJS::Undefined::is_undefined($_[0]) }
sub _nullish { BarefootJS::Undefined::is_nullish($_[0]) }

# The default of a helper's optional argument: the call passed none. JS
# reads an omitted argument as `undefined`, so `_omitted` accepts `UNDEF`
# too; an explicit `undef` is JS `null`, which each helper coerces like any
# other value (`[1, 2].slice(0, null)` is `[]`).
my $OMITTED = \'omitted';
sub _omitted { return (ref $_[0] && refaddr($_[0]) == refaddr($OMITTED)) || _undef_p($_[0]) ? 1 : 0 }

# JS ToString / ToNumber for a helper argument (a needle, a separator, a
# count), which spell `null` / `undefined` as JS does (`"null"` / 0,
# `"undefined"` / NaN); `string` / `number` are the display helpers.
sub _js_string { BarefootJS::Evaluator::_to_string($_[0]) }
sub _js_number { BarefootJS::Evaluator::_to_number($_[0]) }

# NOTE: This runtime is template-engine-agnostic AND framework-agnostic by
# design, so it can ship as a standalone CPAN distribution. It depends only on
# core Perl (subroutine signatures + the hand-rolled minimal accessor base
# below — no Mojo::Base, no Class::Tiny). Every operation that depends on *how*
# a template is rendered — JSON marshalling, raw-string marking, JSX-children
# materialisation, and named-template rendering — is delegated to a pluggable
# `backend` (see BarefootJS::Backend::Mojo for the reference Mojolicious
# implementation), which is the only component that pulls in the Mojo
# distribution, and only when it is actually used.

# ---------------------------------------------------------------------------
# Minimal accessor base (no Mojo::Base / Class::Tiny dependency)
# ---------------------------------------------------------------------------
#
# Generates read/write accessors with optional lazy defaults so the runtime
# stays free of any non-core OO base. Semantics mirror the Mojo::Base `has`
# this class used to inherit: a getter returns the stored value (building it
# from the default on first access if unset); a setter stores the value and
# returns $self for chaining. A default is either a plain scalar or a coderef
# invoked as `$default->($self)` (for per-instance refs like `[]` / `{}` and
# the lazily-required Mojo backend).
my %ATTR_DEFAULT = (
    _scripts         => sub { [] },
    _script_seen     => sub { {} },
    _preloads        => sub { [] },
    _preload_seen    => sub { {} },
    _portal_elements => sub { [] },
    _child_renderers => sub { {} },
    _is_child        => 0,
    # The scope-id state (spec/scope-ids.md, "Scope ids" below): the id bases
    # one render has minted (shared by reference with every child and island
    # of the render), the unit this instance renders in, the row keys of the
    # loops its template is in, and whether its scope entry already ran.
    _used            => sub { {} },
    _unit            => sub { $BarefootJS::ScopeId::DOCUMENT_UNIT },
    _row_base        => '',
    _row_keys        => sub { [] },
    _row_counts      => sub { {} },
    _entered         => 0,
    # Lazily fall back to the Mojo reference backend so a bare-blessed
    # instance (the pure-function unit tests) and the historical
    # `BarefootJS->new($c, ...)` callers keep working unchanged. A non-Mojo
    # host injects its own backend via `BarefootJS->new($c, { backend => $b })`
    # and never triggers this require — keeping the core load Mojo-free.
    backend          => sub {
        require BarefootJS::Backend::Mojo;
        return BarefootJS::Backend::Mojo->new;
    },
);

# c            — Mojolicious controller (kept for back-compat accessors)
# config       — plugin / instance config
# backend      — the template-engine seam (#engine-abstraction)
# _scope_id    — addressable scope id
# _bf_parent / _bf_mount — slot identity when this scope is slot-attached
# _props       — props serialised into bf-p / the scope comment
# _data_key    — keyed-loop-item key, emitted as data-key on the scope root
# _used / _unit / _recv / _row_base / _row_keys / _call_site / _entered —
#                scope-id state (see "Scope ids")
for my $attr (qw(
    c config backend
    _scripts _script_seen _preloads _preload_seen _portal_elements _scope_id _is_child _bf_parent _bf_mount _props
    _data_key _child_renderers
    _used _unit _recv _row_base _row_keys _row_counts _call_site _entered
)) {
    no strict 'refs';
    *{"BarefootJS::$attr"} = sub {
        my $self = shift;
        if (@_) { $self->{$attr} = shift; return $self; }
        if (!exists $self->{$attr} && exists $ATTR_DEFAULT{$attr}) {
            my $d = $ATTR_DEFAULT{$attr};
            $self->{$attr} = ref($d) eq 'CODE' ? $d->($self) : $d;
        }
        return $self->{$attr};
    };
}

sub new ($class, $c, $config = {}) {
    # Build (or accept an injected) rendering backend. The default Mojo
    # backend wraps the controller and honours an optional `json_encoder`
    # override so a host can swap in a faster XS JSON implementation
    # without subclassing. A caller targeting another template engine
    # passes its own backend via `$config->{backend}`.
    my $backend = $config->{backend};
    unless ($backend) {
        require BarefootJS::Backend::Mojo;
        $backend = BarefootJS::Backend::Mojo->new(
            c => $c,
            ($config->{json_encoder}
                ? (json_encoder => $config->{json_encoder})
                : ()),
        );
    }
    my $self = bless {
        c       => $c,
        config  => $config,
        backend => $backend,
    }, $class;
    # Hold the controller weakly. Mojolicious stashes this bf instance under
    # `$c->stash->{'bf.instance'}`, so a strong bf -> controller back-reference
    # closes a per-request cycle ($c -> stash -> bf -> $c) that Perl's
    # refcount GC cannot reclaim, leaking one controller + bf + child-renderer
    # closures per request. The controller owns (outlives) the per-request bf,
    # so the weak ref stays valid for the whole render. Callers that need the
    # controller to outlive the bf instance independently must keep their own
    # strong reference (the normal Mojo request scope already does).
    weaken($self->{c}) if defined $c;
    return $self;
}

# search_params($query = '')
#
# Build a request-scoped reader for the reactive searchParams() environment
# signal (router v0.5, #1922) from a raw query string. Callable as a class or
# instance method — the invocant is unused.
#
# The `require` lives here so consumers (the Mojo plugin, the Xslate host, the
# test harness, generated render scripts) reach BarefootJS::SearchParams through
# the BarefootJS object they already hold, never `use`-ing it directly — the
# same lazy-load seam the Mojo backend uses above. The compiled template reads
# the returned object via `$searchParams->get('key')`.
sub search_params ($invocant, $query = '') {
    require BarefootJS::SearchParams;
    return BarefootJS::SearchParams->new($query);
}

# ---------------------------------------------------------------------------
# Scope & Props
# ---------------------------------------------------------------------------

sub scope_attr ($self) {
    # bf-s is the addressable scope id only (#1249).
    return $self->_scope_id // '';
}

# Emits `bf-h="<host>" bf-m="<slot>" bf-call="<call site>" bf-r=""`
# conditionally (`bf-call` only on an independent root, see `client_root`).
# See spec/compiler.md "Slot identity".
#
# A server component's template passes a false `$hydratable`: it is never a
# root (no `bf-r`), and it names its host only below a `"use client"`
# component, at any depth. Its scope id then starts with that component's
# id, and `bf-h` is what keeps the hydration walk from resolving it as a
# second instance of that component. With no client component above it, it
# has no host (#4100).
sub hydration_attrs ($self, $hydratable = 1) {
    my @parts;
    my ($host, $mount) = $self->_host_link($hydratable);
    if (defined $host && length $host) {
        my $h = $host =~ s/"/&quot;/gr;
        push @parts, qq{bf-h="$h"};
    }
    if (defined $mount && length $mount) {
        my $m = $mount =~ s/"/&quot;/gr;
        push @parts, qq{bf-m="$m"};
    }
    # An independent root (see `client_root`) names its call site: the id its
    # host would have given the call, which the host's own template derives
    # the same way when it hydrates.
    my $call_site = $self->_call_site;
    if ($hydratable && defined $call_site && length $call_site) {
        my $call = $call_site =~ s/"/&quot;/gr;
        push @parts, qq{bf-call="$call"};
    }
    if ($hydratable && !$self->_is_child) {
        push @parts, q{bf-r=""};
    }
    return join(' ', @parts);
}

# Emits ` data-key="<key>"` for a keyed loop item, else ''. The client
# runtime uses data-key for list reconciliation; SSR must match the Hono
# reference, which stamps it on each loop item's scope root. The value is set
# on the child instance by the child renderer (`register_child_renderer` /
# `register_components_from_manifest`) from the JSX `key` prop — a reserved
# prop, never a real template variable. The key prints as JS `String(key)`
# does (`string`): a JSON boolean row is `true` / `false`, not `1` / `0`.
sub data_key_attr ($self) {
    my $k = $self->_data_key;
    return '' if _nullish($k);
    $k = $self->string($k);
    $k =~ s/&/&amp;/g;
    $k =~ s/"/&quot;/g;
    return qq{ data-key="$k"};
}

sub props_attr ($self) {
    my $props = $self->_props;
    return '' unless $props && %$props;
    # encode_json returns a character string (not bytes) for safe embedding
    # in templates (the Mojo backend uses Mojo::JSON::to_json).
    # The JSON must then be attribute-escaped: a raw `'` inside a string
    # value (e.g. a blog paragraph) terminates the single-quoted attribute
    # and truncates the hydration payload. The browser entity-decodes the
    # attribute value, so the client's JSON.parse sees the original text.
    my $json = _html_escape($self->backend->encode_json(_json_ready($props)));
    return qq{ bf-p='$json'};
}

# ---------------------------------------------------------------------------
# Context (SSR mirror of the client `provideContext` / `useContext`)
# ---------------------------------------------------------------------------
#
# A `<Ctx.Provider value>` seeds a value that descendant `useContext(Ctx)`
# consumers read during the same render. Dynamic scoping mirrors the client:
# the provider pushes the value before rendering its children and pops it
# after, and `use_context` reads the innermost active value (or the
# `createContext` default when none is active).
#
# The value stacks live in a package-level store rather than per-instance or
# on `$c->stash`: a parent template and the child templates it renders via
# `render_child` are separate bf instances that don't reliably share a
# controller (the Xslate backend runs with `c => undef`) nor a backend (the
# Mojo path lazily builds one per instance). SSR rendering is synchronous —
# nothing awaits between a provider's push and its matching pop — and the
# push/pop are perfectly balanced, so the per-name stack always unwinds to
# empty at the end of each provider subtree, keeping concurrent root renders
# isolated. provide/revoke return '' so they drop cleanly into an inline
# `<: … :>` (Kolon) or `% … ;` (EP) emit.

my %CONTEXT_STACKS;

sub provide_context ($self, $name, $value) {
    push @{ $CONTEXT_STACKS{$name} //= [] }, $value;
    return '';
}

sub revoke_context ($self, $name) {
    pop @{ $CONTEXT_STACKS{$name} } if $CONTEXT_STACKS{$name} && @{ $CONTEXT_STACKS{$name} };
    return '';
}

sub use_context ($self, $name, $default = $UNDEF) {
    my $stack = $CONTEXT_STACKS{$name};
    return $default unless $stack && @$stack;
    return $stack->[-1];
}

# ---------------------------------------------------------------------------
# Comment Markers
# ---------------------------------------------------------------------------

sub comment ($self, $text) {
    return "<!--bf-$text-->";
}

# Neutralize a value for splicing into comment()'s HTML comment content
# (#2795 follow-up). comment() itself does no escaping -- fine for every
# other caller (marker IDs like "cond-start:s0", "loop:l0", ...), which are
# entirely compiler-generated, but the whole-item-conditional loop's
# "loop-i:<key>" anchor carries a user-controlled key. Standard HTML
# escaping doesn't help inside a comment -- only the literal sequence "-->"
# terminates it early, and &/</>/"/' are not special there. The key's exact
# text doesn't need to round-trip (the client's mapArrayAnchored matches
# items positionally and by its own JS-computed key, never by re-parsing
# the anchor Comment.nodeValue), so replacing every "-" with the
# visually-similar U+2010 is sufficient and needs no decoding.
sub escape_comment_key ($self, $value) {
    my $s = $self->string($value);
    $s =~ s/-/‐/g;
    return $s;
}

# ---------------------------------------------------------------------------
# JS-equivalent value stringification
# ---------------------------------------------------------------------------

# Map a Perl boolean-shaped value to the JS `String(bool)` form.
# Used by the Mojo adapter when emitting reactive attribute bindings
# whose JS source `isBooleanResultExpr` classified as boolean —
# a comparison (`count() > 0`), a logical negation (`!ok()`), or a
# literal `true` / `false`. Perl's auto-stringification of those
# expressions yields `''` / `1`; Hono and Go emit `'false'` / `'true'`.
# Centralising the bool → string mapping here keeps the contract
# testable and the template-emit syntax tidy
# (`<%= bf->bool_str(...) %>` vs an inline ternary).
#
# Contract is boolean-only: callers must have classified the
# expression as boolean-result before routing through this helper.
# Non-boolean values reaching here will be Perl-truthy-coerced to
# 'true' / 'false', which is generally wrong — non-boolean attribute
# bindings stay on the plain `<%= expr %>` emit path and never reach
# this function.
sub bool_str ($self, $value) {
    # An already-stringified JS boolean (`String(flag)`, which `string`
    # prints as `true` / `false`, #3440) keeps its text: the string
    # `'false'` is truthy in Perl.
    return $value if defined $value && !ref($value) && ($value eq 'true' || $value eq 'false');
    return $value ? 'true' : 'false';
}

sub text_start ($self, $slot_id) {
    return "<!--bf:$slot_id-->";
}

sub text_end ($self) {
    return "<!--/-->";
}

# See spec/compiler.md "Slot identity" for the comment-scope wire format.
# A server component's template passes a false `$hydratable`: its comment
# never carries props, and it names its host only below a `"use client"`
# component (see `hydration_attrs`, #4100). `<` and `>` in the
# JSON are written as `\u003c` / `\u003e`: nothing is decoded inside an
# HTML comment, and a value holding `-->` would end it.
sub scope_comment ($self, $hydratable = 1) {
    my $scope_id = $self->_scope_id // '';
    my $host_segment = '';
    my ($host, $mount) = $self->_host_link($hydratable);
    if (defined $host && length $host) {
        $host_segment = "|h=$host|m=" . ($mount // '');
    }
    my $props_json = '';
    if ($hydratable && $self->_props && %{$self->_props}) {
        my $json = $self->backend->encode_json(_json_ready($self->_props));
        $json =~ s/</\\u003c/g;
        $json =~ s/>/\\u003e/g;
        $props_json = '|' . $json;
    }
    return "<!--bf-scope:$scope_id$host_segment$props_json-->";
}

# Paired end marker for scope_comment above. Bounds the scope's sibling
# range so client-side queries from a fragment-rooted scope don't leak
# onto later siblings owned by the parent (#2289). No `|h=`/`|m=`/props
# segments — the client only needs the scope id to find the matching end.
sub scope_comment_end ($self) {
    my $scope_id = $self->_scope_id // '';
    return "<!--bf-/scope:$scope_id-->";
}

# ---------------------------------------------------------------------------
# Script Registration
# ---------------------------------------------------------------------------

sub register_script ($self, $path) {
    return if $self->_script_seen->{$path};
    $self->_script_seen->{$path} = 1;
    push @{$self->_scripts}, $path;
}

# Register a `<link rel="modulepreload">` hint — mirrors register_script
# exactly: same dedup-by-path hash, same insertion-order arrayref, same
# lifetime/reset (child-propagation) semantics, same no-output-string
# return so a template's `<: $bf->register_preload(...) :>` /
# `% $bf->register_preload(...);` emits no bytes where it sits. The
# `<link>` tag itself is only ever produced by `scripts` below, never
# here — a preload registration must never inject a node into a
# component's own template output.
sub register_preload ($self, $path) {
    return if $self->_preload_seen->{$path};
    $self->_preload_seen->{$path} = 1;
    push @{$self->_preloads}, $path;
}

# ---------------------------------------------------------------------------
# SSR Portal Element Registration (#3119)
# ---------------------------------------------------------------------------

# Collects an `ssrPortalOwnerScope`-flagged element's already-rendered,
# fully-evaluated markup so it can be emitted at the `portals` outlet near
# `</body>` instead of at its source position — the `ref`-callback
# SSR-portal pattern the dialog-style primitives use
# (`DialogOverlay`/`DialogContent`, `DropdownMenuContent`,
# `PopoverContent`, the explicit `<Portal>` component). `$content` already
# carries its own `bf-po` attribute (stamped directly on its own tag by the
# compiler, matching exactly what the client
# `createPortal(el, document.body, { ownerScope })` stamps onto the SAME
# element at hydrate time), so unlike a hypothetical "wrap arbitrary
# children" collector this appends `$content` UNWRAPPED — no extra
# `bf-pi`/`bf-po` container element, which would diverge from what the
# client stamps directly onto the element itself. Returns nothing — every
# call site sinks the return value (a template's `% $bf->register_portal_
# element(...);` statement tag / Kolon `: $bf.register_portal_element(...)
# ;`, never an output tag), so nothing prints at the source position.
sub register_portal_element ($self, $content) {
    push @{$self->_portal_elements}, $content;
    return;
}

# Emits every collected SSR-portal element, in registration order. Place
# `<%= $bf->portals %>` (Mojo) / `: $bf.portals()` (Kolon) once near
# `</body>` in the app's own layout — mirrors `scripts` above (same
# "collect during render, emit at a single outlet" shape) and the Hono
# reference adapter's `<BfPortals />`.
sub portals ($self) {
    return join "\n", @{$self->_portal_elements};
}

# ---------------------------------------------------------------------------
# Child Component Rendering
# ---------------------------------------------------------------------------
# (`_child_renderers` accessor is generated by the minimal accessor base above.)

# Register a renderer for `render_child($name, ...)`. The renderer is
# invoked as `$renderer->($props_hashref, $invoking_bf)` — unpack `@_`
# (`my ($props, $caller) = @_;`) instead of declaring a one-argument
# subroutine signature, which would enforce arity and die on the second
# argument.
sub register_child_renderer ($self, $name, $renderer) {
    $self->_child_renderers->{$name} = $renderer;
}

# The keys the innermost `render_child` call passed (see `passed`); undef
# outside one, i.e. while the root renders.
our $CALLER_KEYS;

# Whether this component's caller passed the prop `$name`, even as undef
# (`null`) or `UNDEF`: JS's `name in props`, which a template can't ask of its
# stash (every declared prop is seeded, so an omitted one reads as its default
# or `UNDEF`, as a present `undefined` one does). A `{...props}` spread onto a
# child carries a param only when this is true. The keys are those
# `render_child` recorded for a child and `_props` for the root; with neither
# recorded (a root rendered without `_props`), `$fallback`, the template's own
# "not undefined" test, decides.
sub passed ($self, $name, $fallback = undef) {
    return exists $CALLER_KEYS->{$name} ? 1 : 0 if $CALLER_KEYS;
    my $props = $self->_props;
    return exists $props->{$name} ? 1 : 0 if ref $props eq 'HASH';
    return $fallback ? 1 : 0;
}

# The props the innermost `render_from_server` call passed, until the child's
# template takes them (see `client_root`); undef otherwise.
our $ISLAND_PROPS;

# Whether a server component rendered by the innermost child call in progress
# names its host: true below a `"use client"` component, at any depth. Undef
# outside any call (a page root).
our $LINKED;

# Whether the innermost `render_child` / `render_from_server` call in progress
# was made by a server component's template (`render_from_server`): the child
# is then placed on the scope of that component and, when it is a client
# component, is a hydration root of its own (see `child_of`, `client_root`).
our $FROM_SERVER;

# The (host, slot) this render names. None for a server component (a false
# `$hydratable`) with no `"use client"` component above it: its scope id does
# not start with a client component's.
sub _host_link ($self, $hydratable) {
    return (undef, undef) if !$hydratable && defined $LINKED && !$LINKED;
    return ($self->_bf_parent, $self->_bf_mount);
}

sub render_child ($self, $name, @args) {
    return $self->_render_child($name, 0, @args);
}

# `render_child` as the template of a component without `"use client"` calls
# it (#4100). Such a component never runs in the browser, so nothing will
# hydrate the child on its behalf: a `"use client"` child becomes a hydration
# root of its own, carrying the props of this call (see `client_root`). A
# child that is itself a server component renders as with `render_child`.
sub render_from_server ($self, $name, @args) {
    return $self->_render_child($name, 1, @args);
}

# ---------------------------------------------------------------------------
# Scope ids (spec/scope-ids.md)
# ---------------------------------------------------------------------------
#
# Every compiled template starts with `client_root` (a `"use client"`
# component) or `server_root` (a component without the directive), after its
# seeds. They settle the instance's scope id from where it renders:
#
#   * a CHILD (`child_of`: a compiled parent called it): the id the parent gave
#     it when that id belongs to the instance's own unit, else an id minted from
#     the parent's slot scope, the row path of the loops around the call, and
#     the name;
#   * a ROOT (nothing compiled placed it: the page's own component, an
#     `island`): minted from its name and an EMPTY call path. A template
#     runtime cannot track the sibling ordinals a hand-written tree has, so
#     (spec "Positions") roots of one name are told apart by the occurrence
#     number alone, which follows render order. Template rendering is
#     synchronous, so render order is source order.
#
# There is no host input for a scope id: the runtime always mints, from a
# used-set that belongs to one render (`_used`, shared by reference with every
# child and island of the render). `_scope_id` stays as an accessor for the
# runtime and for tests that pin a root's id.

# The unit a `<Region id>` opens.
sub region_unit ($self, $region_id) {
    return { kind => 'region', id => _attr_text($region_id) };
}

# The permanent unit a node with `data-bf-permanent={$marker}` and `id={$id}`
# opens, or undef when it names no key (the router reads such a node as
# ordinary content). The key is evaluated here, at render, so a per-row key
# works.
sub permanent_unit ($self, $marker, $id = undef) {
    my $key = BarefootJS::ScopeId::permanent_key_of(_attr_text($marker), _attr_text($id));
    return defined $key ? { kind => 'permanent', key => $key } : undef;
}

# The attribute text a value renders as (`false` is the text `false`; only
# `undefined` and `null` omit the attribute): a unit's key is read the way the
# router reads the attribute.
sub _attr_text ($value) {
    return _nullish($value) ? '' : _js_string($value);
}

# Called at the start of a loop row that renders a component call: `$key` (the
# row's key, else its index) joins the row path of the calls inside. A key that
# is not a string or an integer is stringified as JS `String()` does; a
# non-finite number is refused. Returns ''.
sub row_push ($self, $key) {
    BarefootJS::ScopeId::row_key_text($key);
    push @{ $self->_row_keys }, $key;
    return '';
}

# The row count of a loop whose row index is the count of the rows the loop
# keeps (a `.filter().map()` loop, whose JS index is the index after
# filtering; an object iteration, which binds no index): `$id` names the loop.
# For a template language with no way to count by itself. `row_count_reset`
# starts the count where the loop starts and returns ''; `row_next` is the
# index of the row that reads it, and counts the row; `row_push_counted` is
# `row_push` of that index. Each of the last two is called once per kept row.
sub row_count_reset ($self, $id) {
    $self->_row_counts->{$id} = 0;
    return '';
}

sub row_next ($self, $id) {
    return $self->_row_counts->{$id}++;
}

sub row_push_counted ($self, $id) {
    return $self->row_push($self->row_next($id));
}

# Called at the end of the row `row_push` began. Returns ''.
sub row_pop ($self) {
    pop @{ $self->_row_keys };
    return '';
}

sub _row_path ($self) {
    return BarefootJS::ScopeId::row_path($self->_row_base // '', @{ $self->_row_keys });
}

# Called by the template of every `"use client"` component, after its seeds.
# `$own` is the unit its root element opens (`region_unit` / `permanent_unit`),
# if any. Settles the instance's scope id (see above).
#
# An instance that renders in another unit than the component that called it
# (a child written inside a `<Region>` or a permanent node of its host, or
# whose root opens one), or that a server component's template renders, is an
# independent root: it initializes itself, so it carries no host link, a root
# marker, its own `bf-p` (the props of the call, as the caller passed them)
# and, when its host is another client component, `bf-call` naming the call
# site. Rendered any other way (a page root, an island, a child of a
# `"use client"` component in its host's unit) it only gets its id.
# Returns ''.
sub client_root ($self, $name, $own = undef, $reserve = 0) {
    my $independent = $self->_enter($name, $own, 0, $reserve);
    my $props = $ISLAND_PROPS;
    return '' unless $independent && $props;
    $ISLAND_PROPS = undef;
    $self->_is_child(0);
    $self->_bf_parent(undef);
    $self->_bf_mount(undef);
    $self->_props($props);
    return '';
}

# `client_root` for the template of a component without `"use client"`: such a
# component takes its host's scope instead of minting its own, unless it
# renders in another unit than its host (its root element opens one) or
# nothing placed it. Never a hydration root. Returns ''.
sub server_root ($self, $name, $own = undef, $reserve = 0) {
    $self->_enter($name, $own, 1, $reserve);
    return '';
}

# Settle this instance's unit and scope id. Returns whether it is an
# independent root (a client component that renders in another unit than its
# host, or that a server component rendered).
sub _enter ($self, $name, $own, $host_scope, $reserve = 0) {
    # A template whose root varies names its scope where each root element is
    # written, and two of them may render (a fragment of roots): the first
    # settles the instance.
    return 0 if $self->_entered;
    $self->_entered(1);
    my $recv = $self->_recv;
    my $context_unit = $recv ? $recv->{unit} : $BarefootJS::ScopeId::DOCUMENT_UNIT;
    my $unit = $own // $context_unit;
    $self->_unit($unit);
    my $used = $self->_used;
    if (!$recv) {
        # Nothing compiled placed it. A scope id set by hand (a test) stays;
        # otherwise the runtime mints a root.
        return 0 if defined $self->_scope_id;
        # A component whose root branches open different units (`$reserve`)
        # mints in the unit it renders in first, and again in the unit of the
        # branch that renders; the first id is held in the used-set and never
        # written (spec/scope-ids.md "Positions").
        BarefootJS::ScopeId::mint_scope_id($used, $name, { kind => 'root', unit => $context_unit, path => '' })
            if $reserve && _opens_other_unit($own, $context_unit);
        $self->_scope_id(BarefootJS::ScopeId::mint_scope_id(
            $used, $name, { kind => 'root', unit => $unit, path => '' },
        ));
        return 0;
    }
    $self->_settle_scope_id($name, $context_unit, $recv, $host_scope, 0)
        if $reserve && _opens_other_unit($own, $context_unit);
    my ($crossed, $parent, $instance, $scope) = $self->_settle_scope_id($name, $unit, $recv, $host_scope, 1);
    if ($crossed) {
        $self->_bf_parent(undef);
        $self->_bf_mount(undef);
        $self->_call_site($instance || $scope) if !$host_scope;
    }
    return $crossed || (!$host_scope && $recv->{from_server}) ? 1 : 0;
}

# Whether a branch's own unit (`$own`, undef when its key came out empty and it
# opens none) is another unit than the one the component renders in.
sub _opens_other_unit ($own, $context_unit) {
    return defined $own
        && BarefootJS::ScopeId::unit_tag($context_unit) ne BarefootJS::ScopeId::unit_tag($own);
}

# The scope id of this instance if it renders in `$unit`: adopted from its
# caller, or minted into the render's used-set. `$final` is false for the id a
# component reserves before its branch names its own unit: nothing is stored
# then. Returns whether `$unit` is another unit than the caller's, and the
# instance / scope the caller placed.
sub _settle_scope_id ($self, $name, $unit, $recv, $host_scope, $final) {
    my $crossed = BarefootJS::ScopeId::unit_tag($recv->{caller_unit}) ne BarefootJS::ScopeId::unit_tag($unit);
    _refuse_unsendable($name, $unit, $recv) if $crossed && !$host_scope && $final;
    my $base = $recv->{base};
    # `$instance` is what a client caller hands a slot child to adopt; `$scope`
    # is the position of one the caller leaves to mint (a row root, or any
    # child of a server component).
    my $gives_scope = $recv->{from_server} || $recv->{own};
    my $instance = $gives_scope ? undef : $base;
    my $scope    = $gives_scope ? $base : undef;
    my $parent   = $host_scope ? ($scope || $instance) : ($instance || $scope);
    my $adoptable = $host_scope ? $parent : $instance;
    if ($adoptable && !$crossed) {
        if ($final) {
            $self->_scope_id($adoptable);
            $self->_row_base($recv->{row});
        }
    } else {
        my $position = $parent
            ? { kind => 'child', unit => $unit, parent => $parent, row => $recv->{row} }
            : { kind => 'root',  unit => $unit, path => '' };
        my $id = BarefootJS::ScopeId::mint_scope_id($self->_used, $name, $position);
        if ($final) {
            $self->_scope_id($id);
            $self->_row_base('');
        }
    }
    return ($crossed, $parent, $instance, $scope);
}

# An independent root takes props that can be serialized only: a signal, a
# memo or a value read from one belongs to the instance that created it
# (spec/scope-ids.md "Ownership across units"). A template receives data, not
# JS functions, so what can reach this check is the props the compiler marked
# as reactive (`_bf_unsendable`: their value arrives as plain data, frozen at
# the server's value). A CODE ref a host passes is not among them: the render
# materializes every CODE ref prop as captured markup (`render_child`) before
# the child sees it, so it never arrives as a function; the handlers a
# template call never passes (`onX={...}` is client code) are the compiler's
# check (BF121). This is a render-time error because nothing earlier can see
# a callee compiled in another build.
sub _refuse_unsendable ($name, $unit, $recv) {
    my @refused = @{ $recv->{unsendable} || [] };
    return unless @refused;
    my ($host) = ($recv->{host} // '') =~ /\A([^_]+)_/;
    die '[barefootjs] ' . BarefootJS::ScopeId::unsendable_crossing_message(
        $name, BarefootJS::ScopeId::describe_scope_unit($unit), $host, \@refused,
    ) . "\n";
}

# The instance a child renderer renders a child component with, for a call
# `$caller`'s template made with `$props` (the hashref `render_child` hands the
# renderer). The one place that turns what a compiled call passes into the
# child's position: its host scope and slot, the row path of the loops around
# the call, the unit the call is written in and the props that cannot cross a
# unit. Takes those keys, and the JSX `key`, off `$props`; the child's template
# then settles its id (`client_root` / `server_root`). `$self` is the instance
# that holds the render's registry and collectors (the page root). A host's own
# child renderer calls this instead of building the child by hand.
sub child_of ($self, $caller, $props) {
    my $host  = $caller // $self;
    my $child = BarefootJS->new($self->c, { backend => $self->backend });
    my $slot_id    = delete $props->{_bf_slot};
    my $own        = delete $props->{_bf_own};
    my $call_unit  = delete $props->{_bf_unit};
    my $unsendable = delete $props->{_bf_unsendable};
    # JSX `key` (a reserved prop) -> data-key on the child's scope root for
    # keyed-loop reconciliation (see `data_key_attr`).
    my $data_key = delete $props->{key};
    $child->_data_key($data_key) unless _nullish($data_key);
    my $host_scope = $host->_scope_id // $self->_scope_id;
    $child->_recv({
        base        => $slot_id ? $host_scope . '_' . $slot_id : $host_scope,
        from_server => $FROM_SERVER ? 1 : 0,
        own         => $own ? 1 : 0,
        row         => $host->_row_path,
        unit        => $call_unit // $host->_unit,
        caller_unit => $host->_unit,
        unsendable  => $unsendable // [],
        host        => $host_scope,
    });
    $child->_is_child(1);
    # (#1249) Slot identity: host scope + slot id. Emitted as bf-h / bf-m
    # attributes by hydration_attrs.
    if ($slot_id) {
        $child->_bf_parent($host_scope);
        $child->_bf_mount($slot_id);
    }
    $self->share_with($child);
    return $child;
}

# Hand `$other` this render's registry and collectors, by reference: a child's
# `register_script`, a nested `render_child` and every mint land in the one page
# they belong to (#1897, #3119).
sub share_with ($self, $other) {
    $other->_child_renderers($self->_child_renderers);
    $other->_used($self->_used);
    $other->$_($self->$_) for qw(_scripts _script_seen _preloads _preload_seen _portal_elements);
    return $other;
}

# The keys a compiled template adds to a child call's props for the runtime
# (`child_of` takes them off): the slot the call is mounted at, the row-root
# flag, the unit the call is written in, the props the compiler found cannot
# cross a unit. Never the child's own props.
my @RESERVED_CALL_KEYS = qw(_bf_slot _bf_own _bf_unit _bf_unsendable);
my %RENDER_ONLY_KEYS = map { $_ => 1 } (@RESERVED_CALL_KEYS, 'key');

# The engine's markup wrapper (captured JSX, a helper's own markup), which the
# engine prints without escaping.
sub _is_markup ($value) {
    return blessed($value)
        && ($value->isa('Mojo::ByteStream') || ref($value) eq 'Text::Xslate::Type::Raw');
}

# The props a call passed a child, as the child's `bf-p` carries them when it
# is a hydration root (a child a server component renders, or one that renders
# in another scope unit than its host): the caller's values, without the
# render-only keys (`_bf_slot`, `_bf_own`, `_bf_unit`, `_bf_unsendable`, `key`)
# and without captured JSX (`children`, a JSX-valued prop: markup the engine
# already rendered), which is in the page and is not data.
sub _island_props ($props) {
    my %out;
    for my $key (keys %$props) {
        next if $RENDER_ONLY_KEYS{$key};
        my $value = $props->{$key};
        next if ref($value) eq 'CODE';
        next if _is_markup($value);
        $out{$key} = $value;
    }
    return \%out;
}

sub _render_child ($self, $name, $from_server, @args) {
    my $renderer = $self->_child_renderers->{$name};
    die "No renderer registered for child component '$name'" unless $renderer;
    # Accept both the Mojo list form — `bf->render_child($name, k => v, ...)`
    # — and the single-hashref form — `$bf.render_child($name, { k => v })`.
    # Template languages whose method calls can't splat a hash into positional
    # args (Text::Xslate Kolon, Template Toolkit) pass one hashref instead.
    my %props = (@args == 1 && ref $args[0] eq 'HASH') ? %{ $args[0] } : @args;
    # JSX children AND any other named JSX-valued slot (`header={<strong/>}`,
    # #2168 jsx-element-prop) come in via the engine's children-capture
    # mechanism (Mojo's `begin %>...<% end`, which produces a CODE ref
    # returning a Mojo::ByteStream). Materialize every prop value through
    # the backend before handing the props to the child renderer, so the
    # child template sees each slot as already-rendered HTML rather than a
    # bare CODE ref — `materialize` is a no-op for a value that isn't a
    # CODE ref (see e.g. `BarefootJS::Backend::Mojo::materialize`), so this
    # is safe to apply unconditionally rather than naming `children`
    # specifically.
    $props{$_} = $self->backend->materialize($props{$_}) for keys %props;
    # Record the keys this call passes for the child's `passed` while its
    # template renders. The renderer builds the child's own instance, so the
    # record is dynamically scoped (`local`) rather than stored on that
    # object; rendering is synchronous, so it always holds the keys of the
    # component whose template is running.
    local $CALLER_KEYS = { map { $_ => 1 } keys %props };
    # The props this call passed, for the child to take as its own `bf-p` when
    # it becomes a hydration root (`client_root`). A nested call replaces the
    # record, so a client component's own child never takes the props of the
    # call that rendered its parent.
    local $ISLAND_PROPS = _island_props(\%props);
    local $FROM_SERVER = $from_server ? 1 : 0;
    # A client component's template (`render_child`) links what it renders.
    # A server component's (`render_from_server`) passes on the link it has
    # itself, and a page root has none.
    local $LINKED = (!$from_server || $LINKED) ? 1 : 0;
    # Renderer contract (#1897): the renderer is invoked with TWO
    # arguments — the props hashref and the INVOKING instance. A renderer
    # registered on the root may be called from a nested child render
    # (AccordionTrigger -> ChevronDownIcon), and the grandchild's scope /
    # slot identity must chain off the CALLER's scope id, not the
    # registrant's. Renderers unpack `@_` (`my ($props, $caller) = @_;`)
    # rather than enforcing arity with a one-arg subroutine signature —
    # see `register_child_renderer`.
    return $renderer->(\%props, $self);
}

# ---------------------------------------------------------------------------
# Bulk registration from build manifest
# ---------------------------------------------------------------------------
#
# `vite build` (via `@barefootjs/mojolicious/vite`'s `barefoot()` plugin)
# emits dist/templates/manifest.json describing every component the page
# might invoke (Counter, ui/button/index, ...).
# This helper walks that manifest and registers one child renderer per
# UI registry entry — the path shape `ui/<name>/index` maps to the
# `<name>` slot key Counter.html.ep and friends use via
# `<%= bf->render_child('<name>', ...) %>`.
#
# Each manifest entry carries an `ssrDefaults` hash derived statically
# from the component's JSX (prop destructure defaults + signal /
# memo initial values, see packages/jsx/src/ssr-defaults.ts). The
# child renderer seeds every template variable from that hash,
# preferring the caller's matching prop where one exists. This
# replaces the per-component `signal_init` callback that every
# scaffold's `app.pl` used to hand-roll for items 1/3 of issue #1416.
#
# `signal_init` remains as an opt-in override for cases the static
# extractor can't see through (e.g. signal initial values that
# reference imported helpers). When supplied for a given slot key
# it takes precedence over the manifest's `ssrDefaults` for that
# child, allowing callers to mix manual overrides with auto-derived
# defaults for siblings.
#
# Multi-component modules (#2132): a registry module exporting several
# components from one file (`ui/toast/index.tsx` → ToastProvider, Toast,
# ToastTitle, ...) compiles to one template PER component, listed in the
# entry's `components` map (`{ ToastProvider => { markedTemplate,
# ssrDefaults }, ... }`). Compiled parent templates invoke each one under
# its snake_cased component name (`render_child('toast_provider')`), so a
# renderer is registered per component. These run AFTER the directory-name
# registration and win on collision — for `ui/toast/index` the key `toast`
# must resolve to Toast's own template, not the module's first template
# (ToastProvider), which is all the bare `markedTemplate` carries.
sub register_components_from_manifest ($self, $manifest, %opts) {
    my $signal_inits = $opts{signal_init} // {};
    $self->{_manifest_children_registered} = 1;

    for my $entry_name (keys %$manifest) {
        # `__barefoot__` is the runtime entry, not a component.
        next if $entry_name eq '__barefoot__';
        # Only UI registry components (path shape `ui/<name>/index`)
        # become child renderers; top-level page components are the
        # render target rather than a child.
        next unless $entry_name =~ m{^ui/([^/]+)/index$};
        my $slot_key = $1;
        my $entry = $manifest->{$entry_name};

        # Directory-name registration — the pre-`components` convention,
        # kept so manifests from older builds (no `components` map) still
        # resolve single-component modules like `button`.
        $self->_register_manifest_child(
            $slot_key, $entry->{markedTemplate},
            $signal_inits->{$slot_key}, $entry->{ssrDefaults},
        );

        # Per-component registrations (#2132), keyed by the snake_cased
        # component name the compiled templates actually call.
        my $components = $entry->{components};
        next unless ref($components) eq 'HASH';
        for my $component_name (sort keys %$components) {
            my $component = $components->{$component_name};
            next unless ref($component) eq 'HASH';
            my $component_key = _snake_case($component_name);
            $self->_register_manifest_child(
                $component_key, $component->{markedTemplate},
                $signal_inits->{$component_key}, $component->{ssrDefaults},
            );
        }
    }
}

# ---------------------------------------------------------------------------
# Islands: a component rendered inside a host template the app owns
# ---------------------------------------------------------------------------
#
# `$bf->island($name, %props)` (or `$bf->island($name, \%props)` from an
# engine whose method calls cannot splat a hash, e.g. Kolon) renders the
# compiled component `$name` as a self-contained hydration root and returns
# the HTML as the engine's raw-HTML value, so a host template can drop any
# number of components into markup it renders itself:
#
#   <%= bf->island('LikeButton', id => 1, initial => 12) %>   (Mojolicious)
#   <: $bf.island('LikeButton', { id => 1, initial => 12 }) :> (Kolon)
#
# Each call
#   1. gives the island its own scope id (`<Name>_<suffix>`), minted by the
#      island's template from the render's used-set: a host-placed root has no
#      call path, so it is placed by its name and an empty path, and two
#      islands of one name are told apart by the occurrence number, in the
#      order the host template renders them (spec/scope-ids.md "Positions").
#      The ids of one render are distinct, and rendering the page again gives
#      the same ones. There is no way to name an id from the host;
#   2. records `%props` for `bf-p`, so the client hydrates with the values
#      the server rendered, including props no DOM attribute carries;
#   3. seeds the component's `ssrDefaults` from the build manifest for every
#      template variable the caller did not pass (the same resolution
#      `render_child` uses), and registers the manifest's child renderers;
#   4. shares this instance's script / preload / portal collectors, so one
#      `scripts` / `portals` at the end of the layout emits each asset once;
#   5. returns `backend->mark_raw(...)`, so an auto-escaping engine emits it
#      verbatim.
#
# The manifest comes from `$config->{manifest}` (a hashref, or a coderef
# returning one, which the Mojolicious plugin supplies). Without one the
# component's template is rendered under its own name with no seeded
# defaults; with one, a name the manifest does not list dies loudly rather
# than rendering a silently empty island.
sub island ($self, $name, @args) {
    my %props = (@args == 1 && ref $args[0] eq 'HASH') ? %{ $args[0] } : @args;
    $props{$_} = $self->backend->materialize($props{$_}) for keys %props;

    my $manifest = $self->_manifest;
    my ($template, $defaults) = ($name, undef);
    if ($manifest) {
        my $found = _island_entry($manifest, $name)
            or die qq{BarefootJS: island "$name" is not a component in the build manifest\n};
        $template = _template_name_from_marked($found->{markedTemplate}) || $name;
        $defaults = $found->{ssrDefaults};
        $self->_register_manifest_children_once($manifest);
        $self->_register_manifest_components_once($manifest);
    }

    my $island = BarefootJS->new($self->c, { %{ $self->config // {} }, backend => $self->backend });
    $island->{_island} = 1;
    $island->_props({%props});
    $self->share_with($island);

    my %vars = (%props, (ref $defaults eq 'HASH' ? _derive_stash_from_defaults($defaults, \%props) : ()));
    $vars{searchParams} //= $self->search_params($self->backend->can('request_query')
        ? $self->backend->request_query : '');

    # The island is a root: `passed` answers from its own `_props`, not from
    # an enclosing `render_child` call that happens to be on the stack.
    local $CALLER_KEYS;
    # For the same reason it takes no props from an enclosing
    # `render_from_server` call, and it starts unlinked: a server component
    # it renders names a host only once a client component's template has
    # rendered something (`render_child`).
    local $ISLAND_PROPS;
    local $LINKED = 0;
    my $html = $self->backend->render_named($template, $island, \%vars);
    chomp $html;
    return $self->backend->mark_raw($html);
}

# The manifest this instance resolves islands against: `$config->{manifest}`
# as a hashref, or the hashref a coderef there returns (undef when absent).
sub _manifest ($self) {
    my $m = ($self->config // {})->{manifest};
    $m = $m->() if ref $m eq 'CODE';
    return ref $m eq 'HASH' ? $m : undef;
}

# Register the manifest's child renderers on this instance once per request,
# so an island's own `render_child` calls resolve. A root page that already
# ran `register_components_from_manifest` is not registered again.
sub _register_manifest_children_once ($self, $manifest) {
    return if $self->{_manifest_children_registered};
    $self->register_components_from_manifest($manifest);
}

# Register every component the build manifest lists as a child renderer,
# under the snake_case key the compiled templates call, once per request, so
# an island's `render_child` calls resolve: a component imported from another
# source file (`Parent.tsx` -> `Child.tsx`) as well as one exported from the
# island's own file (`ToggleItem` in `Toggle.tsx`). Each export's own
# `components` row supplies its template and `ssrDefaults`; a file built
# without that map registers its single row. `register_components_from_manifest`
# covers only the `ui/<name>/index` registry. A renderer already held under a
# key (registered by hand or from the registry) is kept.
sub _register_manifest_components_once ($self, $manifest) {
    return if $self->{_manifest_components_registered};
    $self->{_manifest_components_registered} = 1;
    for my $entry_name (sort keys %$manifest) {
        next if $entry_name eq '__barefoot__';
        my $entry = $manifest->{$entry_name};
        next unless ref $entry eq 'HASH';
        my $rows = ref $entry->{components} eq 'HASH' ? $entry->{components}
                 : $entry_name =~ m{/} ? {}
                 : { $entry_name => $entry };
        for my $component (sort keys %$rows) {
            my $row = $rows->{$component};
            next unless ref $row eq 'HASH';
            my $key = _snake_case($component);
            next if $self->_child_renderers->{$key};
            $self->_register_manifest_child($key, $row->{markedTemplate}, undef, $row->{ssrDefaults});
        }
    }
}

# The manifest row for component `$name`: the per-component row of a source
# file named after it (`Counter` → `Counter.components.Counter`), the file's
# own row when it has no `components` map, or else the per-component row of
# whichever source file exports it (`ToggleItem` inside `Toggle.tsx`).
# Returns undef when no source file exports `$name`.
sub _island_entry ($manifest, $name) {
    my $entry = $manifest->{$name};
    if (ref $entry eq 'HASH') {
        my $own = ref $entry->{components} eq 'HASH' ? $entry->{components}{$name} : undef;
        return ref $own eq 'HASH' ? $own : $entry;
    }
    for my $key (sort keys %$manifest) {
        my $components = ref $manifest->{$key} eq 'HASH' ? $manifest->{$key}{components} : undef;
        next unless ref $components eq 'HASH' && ref $components->{$name} eq 'HASH';
        return $components->{$name};
    }
    return undef;
}

# A manifest `markedTemplate` path as the backend's `render_named` name:
# `templates/` prefix and the engine extension stripped
# (`templates/ui/button/index.html.ep` → `ui/button/index`,
# `LikeButton.tx` → `LikeButton`).
sub _template_name_from_marked ($marked) {
    return '' unless defined $marked;
    my $name = $marked;
    $name =~ s{^templates/}{};
    $name =~ s{\.(?:html\.ep|tx)$}{};
    return $name;
}

# PascalCase → snake_case, mirroring the Mojo adapter's `toTemplateName`
# (prefix every uppercase letter with `_`, lowercase the whole string,
# strip the leading `_`): `ToastProvider` → `toast_provider`.
sub _snake_case ($name) {
    my $s = $name;
    $s =~ s/([A-Z])/_$1/g;
    $s = CORE::lc $s;
    $s =~ s/^_//;
    return $s;
}

# Register one manifest-driven child renderer: `$slot_key` becomes the
# `render_child` name, `$marked` locates the template, and `$signal_init`
# / `$manifest_defaults` seed the child's template vars (see
# `register_components_from_manifest` for the contract). The child's position
# comes from `child_of`; its template names the component (`client_root` /
# `server_root`), which is what the client hydrates a root by.
sub _register_manifest_child ($self, $slot_key, $marked, $signal_init, $manifest_defaults) {
    $marked //= '';
    return unless $marked;
    # Weaken the parent capture so the child-renderer closures stored on
    # `$self->_child_renderers` don't keep `$self` alive (the direct
    # closure <-> parent cycle). The controller is reached through `$parent`
    # at call time rather than captured strongly here, so the closures hold
    # no strong reference to `$c` either — see the controller-cycle note in
    # `new`. `$parent` is always live whenever a closure runs (the closure is
    # stored on `$parent`, so `$parent` outlives every invocation).
    weaken(my $parent = $self);

    # `templates/ui/button/index.html.ep` → `ui/button/index`
    my $template_name = _template_name_from_marked($marked);

    $self->register_child_renderer($slot_key, sub {
        # `$caller` is the instance whose template invoked
        # `render_child` (#1897) — for a nested render that is a child
        # instance, and the grandchild's scope/slot identity must chain
        # off ITS scope id (`root_s0_s0`), not the registrant's.
        my ($props, $caller) = @_;
        # Child shares the parent's backend so nested renders go
        # through the same engine + controller (and inherit any
        # injected json_encoder). The controller is fetched via the weak
        # `$parent` at call time — never captured strongly — so the
        # closure adds no edge to the per-request reference cycle.
        #
        # `child_of` places the child (host scope and slot, row path, unit,
        # JSX `key`) and shares the root's registry, collectors and used-set
        # with it, so the child's own template can render further imported
        # components (#1897) and an `ssrPortalOwnerScope`-flagged element
        # inside it reaches the page's portal outlet at any "use client"
        # nesting depth (#3119, unlike the Go adapter's `PropagatePortals`,
        # which needed an explicit recursive walk because Go structs copy
        # fields by value rather than sharing a mutable reference).
        my $child_bf = $parent->child_of($caller, $props);

        my %extra;
        if ($signal_init) {
            %extra = $signal_init->($props);
        } elsif ($manifest_defaults) {
            %extra = _derive_stash_from_defaults($manifest_defaults, $props);
        }

        # Render the child template with $child_bf bound as the active
        # instance for the nested render. The backend owns the
        # engine-specific binding + restore (stash juggle for Mojo).
        my $html = $parent->backend->render_named(
            $template_name, $child_bf, { %$props, %extra },
        );
        chomp $html;
        return $html;
    });
}

# Derive template-stash kvs from a manifest entry's `ssrDefaults`
# section. Each entry shape:
#   { value => <static-fallback>, propName => <prop>, isRestProps => bool }
# For `isRestProps`, the rest bag passes through unchanged (or the
# static `{}` if the caller didn't supply one). For ordinary entries
# the caller's `$props->{propName}` wins when present -- `undef` (JS `null`)
# included -- and an absent or `UNDEF` prop takes the static `value`, or
# `UNDEF` when the entry has none (the manifest writes `value` only for a
# prop with a default; spec/js-undefined-value.md, decision 6).
# `propName`-less entries (signal / memo locals) always use the static
# value — the caller cannot override them.
sub _derive_stash_from_defaults ($defaults, $props) {
    my %extra;
    for my $name (keys %$defaults) {
        my $d = $defaults->{$name};
        if (ref($d) ne 'HASH') {
            $extra{$name} = BarefootJS::Undefined::decode_undefined($d);
            next;
        }
        if ($d->{isRestProps}) {
            $extra{$name} = exists $props->{$name} ? $props->{$name} : _static_fallback($d);
            next;
        }
        my $prop_name = $d->{propName};
        if (defined $prop_name && exists $props->{$prop_name} && !_undef_p($props->{$prop_name})) {
            $extra{$name} = $props->{$prop_name};
        } else {
            $extra{$name} = _static_fallback($d);
        }
    }
    return %extra;
}

# An `ssrDefaults` entry's seed when the caller's prop is absent or `UNDEF`:
# its `value` (a `{"$undef": true}` sentinel in it is `UNDEF`), or `UNDEF`
# when it has none.
sub _static_fallback ($d) {
    return exists $d->{value} ? BarefootJS::Undefined::decode_undefined($d->{value}) : $UNDEF;
}

# ---------------------------------------------------------------------------
# Script Output
# ---------------------------------------------------------------------------

sub scripts ($self) {
    my @tags;
    # Preload hints BEFORE script tags — a hint that arrives after the
    # script it describes is useless. Same escaping (none; paths are
    # caller-trusted resolved URLs) as the script tags below.
    for my $path (@{$self->_preloads}) {
        push @tags, qq{<link rel="modulepreload" crossorigin href="$path">};
    }
    for my $path (@{$self->_scripts}) {
        push @tags, qq{<script type="module" src="$path"></script>};
    }
    return join("\n", @tags);
}

# ---------------------------------------------------------------------------
# Streaming SSR (Out-of-Order)
# ---------------------------------------------------------------------------

sub streaming_bootstrap ($self) {
    return q{<script>(function(){function s(id){var a=document.querySelector('[bf-async="'+id+'"]');var t=document.querySelector('template[bf-async-resolve="'+id+'"]');if(!a||!t)return;a.replaceChildren(t.content.cloneNode(true));a.removeAttribute('bf-async');t.remove();requestAnimationFrame(function(){if(window.__bf_hydrate)window.__bf_hydrate()})};window.__bf_swap=s})()</script>};
}

sub async_boundary ($self, $id, $fallback_html) {
    # The fallback comes in via Mojo `begin %>...<% end` capture (see
    # MojoAdapter::renderAsync), which produces a CODE ref returning a
    # Mojo::ByteStream. Materialize it through the backend so the rendered
    # HTML embeds in the placeholder rather than the CODE ref's
    # stringification.
    $fallback_html = $self->backend->materialize($fallback_html);
    return qq{<div bf-async="$id">$fallback_html</div>};
}

sub async_resolve ($self, $id, $content_html) {
    return qq{<template bf-async-resolve="$id">$content_html</template><script>__bf_swap("$id")</script>};
}

# ---------------------------------------------------------------------------
# JS-compat callees (#1189) — invoked from generated Mojo templates as
# <%= bf->json($val) %>, <%= bf->floor($val) %>, etc. The MojoAdapter's
# `templatePrimitives` registry emits these helper calls in place of the
# corresponding JS callees (`JSON.stringify`, `Math.floor`, …) so the SSR
# template can render value-equivalent output without a JS engine.
#
# Failure policy mirrors the Go adapter (#1188): user-data marshalling
# (json) bubbles errors so Mojolicious aborts loudly on cycles /
# unsupported values rather than silently producing an empty payload.
# Numeric coercion follows JS semantics (NaN propagates as the special
# string 'NaN'; non-numeric input returns 'NaN' rather than 0). Strings
# always coerce to a string representation.
# ---------------------------------------------------------------------------

sub json ($self, $value) {
    # `JSON.stringify`: `null` (`undef`) is "null"; `undefined` (`UNDEF`)
    # gives no string at the top level -- the result is `UNDEF` itself,
    # which prints nothing and omits an attribute -- an object member
    # holding it is skipped, and an array element holding it is written as
    # `null`.
    #
    # A number is written as JS writes it (`_format_number`): shortest
    # round-trip digits, `-0` as `0`, an unpadded exponent (`-4e-8`,
    # `-4e+21`), and NaN / Infinity as `null`, at any depth (#3787). The
    # encoders print `%.15g` (`0.3` for `0.1 + 0.2`), pad the exponent
    # (`-4e-08`) and spell Infinity `-Inf` or `"-Inf"`. Arrays and hashes
    # are walked here with sorted keys, as the canonical encoders do;
    # strings and other leaves go through the backend's encoder (Mojo's
    # `to_json` returns a character string, suitable for embedding in HTML
    # output via Mojo::ByteStream / `<%==`).
    return $value if _undef_p($value);
    my $ref = ref $value;
    return '[' . CORE::join(',', map { _undef_p($_) ? 'null' : $self->json($_) } @$value) . ']' if $ref eq 'ARRAY';
    if ($ref eq 'HASH') {
        return '{' . CORE::join(',', map {
            $self->backend->encode_json("$_") . ':' . $self->json($value->{$_})
        } grep { !_undef_p($value->{$_}) } sort keys %$value) . '}';
    }
    if (_json_is_number($value)) {
        my $n = BarefootJS::Evaluator::_double($value + 0);
        return 'null' if $n != $n || $n == 9**9**9 || $n == -(9**9**9);
        return BarefootJS::Evaluator::_format_number($n);
    }
    return $self->backend->encode_json($value);
}

# Whether `json` writes $value as a JSON number. Decided from the scalar's
# flags the way JSON::PP / Cpanel::JSON::XS do: a scalar carrying a public
# string flag (SVf_POK) is a string, even after a numeric comparison has
# cached a number on it (`"1e5" < 0` leaves IOK/NOK set), so a JSON string
# prop keeps its quotes whatever the template compared it with. A number
# that was only stringified keeps the private flag alone (Perl 5.36+) and
# stays a number.
# `$value` as `JSON.stringify` sees it, for a host encoder: a member holding
# `undefined` is dropped, an `undefined` element is `null`, and a non-finite
# number (`NaN`, `Infinity`, `-Infinity`) is `null`, at any depth.
# The encoder (JSON::PP dies on `UNDEF`, Mojo::JSON writes `""`) never
# receives `UNDEF`, nor a number JSON cannot spell (JSON::PP writes a bare
# `Inf` / `NaN`, which is not JSON; Mojo::JSON writes it as a string, in
# Perl's own spelling). A string that reads like one (`'Infinity'`, `'nan'`)
# is a string and stays. A JSON boolean and any other leaf pass through.
sub _json_ready ($value) {
    my $ref = ref $value;
    if ($ref eq 'HASH') {
        return { map { ($_ => _json_ready($value->{$_})) } grep { !_undef_p($value->{$_}) } keys %$value };
    }
    if ($ref eq 'ARRAY') {
        return [ map { _undef_p($_) ? undef : _json_ready($_) } @$value ];
    }
    return undef if _undef_p($value);
    return undef if _json_is_number($value) && (_is_nan($value) || _is_inf($value));
    return $value;
}

sub _json_is_number ($value) {
    return 0 if !defined $value || ref $value;
    my $flags = B::svref_2object(\$value)->FLAGS;
    return 0 if $flags & B::SVf_POK;
    return ($flags & (B::SVp_IOK | B::SVp_NOK)) ? 1 : 0;
}

sub string ($self, $value) {
    # JS `String(v)` mirror for a display sink. `undef` (`null`) and `UNDEF`
    # (`undefined`) render as the empty string here, as JSX renders them in a
    # text or attribute position -- same divergence the Go adapter documents
    # for `bf_string`. JS ToString itself is `to_string`.
    return '' if _nullish($value);
    # JS `Array.prototype.toString` is `this.join(',')`, applied
    # recursively — a bare `"$value"` interpolation would otherwise
    # stringify an ARRAY ref as its Perl memory address
    # ("ARRAY(0x...)") instead of the JS comma-join. Reached via
    # `.flat(0)`'s shallow copy stringified afterwards (#2262, shared
    # with Mojolicious/Xslate via this runtime).
    return CORE::join(',', map { $self->string($_) } @$value) if ref($value) eq 'ARRAY';
    # A JSON boolean prints as JS does (`true` / `false`), not as the `1` /
    # `0` its numeric overload yields (#3440).
    return $value ? 'true' : 'false' if _is_json_bool($value);
    # A number prints as JS `Number::toString` does, not with Perl's `%.15g`
    # (#3380); a string passes through unchanged.
    return BarefootJS::Evaluator::_format_number($value + 0) if BarefootJS::Evaluator::_is_number($value);
    return "$value";
}

# The text of a `<style>` / `<script>` element (`$tag`). The HTML parser
# decodes no character reference there, so the value is NOT HTML-escaped
# (`a[href="x"]` must reach the CSS parser as written); the template prints
# the result raw. Each `<` that could begin markup (one followed by an ASCII
# letter, `/`, `!` or `?`) and each `&` that could begin a character
# reference (one followed by an ASCII letter or `#`) is rewritten instead, in
# a form CSS / JS reads back as the same character: `\3c ` / `\26 ` in a
# `<style>`, `\u003c` / `\u0026` in a `<script>`. That leaves no end tag, no
# `<!--` / `<script`, no tag and no reference at all, so the text is the same
# both as raw text and where the element lands in foreign content (inside an
# `<svg>`). Mirrors `escapeRawText` in `@barefootjs/shared`.
#
# `$parts` is the element's WHOLE text as the list of its pieces (static text
# and each expression's value): they are joined first and encoded once,
# because markup can be spelled across pieces (`['<', '/style>']`).
sub raw_text ($self, $tag, $parts) {
    my $text = ref($parts) eq 'ARRAY'
        ? CORE::join('', map { $self->string($_) } @$parts)
        : $self->string($parts);
    my %escape = $tag eq 'style'
        ? ('<' => '\\3c ', '&' => '\\26 ')
        : ('<' => '\\u003c', '&' => '\\u0026');
    # The run of backslashes directly before the character is matched too: an
    # odd run means the last backslash already escapes it (`"\<b"` is `<b`),
    # so the escape replaces that pair instead of following the backslash.
    $text =~ s{(?<!\\)(\\*+)(<(?=[A-Za-z/!?])|&(?=[A-Za-z\#]))}
              {(length($1) % 2 ? substr($1, 1) : $1) . $escape{$2}}ge;
    return $text;
}

# A JS boolean as a value the JSON encoder writes as `true` / `false`
# (`JSON.stringify([n, true])`): Perl holds a boolean as `1` / `''` / `0`,
# which encodes as a number or a string.
sub boolean ($self, $value) {
    return $value ? JSON::PP::true() : JSON::PP::false();
}

# A JSX text child's value: JSX renders nothing for a boolean (#3824 step 5).
# Perl holds a comparison as `1` / `''`, so only a JSON boolean is one here:
# the compiler materializes every boolean a displayed value can be with
# `boolean` first. Any other value passes through to the text sink.
sub display ($self, $value) {
    return _is_json_bool($value) ? '' : $value;
}

# The text of a JSX child whose value is or may be an array: its items one
# after another, nested arrays flattened, each printed as a child on its own
# (nothing for `undef`, `UNDEF`, a JSON boolean or an object). Any other value
# prints as it would without the array: a number and a nil through `string`, a
# string or the engine's markup as it is. Markup among the items (a captured
# slot) keeps the result markup; `$raw` escapes nothing, for `raw_text`, which
# encodes the text of a `<style>` / `<script>` itself.
sub child_text ($self, $value, $raw = 0) {
    if (ref($value) ne 'ARRAY') {
        $value = $self->display($value);
        return ref($value) && !_nullish($value) ? $value : $self->string($value);
    }
    my @items = grep { !_nullish($_) && !_is_json_bool($_) && (!ref($_) || blessed($_)) } _flat_items($value);
    # A blessed item is an object, unless it is the engine's own markup wrapper.
    my $raw_class = (grep { ref($_) } @items) ? ref($self->backend->mark_raw('')) : '';
    my $is_markup = sub ($item) { $raw_class ne '' && ref($item) eq $raw_class };
    @items = grep { !ref($_) || $is_markup->($_) } @items;
    return CORE::join('', map { $self->string($_) } @items) if $raw || !grep { ref($_) } @items;
    return $self->backend->mark_raw(
        CORE::join('', map { $is_markup->($_) ? "$_" : _html_escape($self->string($_)) } @items));
}

# The items of an array, nested arrays flattened.
sub _flat_items ($items) {
    return map { ref($_) eq 'ARRAY' ? _flat_items($_) : $_ } @$items;
}

# A decoded JSON boolean (`Mojo::JSON::true` / `false`, a `JSON::PP::Boolean`).
sub _is_json_bool ($value) {
    my $ref = ref($value);
    return $ref eq 'JSON::PP::Boolean' || $ref eq 'Mojo::JSON::_Bool';
}

sub number ($self, $value) {
    # JS `Number(v)` mirror. Numeric coerces via Perl's implicit
    # numeric context; non-numeric / undef yield real numeric NaN
    # (`'nan' + 0`) so downstream arithmetic propagates correctly
    # (`Math.floor(NaN) === NaN`). Returning the literal string
    # "NaN" would conflate the user-passing-the-string-"NaN" case
    # with the parse-failure case, and break NaN detection in
    # downstream helpers.
    return 0 + 'nan' if _nullish($value);
    return $value + 0 if looks_like_number($value);
    return 0 + 'nan';
}

# JS `+` / `-` / `*` / `/` over numbers (#3454). The adapters emit these
# instead of Perl's native operators so the result is the IEEE double JS
# computes: a 64-bit IV sum past 2**53 rounds as a double, a perl with a
# wider NV (-Duselongdouble / -Dusequadmath) rounds to the double JS has,
# and division by zero yields +/-Infinity or NaN instead of dying. Each
# operand goes through JS ToNumber (`_num`): `undef` (`null`) is 0, `UNDEF`
# (`undefined`) NaN, a string its JS numeric value.
sub _as_double { unpack('d', pack('d', $_[0])) }
sub _num { _as_double(_js_number($_[0])) }

sub add ($self, $l, $r) {
    return _as_double(_num($l) + _num($r));
}

sub subtract ($self, $l, $r) {
    return _as_double(_num($l) - _num($r));
}

sub multiply ($self, $l, $r) {
    return _as_double(_num($l) * _num($r));
}

sub divide ($self, $l, $r) {
    return BarefootJS::Evaluator::_divide(_num($l), _num($r));
}

# JS `%` (#3474): the truncated remainder, which takes the dividend's sign
# (`-7 % 2` is -1) and keeps a fraction. Perl's native `%` floors (`-7 % 2`
# is 1) and converts both operands to integers (`NaN % 2` is 0).
sub mod ($self, $l, $r) {
    return BarefootJS::Evaluator::_remainder(_num($l), _num($r));
}

# NaN is the only float for which `$x != $x` holds. Used as the
# portable sentinel check in floor/ceil/round. The `Math` helpers coerce
# through JS ToNumber (`null` is 0, `undefined` NaN), as `Math.floor(null)`
# is 0.
sub _is_nan { my $n = shift; return $n != $n }

# True for +/-Infinity. `9**9**9` is Perl's portable infinity literal; a
# finite number is always strictly less than +Inf in magnitude.
sub _is_inf { my $n = shift; return $n == 9**9**9 || $n == -9**9**9 }

sub floor ($self, $value) {
    my $n = _js_number($value);
    return $n if _is_nan($n);
    return POSIX::floor($n);
}

sub ceil ($self, $value) {
    my $n = _js_number($value);
    return $n if _is_nan($n);
    return POSIX::ceil($n);
}

sub round ($self, $value) {
    # POSIX has no `round`; see the evaluator's `_math_round`.
    return BarefootJS::Evaluator::_math_round(_js_number($value));
}

# `Math.min(a, b)` / `Math.max(a, b)` -- two-arg forms only (#2168
# math-methods). JS returns NaN if either operand is NaN.
sub min ($self, $a, $b) {
    my $x = _js_number($a);
    my $y = _js_number($b);
    return $x if _is_nan($x);
    return $y if _is_nan($y);
    return $x < $y ? $x : $y;
}

sub max ($self, $a, $b) {
    my $x = _js_number($a);
    my $y = _js_number($b);
    return $x if _is_nan($x);
    return $y if _is_nan($y);
    return $x > $y ? $x : $y;
}

# `Math.abs()` (#2168 math-methods). `CORE::abs` avoids Perl's
# ambiguous-call warning against this package's own `abs` sub.
sub abs ($self, $value) {
    my $n = _js_number($value);
    return $n if _is_nan($n);
    return CORE::abs($n);
}

# `date($recv, $op)` -- zero-arg `Date.prototype` method lowering (#2274,
# spec entry "date"). `$recv` arrives as either a `BarefootJS::Date` (this
# runtime's own epoch-ms wrapper, below) or an ISO-8601 string (a template
# prop may carry either depending on how the host populated it); both
# normalize to a single epoch-ms integer via `_date_epoch_ms` before
# dispatch. `gmtime`'s `mon` field (index 4) is ALREADY 0-based in Perl
# (unlike every other backend's native month accessor), so — uniquely among
# this catalogue's ports — `getUTCMonth` needs NO -1. `getTime` is the exact
# epoch-ms integer already carried by `$recv`/parsed from the string, so it
# needs no float rounding even for a pre-epoch instant.
sub date ($self, $recv, $op) {
    my $ms = _date_epoch_ms($recv);
    return $op eq 'toISOString' ? '' : 0 unless defined $ms;
    return $ms if $op eq 'getTime';

    # Floor (not truncate) toward -Infinity: Perl's `/` truncates toward
    # zero, which would round a negative ms value (e.g. -14182939877) up to
    # the wrong whole second (-14182939 instead of -14182940).
    my $sec = POSIX::floor($ms / 1000);
    my $msec = $ms - ($sec * 1000);
    my @t = gmtime($sec);    # (sec,min,hour,mday,mon,year,...) -- mon is 0-based

    return $t[5] + 1900 if $op eq 'getUTCFullYear';
    return $t[4]        if $op eq 'getUTCMonth';    # already 0-based, no -1
    return $t[3]         if $op eq 'getUTCDate';
    return $t[2]         if $op eq 'getUTCHours';
    return $t[1]         if $op eq 'getUTCMinutes';
    return $t[0]         if $op eq 'getUTCSeconds';
    return POSIX::strftime('%Y-%m-%dT%H:%M:%S', @t) . sprintf('.%03dZ', $msec)
        if $op eq 'toISOString';
    return 0;
}

# Normalizes a `date()` receiver to a single epoch-ms integer: a
# `BarefootJS::Date` (unwraps `epoch_ms` directly) or an ISO-8601 string
# (`YYYY-MM-DDTHH:MM:SS[.sss]Z`, the exact shape every ISO string this
# runtime itself ever produces via `toISOString` above, and the shape the
# golden vectors exercise). `Time::Local::timegm_modern` (core since
# Time::Local 1.27, like `POSIX`) converts the broken-down UTC fields to
# epoch SECONDS correctly across the full pre-1970/post-2038 range on a
# 64-bit `time_t` build; unlike the legacy `timegm`, it takes `$y` as a
# literal calendar year with no two-digit-year windowing heuristic — the
# regex above always captures a 4-digit year, so that heuristic would only
# ever be a latent footgun here, never a real branch. The optional
# millisecond group defaults to 0. Returns `undef` for anything else
# (unparsable string, wrong type) so `date` can apply its documented
# zero-value fallback instead of dying mid-render.
sub _date_epoch_ms ($recv) {
    if (ref($recv) eq 'BarefootJS::Date') {
        return $recv->{epoch_ms};
    }
    return undef if ref($recv);
    return undef unless defined $recv;
    return undef unless $recv =~ /\A(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{3}))?Z\z/;
    my ($y, $mon, $day, $h, $min, $s, $ms) = ($1, $2, $3, $4, $5, $6, $7 // 0);
    my $epoch_s = Time::Local::timegm_modern($s, $min, $h, $day, $mon - 1, $y);
    return $epoch_s * 1000 + $ms;
}

# `format_date($recv, $pattern, $tz, $names)` -- pure, explicit-timezone
# date formatter (#2324, #2334, spec entry "format_date"). Same receiver
# contract as `date` (a `BarefootJS::Date`, an ISO-8601 string, or
# undef/unparseable -> ''), then pure pattern substitution over the
# shifted instant. Mirrors packages/client/src/format-date.ts
# byte-for-byte -- deterministic, no locale, no host TZ, no `time()`.
#
# `$tz` (#2344) is 'UTC', a range-valid fixed offset `±HH:MM` (hours
# 00-23, minutes 00-59), or a canonical IANA zone name ('Asia/Tokyo')
# resolved through tzdata via DateTime::TimeZone -- the zone's UTC
# offset AT THE INSTANT being formatted (DST-aware,
# historical-transition-aware, seconds precision: pre-standard LMT
# offsets like Tokyo's +09:18:59 count). Anything unresolvable -- an
# unknown zone, a malformed or out-of-range offset ('+9:00', '+25:00'
# fall through to the zone lookup), DateTime::TimeZone's implicit
# 'local'/'floating' specials -- DIES, aborting the render loudly: the
# JS reference throws a RangeError there, and a silently substituted
# timezone is the one failure mode this helper must not have (the
# pre-#2344 normalize-to-UTC total function is gone). The receiver
# contract still precedes tz validation (undef/unparseable -> '').
#
# The shifted instant's UTC calendar fields come from the same
# floor-toward-negative-infinity + `gmtime` discipline as `date` above
# (Perl's `/` truncates toward zero, which mis-floors negative ms), and
# `gmtime`'s 0-based `mon` needs +1 here (unlike `getUTCMonth` in `date`,
# because the pattern token `M`/`MM` is the 1-based JS `Date` display
# month, not the raw accessor value). `gmtime`'s `wday` (element 6) is
# already 0-based Sunday-first, matching JS `getUTCDay()` and the
# `$names` table's weekday section layout -- both read off the same
# offset-shifted `gmtime` call, so pre-1970 instants get the identical
# floor-division-derived weekday as the numeric tokens.
#
# `$names` (#2334) is an arrayref of strings in fixed flat layout:
# [0..11] wide months, [12..23] abbreviated months, [24..30] wide
# weekdays (Sunday-first), [31..37] abbreviated weekdays. A name token
# indexing a missing entry, or given an undef/short/absent table, renders
# '' (defined-or guard) -- never dies.
#
# Token substitution mirrors the JS reference exactly: `s///ge` over the
# `YYYY|MMMM|MMM|MM|DD|dddd|ddd|M|D` alternation (longest-match order so
# e.g. `MMMM` binds before `MMM`/`MM`/`M`, `dddd` before `ddd`), any other
# character (including multi-byte literals) passes through untouched.
# `YYYY` is `abs(year)` zero-padded to (at least) 4 digits, `-`-prefixed
# when the year is negative; `MM`/`DD` zero-pad to 2; `M`/`D` are bare.
sub format_date ($self, $recv, $pattern, $tz, $names = []) {
    my $ms = _date_epoch_ms($recv);
    return '' unless defined $ms;

    my $offset_seconds = 0;
    if ($tz ne 'UTC') {
        if ($tz =~ /^([+-])([01][0-9]|2[0-3]):([0-5][0-9])$/) {
            $offset_seconds = ($1 eq '-' ? -1 : 1) * ($2 * 3600 + $3 * 60);
        }
        else {
            $offset_seconds = _format_date_zone_offset($tz, $ms);
        }
    }

    my $shifted = $ms + $offset_seconds * 1000;
    my $sec = POSIX::floor($shifted / 1000);
    my @t = gmtime($sec);    # (sec,min,hour,mday,mon,year,wday,...) -- mon/wday are 0-based

    my $year    = $t[5] + 1900;
    my $month   = $t[4] + 1;    # 1-based JS display month, unlike getUTCMonth in `date`
    my $day     = $t[3];
    my $weekday = $t[6];        # 0 = Sunday, matching the $names table's Sunday-first layout
    my $yyyy    = ($year < 0 ? '-' : '') . sprintf('%04d', CORE::abs($year));
    my $mm      = sprintf('%02d', $month);
    my $dd      = sprintf('%02d', $day);
    my $name_at = sub ($index) { $names->[$index] // '' };

    (my $out = $pattern) =~ s/YYYY|MMMM|MMM|MM|DD|dddd|ddd|M|D/
        $&  eq 'YYYY' ? $yyyy
      : $&  eq 'MMMM' ? $name_at->($month - 1)
      : $&  eq 'MMM'  ? $name_at->(12 + $month - 1)
      : $&  eq 'MM'   ? $mm
      : $&  eq 'DD'   ? $dd
      : $&  eq 'dddd' ? $name_at->(24 + $weekday)
      : $&  eq 'ddd'  ? $name_at->(31 + $weekday)
      : $&  eq 'M'    ? $month
      :                 $day
    /gex;
    return $out;
}

# Minimal `utc_rd_values`/`utc_year` provider so
# `DateTime::TimeZone->offset_for_datetime` can resolve an offset for a raw
# epoch instant without pulling the full DateTime object model into this
# runtime (its documented duck-type contract is exactly these two methods).
# RD day 719163 is 1970-01-01; the floor-division discipline matches
# `format_date`'s own pre-1970 handling.
package BarefootJS::_TZProbe {

    sub new ($class, $epoch_s) {
        my $days = POSIX::floor($epoch_s / 86400);
        my @t    = gmtime($epoch_s);
        return bless {
            rd_days => $days + 719_163,
            rd_secs => $epoch_s - $days * 86400,
            year    => $t[5] + 1900,
        }, $class;
    }

    sub utc_rd_values ($self) { return ($self->{rd_days}, $self->{rd_secs}, 0) }
    sub utc_year      ($self) { return $self->{year} }

    sub utc_rd_as_seconds ($self) {
        return $self->{rd_days} * 86400 + $self->{rd_secs};
    }
}

# Resolve a canonical IANA zone name's UTC offset (whole seconds) at the
# epoch-ms instant through DateTime::TimeZone (#2344). Loaded lazily so the
# 'UTC'/fixed-offset paths -- and every other helper -- keep working on a
# core-modules-only install; reaching a named zone without the module dies
# with the same loud message as an unknown zone (never a silent UTC
# fallback). 'local' and 'floating' are DateTime::TimeZone specials that
# would read the host environment / return a zoneless offset -- both
# refused explicitly, same as the JS reference refuses 'Local'.
sub _format_date_zone_offset ($tz, $ms) {
    if ($tz eq '' || lc($tz) eq 'local' || lc($tz) eq 'floating') {
        die qq{format_date: unresolvable timeZone "$tz"};
    }
    my $zone = eval {
        require DateTime::TimeZone;
        DateTime::TimeZone->new(name => $tz);
    };
    if (!$zone) {
        # Carry the underlying loader/constructor error: "unresolvable"
        # covers both an unknown zone AND a broken/absent DateTime::TimeZone
        # installation, and the two need different fixes.
        my $cause = $@ ? " ($@)" : '';
        die qq{format_date: unresolvable timeZone "$tz"$cause};
    }
    return $zone->offset_for_datetime(
        BarefootJS::_TZProbe->new(POSIX::floor($ms / 1000)));
}

# ---------------------------------------------------------------------------
# Array / String method helpers (#1448 Tier A)
# ---------------------------------------------------------------------------
#
# `Array.prototype.includes(x)` and `String.prototype.includes(sub)`
# share a method name in JS; the JSX parser can't tell the two
# receiver shapes apart without TS type inference, so both lower to
# the same IR node (`array-method` / method `includes`). This helper
# dispatches at the Perl level via `ref()`:
#   - ARRAY ref:  scan elements with `BarefootJS::Evaluator::_same_value_zero`,
#                 matching `Array.prototype.includes`'s SameValueZero
#                 semantics (no cross-type coercion, e.g. `[2].includes("2")`
#                 is false; NaN matches NaN) — the same algorithm the
#                 evaluator's serialized-callback path already uses for
#                 `.includes`, so both positions agree. This used to be a
#                 stringy `eq` scan, which coerced numbers to strings
#                 (`[2].includes("2")` was true) and diverged from JS.
#   - scalar:     `index($recv, $sub) != -1`, the needle JS ToString'd
#                 (`null` searches for "null", `undefined` for
#                 "undefined").
# Anything else (HASH ref, code ref) returns false — matches the
# JS semantic where `.includes` is only defined on Array /
# TypedArray / String.

# JS `a === b` when neither operand's type is known at compile time. Perl's
# numeric `==` reads two different non-numeric strings as `0 == 0`, and `eq`
# reads `1` and `1.0` as different, so the comparison goes by the operands'
# JS types: numbers by value, strings by content, booleans by truth value,
# `undef` (`null`) only to `undef`, `UNDEF` (`undefined`) only to `UNDEF`, an
# object or array only to the same reference,
# and values of different types never equal. The
# result is a Perl boolean, the same value the native operators yield.
sub strict_eq ($self, $l, $r) {
    return BarefootJS::Evaluator::_strict_eq($l, $r) ? !!1 : !!0;
}

# JS primitive helpers (spec/js-primitive-semantics.md, "Operation table"):
# ToBoolean, ToNumber, ToString, the relational operators, binary `+` and
# unary `-`. Each delegates to the callback evaluator's primitive of the same
# operation, so a template helper call and a callback body share one
# implementation. A boolean result is a Perl boolean, as `strict_eq`'s is.
# Unlike `number` and `string` (display helpers: `undef` / `UNDEF` -> NaN /
# ''), an `undef` operand reads as JS null here (0 / 'null') and `UNDEF` as JS
# undefined (NaN / 'undefined').
sub truthy ($self, $v) {
    return BarefootJS::Evaluator::_truthy($v) ? !!1 : !!0;
}

# Boxes for a value-position JS `l || r` / `l && r` (#3824): the adapters
# spell `l || r` as `(keep_truthy(l) || [r])->[0]` and `l && r` as
# `(keep_falsy(l) || [r])->[0]`. `keep_truthy` is the one-element arrayref
# `[$v]` when `$v` is JS-truthy and undef otherwise (`keep_falsy` the
# reverse), so Perl's `||` stops at `$v`'s box exactly when JS returns `$v`
# itself and builds `[r]` only otherwise (the short circuit); `->[0]` unboxes
# the operand. Each operand appears once, so a chain grows linearly.
sub keep_truthy ($self, $v) {
    return BarefootJS::Evaluator::_truthy($v) ? [$v] : undef;
}

sub keep_falsy ($self, $v) {
    return BarefootJS::Evaluator::_truthy($v) ? undef : [$v];
}

# The box for a value-position JS `l ?? r`: the adapters spell it as
# `(keep_nonnil(l) || [r])->[0]`, so each operand appears once. Only the two
# nils (`null`, `undefined`) are absent; `0`, `''` and `false` are kept, as
# in JS. Perl's `//` would keep `UNDEF`.
sub keep_nonnil ($self, $v) {
    return _nullish($v) ? undef : [$v];
}

sub to_number ($self, $v) { return BarefootJS::Evaluator::_to_number($v) }

sub to_string ($self, $v) { return BarefootJS::Evaluator::_to_string($v) }

sub plus ($self, $l, $r) { return BarefootJS::Evaluator::_binary('+', $l, $r) }

sub neg ($self, $v) { return BarefootJS::Evaluator::_unary('-', $v) }

sub lt ($self, $l, $r) { return BarefootJS::Evaluator::_relational('<', $l, $r) ? !!1 : !!0 }
sub le ($self, $l, $r) { return BarefootJS::Evaluator::_relational('<=', $l, $r) ? !!1 : !!0 }
sub gt ($self, $l, $r) { return BarefootJS::Evaluator::_relational('>', $l, $r) ? !!1 : !!0 }
sub ge ($self, $l, $r) { return BarefootJS::Evaluator::_relational('>=', $l, $r) ? !!1 : !!0 }

sub includes ($self, $recv, $elem) {
    if (ref($recv) eq 'ARRAY') {
        for my $item (@$recv) {
            return 1 if BarefootJS::Evaluator::_same_value_zero($item, $elem);
        }
        return 0;
    }
    return 0 if ref($recv);
    # The needle is JS ToString'd (`"anullb".includes(null)` is true).
    return index($self->string($recv), _js_string($elem)) != -1 ? 1 : 0;
}

# `Array.prototype.filter(fn)` / `.every(fn)` / `.some(fn)`. The Xslate adapter
# lowers a JS arrow predicate to a Kolon lambda (`-> $x { ... }`), which is
# callable from Perl as a code ref, and emits `$bf.filter($arr, <lambda>)`.
# `filter` returns a new arrayref; `every` / `some` return 1/0. Non-array /
# empty receivers follow JS (`filter` → [], `every` → true, `some` → false).
# (The Mojo adapter lowers these shapes inline and never reaches these methods.)
sub filter ($self, $recv, $pred) {
    return [] unless ref($recv) eq 'ARRAY';
    return [ grep { $pred->($_) } @$recv ];
}

sub every ($self, $recv, $pred) {
    return 1 unless ref($recv) eq 'ARRAY';
    for my $item (@$recv) { return 0 unless $pred->($item) }
    return 1;
}

sub some ($self, $recv, $pred) {
    return 0 unless ref($recv) eq 'ARRAY';
    for my $item (@$recv) { return 1 if $pred->($item) }
    return 0;
}

# `Array.prototype.find(fn)` / `.findIndex(fn)` / `.findLast(fn)` /
# `.findLastIndex(fn)` — same Kolon-lambda predicate mechanism as filter. The
# camelCase JS names lower to these snake_case methods (like index_of /
# last_index_of). `find` / `find_last` return the matching element (or JS
# `undefined`, `UNDEF`); the index forms return the 0-based position (or -1).
sub find ($self, $recv, $pred) {
    return $UNDEF unless ref($recv) eq 'ARRAY';
    for my $item (@$recv) { return $item if $pred->($item) }
    return $UNDEF;
}

sub find_index ($self, $recv, $pred) {
    return -1 unless ref($recv) eq 'ARRAY';
    for my $i (0 .. $#$recv) { return $i if $pred->($recv->[$i]) }
    return -1;
}

sub find_last ($self, $recv, $pred) {
    return $UNDEF unless ref($recv) eq 'ARRAY';
    for my $i (reverse 0 .. $#$recv) { return $recv->[$i] if $pred->($recv->[$i]) }
    return $UNDEF;
}

sub find_last_index ($self, $recv, $pred) {
    return -1 unless ref($recv) eq 'ARRAY';
    for my $i (reverse 0 .. $#$recv) { return $i if $pred->($recv->[$i]) }
    return -1;
}

# `String.prototype.toLowerCase()` / `.toUpperCase()`. Kolon has a builtin
# `.join` array method (so the adapter uses that directly) but no builtin
# `lc` / `uc`, so these live on the runtime object. `CORE::` avoids recursing
# into these methods.
sub lc ($self, $s) { return CORE::lc($self->string($s)) }
sub uc ($self, $s) { return CORE::uc($self->string($s)) }

# `Array.prototype.join(sep)` with JS semantics: an omitted or `undefined`
# separator is ",", any other one is ToString'd (`null` joins with "null");
# undefined / null elements render as empty (`[1,,2].join(",")` → "1,,2").
# Kolon has a builtin `.join`, but routing through the runtime keeps the
# JS-compat element handling in one place. `CORE::join` avoids recursing.
sub join ($self, $recv, $sep = $OMITTED) {
    return '' unless ref($recv) eq 'ARRAY';
    $sep = _omitted($sep) ? ',' : _js_string($sep);
    # Each element routes through `string()` (JS `String(v)`), not a bare
    # defined-check, so a nested-array element (e.g. `.flat(0)`'s shallow
    # copy, #2262) gets the recursive JS comma-join instead of stringifying
    # to a Perl ARRAY ref's memory address.
    return CORE::join($sep, map { $self->string($_) } @$recv);
}

# `.length` — JS works on BOTH arrays (element count) and strings; Kolon's
# builtin `.size()` is array-only and faults on a string. So dispatch on ref
# type here. The string branch counts UTF-16 CODE UNITS, matching JS
# `String.prototype.length` (#2255) — NOT `CORE::length`'s Unicode codepoint
# count. A codepoint outside the Basic Multilingual Plane (astral,
# U+10000-U+10FFFF — e.g. '👍') is a surrogate PAIR in UTF-16, so it counts
# as 2, not 1; '日本語' is 3 either way (BMP-only). An object's `.length` is
# its own `length` property (`{ length: 3 }`), `undefined` when it has none — the
# same read the evaluator's `_read_index` does (`UNDEF` when it has none).
sub length ($self, $recv) {
    return scalar @$recv if ref($recv) eq 'ARRAY';
    return BarefootJS::Evaluator::_read_index($recv, 'length') if ref($recv) eq 'HASH';
    return 0 if ref($recv) || _nullish($recv);
    my $n = 0;
    $n += ord($_) > 0xFFFF ? 2 : 1 for split //, ($recv // '');
    return $n;
}

# `arr[index]` / `hash[key]` — a runtime-polymorphic dynamic-key element
# access (`emitIndexAccessPerl`, expr/operand.ts). Perl's deref syntax
# forces a compile-time choice between `->{$k}` (hash) and `->[$k]`
# (array), but a dynamic key's shape is only known at run time (#2491), so
# this dispatches on the receiver's RUNTIME `ref`. It is the callback
# evaluator's `_read_index`, so a template read and a callback read share
# one JS ToPropertyKey implementation (spec/js-primitive-semantics.md,
# "ToPropertyKey and index read").
sub get ($self, $collection, $key) {
    return BarefootJS::Evaluator::_read_index($collection, $key);
}

# JS `o?.k`: `undefined` over a nullish receiver, the read of `k` (`get`)
# otherwise.
sub get_opt ($self, $collection, $key) {
    return $UNDEF if _nullish($collection);
    return BarefootJS::Evaluator::_read_index($collection, $key);
}

# JS `undefined` as a template spells it (`bf->undefined` / `$bf.undefined()`):
# the `undefined` identifier, an omitted method argument's default, the
# result of a `?.` over a nullish receiver.
sub undefined ($self) { return $UNDEF }

# The nil tests (spec/js-undefined-value.md, decisions 3 and 7): JS
# `x === undefined`, `x === null` and the loose `x == null`. A template
# spells a nil-test plan, an attribute omission and a `??` through them;
# Perl's `defined` / `//` see `UNDEF` as a value. A boolean result is a Perl
# boolean, as `strict_eq`'s is.
sub is_undefined ($self, $v) { return _undef_p($v) ? !!1 : !!0 }
sub is_null      ($self, $v) { return defined($v) ? !!0 : !!1 }
sub is_nullish   ($self, $v) { return _nullish($v) ? !!1 : !!0 }

# `isValidElement(x)` -- the framework "is this a renderable element (not
# plain text)?" predicate `Slot`'s `asChild` pattern uses (#2266). Mirrors
# JS's `'tag' in x && 'props' in x`: true only for a HASH ref carrying both
# keys (case-insensitively, matching the case-tolerant field lookups
# elsewhere in this module). A passed-through JSX child is represented as
# pre-rendered markup (a plain string) on this SSR model, so a non-empty
# STRING child is NOT a valid element -- routing `isValidElement` through
# bare truthiness here would wrongly take the element-merge branch.
sub is_element ($self, $v) {
    return 0 unless ref($v) eq 'HASH';
    my ($has_tag, $has_props) = (0, 0);
    for my $key (keys %$v) {
        $has_tag = 1 if CORE::lc($key) eq 'tag';
        $has_props = 1 if CORE::lc($key) eq 'props';
    }
    return ($has_tag && $has_props) ? 1 : 0;
}

# `Array.prototype.indexOf(x)` / `Array.prototype.lastIndexOf(x)`
# value-equality search (#1448 Tier A). Returns the 0-based position
# of the first / last matching element, or -1 if not found.
# A plain-scalar (string) receiver is `String.prototype.indexOf` /
# `.lastIndexOf` instead, counted in UTF-16 code units like JS (#3613):
# `'日本語'.indexOf('本')` is 1 and `'a😀b'.indexOf('b')` is 3. Any other
# reference returns -1 (`.indexOf` is only defined on Array / TypedArray /
# String).

sub _array_index_of ($recv, $elem, $reverse) {
    return -1 unless ref($recv) eq 'ARRAY';
    my @indices = $reverse ? (reverse 0 .. $#{$recv}) : (0 .. $#{$recv});
    for my $i (@indices) {
        my $item = $recv->[$i];
        # Strict equality tells the nils apart: `null` matches only `null`,
        # `undefined` only `undefined`.
        if (_nullish($item) || _nullish($elem)) {
            return $i if (!defined $item && !defined $elem) || (_undef_p($item) && _undef_p($elem));
            next;
        }
        return $i if $item eq $elem;
    }
    return -1;
}

# JS `ToIntegerOrInfinity` for a string position or index (#3613): NaN →
# 0, truncation toward zero, and ±Infinity clamped to ±2**53 so the
# caller's range check treats it as out of range (a bare `int()` keeps
# NaN, which then indexes element 0 with a warning).
sub _to_integer_or_infinity ($self, $value) {
    my $n = _js_number($value);
    return 0 if _is_nan($n);
    return 2**53 if $n >= 2**53;
    return -(2**53) if $n <= -(2**53);
    return int($n);
}

# `$s` as JS sees it: a list of UTF-16 code units. JS string positions
# (`indexOf`, `at`, `startsWith`'s position, …) count these, so an astral
# character such as '😀' is two units (#3613).
sub _utf16_units ($s) {
    my @units;
    for my $o (map { ord } split //, $s) {
        if ($o > 0xFFFF) {
            $o -= 0x10000;
            push @units, 0xD800 + ($o >> 10), 0xDC00 + ($o & 0x3FF);
        } else {
            push @units, $o;
        }
    }
    return \@units;
}

# Whether `$needle` (unit list) occurs in `$hay` at unit offset `$at`.
sub _utf16_has_at ($hay, $needle, $at) {
    return 0 if $at < 0 || $at + @$needle > @$hay;
    for my $i (0 .. $#$needle) {
        return 0 if $hay->[$at + $i] != $needle->[$i];
    }
    return 1;
}

sub _utf16_index_of ($self, $recv, $elem, $reverse) {
    my $hay    = _utf16_units("$recv");
    # The needle is JS ToString'd (`'anullb'.indexOf(null)` is 1).
    my $needle = _utf16_units(_js_string($elem));
    my $last   = @$hay - @$needle;
    my @indices = $reverse ? (reverse 0 .. $last) : (0 .. $last);
    for my $i (@indices) {
        return $i if _utf16_has_at($hay, $needle, $i);
    }
    return -1;
}

sub index_of ($self, $recv, $elem) {
    return $self->_utf16_index_of($recv, $elem, 0) if defined $recv && !ref($recv);
    return _array_index_of($recv, $elem, 0);
}

sub last_index_of ($self, $recv, $elem) {
    return $self->_utf16_index_of($recv, $elem, 1) if defined $recv && !ref($recv);
    return _array_index_of($recv, $elem, 1);
}

# `Array.prototype.at(i)` — supports negative indices (`.at(-1)` is
# the last element); out-of-bounds returns JS `undefined` (`UNDEF`, which
# renders as the empty string).
# Matches the Go `bf_at` arithmetic (`length + i` for i < 0) so adapter
# output stays symmetric. A plain-scalar (string) receiver is
# `String.prototype.at`, indexed in UTF-16 code units (#3613). Half of a
# surrogate pair comes back as U+FFFD, not the lone surrogate JS returns:
# a Perl string could hold the code point, but two halves concatenated
# stay two characters (they never rejoin into the astral one) and encode
# to invalid UTF-8 on output, so the helper keeps its result valid text
# instead (limitation `string-at-lone-surrogate`). Other references
# return `undefined`.

sub at ($self, $recv, $i = $OMITTED) {
    # The index is ToIntegerOrInfinity'd, so an omitted, `undefined` or
    # `null` one reads element 0.
    $i = $UNDEF if _omitted($i);
    if (defined $recv && !ref($recv)) {
        my $units = _utf16_units("$recv");
        my $idx = $self->_relative_index($i, scalar @$units);
        return $UNDEF unless defined $idx;
        my $u = $units->[$idx];
        return $u >= 0xD800 && $u <= 0xDFFF ? "\x{FFFD}" : chr($u);
    }
    return $UNDEF unless ref($recv) eq 'ARRAY';
    my $idx = $self->_relative_index($i, scalar @$recv);
    return defined $idx ? $recv->[$idx] : $UNDEF;
}

# `Array.prototype.at`'s index: ToIntegerOrInfinity, counted from the end
# when negative; undef when it falls outside `[0, length)`.
sub _relative_index ($self, $value, $len) {
    my $idx = $self->_to_integer_or_infinity($value);
    $idx += $len if $idx < 0;
    return ($idx >= 0 && $idx < $len) ? $idx : undef;
}

# `Array.prototype.concat(other)` — merges two arrays in order
# into a new ARRAY ref. Non-array operands collapse to empty
# (matches the Go `bf_concat` semantic so cross-adapter output
# stays symmetric; differs from JS where a non-Array argument
# with `Symbol.isConcatSpreadable` would be spread, a behaviour
# the template-language path never observes).

sub concat ($self, $a, $b) {
    my @out;
    push @out, @$a if ref($a) eq 'ARRAY';
    push @out, @$b if ref($b) eq 'ARRAY';
    return \@out;
}

# `Array.prototype.slice(start, end?)` AND `String.prototype.slice`
# (the `string-slice` divergence) — carves out a sub-range. The
# adapter emits the same call for both receiver shapes (it can't
# disambiguate string vs. array at compile time), so this dispatches
# at runtime on `ref($recv)`, mirroring `includes` above. Mirrors the
# Go `bf_slice` arithmetic so adapter output stays symmetric:
#   - start < 0          → length + start  (e.g. -1 = last index)
#   - end < 0            → length + end
#   - start < 0 after clamp → 0
#   - end > length       → length
#   - start >= end       → empty
#   - end omitted / `undefined` → "to length"; `null` is 0
# Both bounds are ToIntegerOrInfinity'd (`null` and `undefined` are 0 as a
# start). String length/positions are characters (`use utf8` is active), not
# bytes. Any other receiver returns an empty ARRAY ref.

sub slice ($self, $recv, $start = $OMITTED, $end = $OMITTED) {
    if (!ref($recv) && defined $recv) {
        my $len = CORE::length($recv);
        my ($s, $e) = $self->_clamp_slice_range($len, $start, $end);
        return '' if $s >= $e;
        return substr($recv, $s, $e - $s);
    }
    return [] unless ref($recv) eq 'ARRAY';
    my $len = scalar @$recv;
    return [] if $len == 0;

    my ($s, $e) = $self->_clamp_slice_range($len, $start, $end);
    return [] if $s >= $e;
    return [ @{$recv}[$s .. $e - 1] ];
}

# Shared bounds arithmetic for both `slice` branches above.
sub _clamp_slice_range ($self, $len, $start, $end) {
    my $s = _omitted($start) ? 0 : $self->_to_integer_or_infinity($start);
    $s = $len + $s if $s < 0;
    $s = 0    if $s < 0;
    $s = $len if $s > $len;

    my $e = _omitted($end) ? $len : $self->_to_integer_or_infinity($end);
    $e = $len + $e if $e < 0;
    $e = 0    if $e < 0;
    $e = $len if $e > $len;

    return ($s, $e);
}

# `Array.prototype.reverse()` / `Array.prototype.toReversed()` —
# both shapes share this lowering. SSR templates render a snapshot
# of state, so JS's mutate-receiver (`reverse`) vs
# return-new-array (`toReversed`) distinction has no template-
# level meaning. Always returns a new ARRAY ref to keep callers
# safe from accidental aliasing. Non-array receivers return an
# empty ARRAY ref.

sub reverse ($self, $recv) {
    return [] unless ref($recv) eq 'ARRAY';
    return [ reverse @$recv ];
}

# `Array.prototype.flat(depth?)` (#1448 Tier C) — flatten nested ARRAY
# refs `$depth` levels deep. A `$depth` of -1 is the `Infinity` sentinel
# (flatten fully); 0 returns a shallow copy. Non-ARRAY elements are kept
# as-is (JS only flattens nested arrays). Non-ARRAY receiver → [].
sub flat ($self, $recv, $depth = 1) {
    return [] unless ref($recv) eq 'ARRAY';
    my @out;
    for my $el (@$recv) {
        if ($depth != 0 && ref($el) eq 'ARRAY') {
            my $next = $depth > 0 ? $depth - 1 : $depth;
            push @out, @{ $self->flat($el, $next) };
        }
        else {
            push @out, $el;
        }
    }
    return \@out;
}

# `Array.prototype.flat(depth)` with a DYNAMIC depth (#2094) — the depth is
# itself an arbitrary runtime value (e.g. a prop), not a compile-time literal,
# so it must be coerced with JS's `ToIntegerOrInfinity` before delegating to
# `flat` above: truncate toward zero; negative -> 0; NaN / non-numeric -> 0;
# +Infinity or a huge finite value -> flatten fully.
#
# Deliberately a SEPARATE entry point from `flat`, not a smarter version of
# it: the literal-depth path's `-1` argument is a compile-time SENTINEL baked
# into the template source, meaning "the source literally said `Infinity`". A
# genuinely dynamic depth that happens to evaluate to `-1` at render time
# means the OPPOSITE in real JS (`[1,[2]].flat(-1)` never recurses — same as
# `.flat(0)`). Since both paths would otherwise hand the same literal-looking
# argument to one shared function, that function couldn't tell which case
# it's in — so the two stay separate. Mirrors Go's `FlatDynamicDepth` /
# `coerceFlatDepth` in bf.go.
sub flat_dynamic ($self, $recv, $depth) {
    # An `undefined` depth is the default, 1; `null` coerces to 0.
    return $self->flat($recv, 1) if _omitted($depth);
    return $self->flat($recv, _coerce_flat_depth($depth));
}

# _coerce_flat_depth: JS `ToIntegerOrInfinity` for a dynamic `.flat(depth)`
# argument, collapsed to `flat`'s int contract (`-1` == flatten fully).
#
# Perl's scalar type system blurs string/number duality, so `looks_like_number`
# (already the codebase's ToNumber-style coercion check, see BarefootJS::
# Evaluator's `_to_number`) is reused here rather than inventing a new
# convention. `looks_like_number` on this Perl (5.38) already recognises the
# strings "Infinity" / "-Infinity" / "NaN" as numeric (verified empirically:
# `perl -MScalar::Util=looks_like_number -e 'print looks_like_number("Infinity")'`
# prints 1), and `$str + 0` on those strings yields the corresponding Perl
# non-finite double, so no extra string special-casing is needed here.
sub _coerce_flat_depth ($depth) {
    return 0 unless defined $depth;
    my $f;
    if (ref($depth) eq 'JSON::PP::Boolean') {
        $f = $depth ? 1 : 0;
    }
    elsif (!ref($depth) && looks_like_number($depth)) {
        $f = $depth + 0;
    }
    else {
        # undef handled above; anything else non-numeric (a plain string
        # that isn't a number, a HASH/ARRAY ref, ...) coerces via NaN.
        return 0;
    }
    return 0 if $f != $f;              # NaN
    return -1 if $f == 9**9**9;        # +Infinity -> flatten fully sentinel
    return 0  if $f == -(9**9**9);     # -Infinity -> 0
    my $trunc = int($f);               # Perl's int() truncates toward zero
    return 0  if $trunc < 0;
    return -1 if $trunc > 1_000_000;   # huge finite ~= flatten fully
    return $trunc;
}

# `Array.prototype.flatMap(fn)` value-returning field projection
# (#1448 Tier C) — map each element through a self / field projection,
# then flatten one level. `field` reads a HASH-ref key (the raw JS prop
# name, as `bf->reduce` does); a projected non-ARRAY value is kept as-is
# (flatMap = map + flat(1)). Non-ARRAY receiver → [].
sub flat_map ($self, $recv, $key_kind, $key) {
    return [] unless ref($recv) eq 'ARRAY';
    my @projected;
    for my $el (@$recv) {
        if ($key_kind eq 'field') {
            # JS `i => i.field` on a non-object, or a missing field, yields
            # `undefined`, not the element itself — so a scalar element
            # doesn't leak into the output.
            push @projected, _field_value($el, $key);
        }
        else {
            push @projected, $el;
        }
    }
    return $self->flat(\@projected, 1);
}

# `Array.prototype.flatMap(i => [i.a, i.b])` — array-literal tuple
# projection (#1448 Tier C). Each `@specs` entry is a [kind, key] arrayref
# (['self', ''] or ['field', 'a']). For each element, every leaf's value
# is appended in order. flat(1) removes only the literal wrapper, so an
# array-valued leaf is appended verbatim (no spread) — i.e. just append
# each leaf. A non-HASH element under a `field` leaf, or a missing field,
# yields `undefined` (JS `i.field`). Non-ARRAY receiver → [].
sub flat_map_tuple ($self, $recv, @specs) {
    return [] unless ref($recv) eq 'ARRAY';
    my @out;
    for my $el (@$recv) {
        for my $spec (@specs) {
            my ($kind, $key) = @$spec;
            if ($kind eq 'field') {
                push @out, _field_value($el, $key);
            }
            else {
                push @out, $el;
            }
        }
    }
    return \@out;
}

# `String.prototype.trim()` — strip leading + trailing whitespace.
# JS's `String.prototype.trim` matches `\s` in the Unicode sense
# (any whitespace including non-breaking space U+00A0); Perl's `\s`
# inside a regex with `/u` flag is the same. Undef receivers return
# the empty string (matches JS's `String(undefined).trim()` which
# would be "undefined" → "undefined", but in our template context
# undef commonly means "missing prop"; rendering the empty string
# is the safer choice and mirrors the JS-compat divergence we
# already document for `bf->string(undef) === ""`).

sub trim ($self, $recv) {
    return '' if _nullish($recv);
    return '' if ref($recv);
    my $s = "$recv";
    $s =~ s/^\s+|\s+$//gu;
    return $s;
}

# `String.prototype.trimStart()` / `.trimEnd()` — the one-sided
# siblings of `trim` above (#2183 follow-up), same `\s` /u regex
# semantics restricted to one side.

sub trim_start ($self, $recv) {
    return '' if _nullish($recv);
    return '' if ref($recv);
    my $s = "$recv";
    $s =~ s/^\s+//u;
    return $s;
}

sub trim_end ($self, $recv) {
    return '' if _nullish($recv);
    return '' if ref($recv);
    my $s = "$recv";
    $s =~ s/\s+$//u;
    return $s;
}

# `Number.prototype.toFixed(digits)` (#1897) — fixed-decimal string with
# zero-padding. JS rounds the EXACT binary value, an exact midpoint going away
# from zero (`(2.5).toFixed(0)` is "3", `(-2.5)` is "-3", `(0.015).toFixed(2)`
# is "0.01"), and a negative value keeps its sign even when it rounds to zero.
# Scaling by 10**digits first is not exact. A negative `digits` clamps to 0,
# mirroring how the adapters default an omitted argument.
sub to_fixed ($self, $value, $digits = $OMITTED) {
    my $n = $self->number($value);
    # JS toFixed returns the STRINGS "NaN" / "Infinity" / "-Infinity" for
    # non-finite inputs; the numeric values would stringify per-platform
    # ("nan"/"inf"/...) and diverge.
    return 'NaN' if _is_nan($n);
    return $n < 0 ? '-Infinity' : 'Infinity' if _is_inf($n);
    # An omitted or `undefined` digit count is 0, as ToIntegerOrInfinity
    # makes `null` too.
    $digits = _omitted($digits) ? 0 : $self->_to_integer_or_infinity($digits);
    $digits = 0 if $digits < 0;
    # The double JS would hold, on a perl whose NV is wider (#3454).
    my $x   = _as_double($n);
    my $abs = CORE::abs($x);
    # `sprintf` rounds the exact value, but sends a midpoint to the even digit:
    # `$abs * 2**($digits + 1)` is an odd integer exactly then, and one more
    # decimal spells it, ending in the 5 to drop.
    my $out = sprintf('%.*f', $digits, $abs);
    if (POSIX::fmod($abs * 2 ** ($digits + 1), 2) == 1) {
        my $cut = sprintf('%.*f', $digits + 1, $abs);
        chop $cut;
        $cut =~ s/\.\z//;
        my $last = substr($cut, -1);
        $out = substr($cut, 0, -1) . ($last + 1) if $last % 2 == 0;
    }
    # With no decimals some perls print "0" for the double just above 0.5,
    # so compare the fraction itself; the subtraction is exact.
    if ($digits == 0) {
        my $int = POSIX::floor($abs);
        $out = sprintf('%.0f', $abs - $int >= 0.5 ? $int + 1 : $int);
    }
    return $x < 0 ? "-$out" : $out;
}

# `String.prototype.split(sep)` (#1448 Tier B) — string → ARRAY ref.
#
# Two JS-parity wrinkles drive the helper (a bare `split` emit would
# diverge from both JS and Go):
#
#   * Perl's `split` treats its first argument as a *regex*, so a
#     separator like '.' or '|' would match far too much. We
#     `quotemeta` it to force literal-string matching, mirroring JS's
#     string-separator semantics (the regex-separator form stays
#     refused upstream — see the parser arm).
#   * Perl's `split` drops trailing empty fields by default; JS keeps
#     them (`"a,".split(",")` is `["a", ""]`). Passing the `-1` limit
#     preserves them, matching JS and Go's `strings.Split`.
#
# An empty separator splits into individual characters (JS + Go agree).
# Undef receiver renders as the single-element `['']` — the same
# "missing prop → empty string" convention `bf->trim` uses.

sub split ($self, $recv, $sep = $OMITTED, $limit = $OMITTED) {
    my $s = defined $recv && !ref($recv) ? "$recv" : '';

    my @parts;
    if (_omitted($sep)) {
        # No separator → the whole string in a single-element array
        # (matches JS `"x".split()` / `.split(undefined)`). Any other one is
        # ToString'd (`null` splits on "null").
        @parts = ($s);
    }
    elsif (($sep = _js_string($sep)) eq '') {
        # Empty separator → individual characters. No `-1` limit here:
        # on an empty pattern Perl's `split` with `-1` appends a spurious
        # trailing empty field ("abc" → 'a','b','c',''), which JS/Go don't.
        @parts = split //, $s;
    }
    elsif ($s eq '') {
        # Empty input with a non-empty separator: JS `"".split(",")` is
        # `[""]` and Go's `strings.Split("", ",")` is `[""]`, but Perl's
        # `split /,/, ''` returns the empty list — special-case for parity.
        @parts = ('');
    }
    else {
        # `quotemeta` forces literal-string matching (JS string-separator
        # semantics); the `-1` keeps trailing empty fields (JS keeps them,
        # Perl's bare `split` drops them).
        my $q = quotemeta("$sep");
        @parts = split /$q/, $s, -1;
    }

    # Optional `limit` caps the number of pieces (JS `split(sep, limit)`):
    # an omitted or `undefined` one is unbounded, any other one ToUint32'd
    # (`null` and NaN are 0 → empty; a negative limit wraps to a large one,
    # effectively unbounded).
    unless (_omitted($limit)) {
        my $n = _to_uint32($limit);
        @parts = @parts[0 .. $n - 1] if $n < scalar @parts;
    }

    return [@parts];
}

# `String.prototype.startsWith(prefix, position?)` (#1448 Tier B) —
# string → boolean (1 / 0). `substr`-anchored literal comparison mirrors
# Go's `strings.HasPrefix`. An empty prefix is always true (JS parity);
# undef / non-string receivers coerce to the empty string first. The
# optional `position` re-anchors the test (UTF-16 code units, clamped to
# `[0, length]`), matching JS `"abc".startsWith("b", 1)`.

sub starts_with ($self, $recv, $prefix, $position = $OMITTED) {
    my $s = defined $recv && !ref($recv) ? "$recv" : '';
    my $p = _js_string($prefix);
    # An omitted or `undefined` position is 0; `null` is 0 too.
    unless (_omitted($position)) {
        # `position` counts UTF-16 code units, like JS (#3613).
        my $units = _utf16_units($s);
        my $n = $self->_to_integer_or_infinity($position);
        $n = 0 if $n < 0;
        $n = @$units if $n > @$units;
        return _utf16_has_at($units, _utf16_units($p), $n);
    }
    return substr($s, 0, CORE::length $p) eq $p ? 1 : 0;
}

# `String.prototype.endsWith(suffix, endPosition?)` (#1448 Tier B) —
# string → boolean (1 / 0). Mirrors Go's `strings.HasSuffix`. An empty
# suffix is always true (JS parity); a suffix longer than the string is
# false. `substr($s, -length $x)` would mis-read the whole string when
# `length $x == 0`, so that case short-circuits. The optional
# `endPosition` treats the string as if it were only that many UTF-16
# code units long (clamped to `[0, length]`), matching JS
# `"abc".endsWith("b", 2)`.

sub ends_with ($self, $recv, $suffix, $end_position = $OMITTED) {
    my $s = defined $recv && !ref($recv) ? "$recv" : '';
    my $x = _js_string($suffix);
    # An omitted or `undefined` endPosition is the length; `null` is 0.
    unless (_omitted($end_position)) {
        # `endPosition` counts UTF-16 code units, like JS (#3613).
        my $units  = _utf16_units($s);
        my $needle = _utf16_units($x);
        my $e = $self->_to_integer_or_infinity($end_position);
        $e = 0 if $e < 0;
        $e = @$units if $e > @$units;
        return _utf16_has_at($units, $needle, $e - @$needle);
    }
    return 1 if $x eq '';
    return 0 if CORE::length($s) < CORE::length($x);
    return substr($s, -CORE::length $x) eq $x ? 1 : 0;
}

# JS GetSubstitution for a string pattern that matched `$s` from `$start` to
# `$end`: `$$`, `$&`, `` $` `` and `$'` expand. A string pattern has no
# captures, so `$1` and `$<name>` stay literal. The `/e` result is inserted
# as is, so nothing in it is read again as Perl replacement syntax.
sub _expand_replacement ($s, $start, $end, $replacement) {
    return $replacement =~ s{\$([\$\&`'])}{
          $1 eq '$' ? '$'
        : $1 eq '&' ? substr($s, $start, $end - $start)
        : $1 eq '`' ? substr($s, 0, $start)
        :             substr($s, $end)
    }ger;
}

# `String.prototype.replace(pattern, replacement)` — string-pattern
# form only (#1448 Tier B), replacing the FIRST occurrence (JS string-
# pattern semantics). Spliced via index/substr rather than `s///` so the
# pattern is literal; the replacement expands the `$` patterns JS does. An
# empty pattern inserts the replacement at the front
# (`"abc".replace("", "X")` → "Xabc").

sub replace ($self, $recv, $pattern, $replacement) {
    my $s = defined $recv && !ref($recv) ? "$recv" : '';
    # The pattern and the replacement are JS ToString'd.
    my $o = _js_string($pattern);
    my $n = _js_string($replacement);
    my $i = index($s, $o);
    return $s if $i < 0;
    my $end = $i + CORE::length($o);
    return substr($s, 0, $i) . _expand_replacement($s, $i, $end, $n) . substr($s, $end);
}

# `String.prototype.replaceAll(pattern, replacement)` — string-pattern
# form only (#2182), replacing EVERY occurrence (the all-occurrences
# sibling of `replace` above), looped forward from each match's end. An
# empty pattern matches at every boundary, including before the first and
# after the last character (`"abc".replaceAll("", "X")` -> "XaXbXcX"),
# matching JS.

sub replace_all ($self, $recv, $pattern, $replacement) {
    my $s = defined $recv && !ref($recv) ? "$recv" : '';
    # The pattern and the replacement are JS ToString'd.
    my $o = _js_string($pattern);
    my $n = _js_string($replacement);
    my $olen = CORE::length($o);
    my $out = '';
    my $copied = 0;
    my $from = 0;
    while ($from <= CORE::length($s)) {
        my $i = index($s, $o, $from);
        last if $i < 0;
        my $end = $i + $olen;
        $out .= substr($s, $copied, $i - $copied) . _expand_replacement($s, $i, $end, $n);
        $copied = $end;
        $from = $olen ? $end : $end + 1;
    }
    return $out . substr($s, $copied);
}

# `queryHref(base, { … })` (#2042) — build `"$base?k=v&…"` from a flat list of
# (guard, key, value) triples. A pair is included iff its guard is truthy AND
# its value is a non-empty string, mirroring the client `queryHref`'s `if
# (value)` over string values: the adapter passes the guard `1` for a plain
# `key: v`, or the lowered condition for `key: cond ? v : undefined`. Repeating a
# key overwrites the value at its first position (`URLSearchParams.set`
# semantics).
#
# A value may instead be an array ref, which APPENDS one pair per non-empty
# member (`{ tag => ['a','b'] }` → `tag=a&tag=b`, i.e. `URLSearchParams.append`);
# empty members are skipped, so an empty/all-empty array contributes nothing.
#
# Keys/values are form-encoded to equal the browser render byte-for-byte; no
# surviving pair yields the bare base.
sub query ($self, $base, @triples) {
    my $b = defined $base && !ref($base) ? "$base" : '';
    my (@pairs, %pos);
    my $i = 0;
    while ($i + 2 < @triples) {
        my ($guard, $key, $val) = @triples[$i, $i + 1, $i + 2];
        $i += 3;
        next unless $guard;
        $key = defined $key && !ref($key) ? "$key" : '';
        if (ref($val) eq 'ARRAY') {
            # Append each non-empty member; appended pairs never overwrite, so
            # they don't participate in the set()-position map.
            for my $m (@$val) {
                my $s = defined $m && !ref($m) ? "$m" : '';
                next if $s eq '';
                push @pairs, [$key, $s];
            }
            next;
        }
        $val = defined $val && !ref($val) ? "$val" : '';
        next if $val eq '';
        if (exists $pos{$key}) {
            $pairs[$pos{$key}][1] = $val;
        }
        else {
            $pos{$key} = scalar @pairs;
            push @pairs, [$key, $val];
        }
    }
    return $b unless @pairs;
    return "$b?" . CORE::join('&', map { _form_escape($_->[0]) . '=' . _form_escape($_->[1]) } @pairs);
}

# `String.prototype.repeat(n)` — the receiver concatenated n times
# (#1448 Tier B), via Perl's `x` operator. JS throws RangeError for a
# negative count, but SSR templates degrade to the empty string rather
# than dying mid-render, so a count <= 0 returns "" (Go's `bf_repeat`
# applies the same clamp). The count is truncated toward zero
# (`int`), matching JS's ToIntegerOrInfinity on `"a".repeat(3.7)`.

sub repeat ($self, $recv, $count = $OMITTED) {
    my $s = defined $recv && !ref($recv) ? "$recv" : '';
    # ToIntegerOrInfinity: an omitted, `undefined` or `null` count is 0.
    my $n = $self->_to_integer_or_infinity(_omitted($count) ? $UNDEF : $count);
    return $n <= 0 ? '' : $s x $n;
}

# `String.prototype.padStart` / `padEnd` (#1448 Tier B) — pad the
# receiver to `$target` characters with `$pad` (default a single space)
# repeated and truncated to fill, prepended or appended. Length is
# measured in characters (Perl `length`), matching Go's rune-based
# `bf_pad_*` — diverges from JS's UTF-16-unit length only for
# astral-plane input. An empty pad, or a receiver already >= `$target`,
# returns the receiver unchanged (JS parity). The `$target` is
# truncated toward zero (JS ToLength on the first arg).

sub _pad ($self, $s, $target, $pad, $at_start) {
    # An omitted or `undefined` pad string is a space; any other one is
    # ToString'd (`null` pads with "null"). The target is ToIntegerOrInfinity'd.
    $pad = _omitted($pad) ? ' ' : _js_string($pad);
    return $s if $pad eq '';
    my $len = CORE::length $s;
    my $t   = $self->_to_integer_or_infinity(_omitted($target) ? $UNDEF : $target);
    return $s if $len >= $t;
    my $need = $t - $len;
    # Repeat enough copies to cover $need, then trim to exactly $need.
    my $fill = substr($pad x (int($need / CORE::length($pad)) + 1), 0, $need);
    return $at_start ? $fill . $s : $s . $fill;
}

sub pad_start ($self, $recv, $target = $OMITTED, $pad = $OMITTED) {
    my $s = defined $recv && !ref($recv) ? "$recv" : '';
    return $self->_pad($s, $target, $pad, 1);
}

sub pad_end ($self, $recv, $target = $OMITTED, $pad = $OMITTED) {
    my $s = defined $recv && !ref($recv) ? "$recv" : '';
    return $self->_pad($s, $target, $pad, 0);
}

# JS `ToUint32` (`split`'s limit): NaN and the infinities are 0.
sub _to_uint32 ($value) {
    my $n = _js_number($value);
    return 0 if $n != $n || $n == 9**9**9 || $n == -(9**9**9);
    my $t = $n < 0 ? POSIX::ceil($n) : POSIX::floor($n);
    $t = POSIX::fmod($t, 4294967296);
    $t += 4294967296 if $t < 0;
    return $t;
}

# A row field's value: JS `item.key`, `undefined` when the row has no such
# field (or is no object).
sub _field_value ($item, $key) {
    return $UNDEF unless ref($item) eq 'HASH';
    return exists $item->{$key} ? $item->{$key} : $UNDEF;
}

# `Array.prototype.sort(cmp)` / `Array.prototype.toSorted(cmp)`
# lowering (#1448 Tier B). Non-mutating — JS's mutate-vs-new
# distinction is moot in SSR template context.
#
# Opts hash-ref. The compiler emits a `keys` list of per-key hashes
# in priority order; each hash carries:
#
#   key_kind     => 'self' | 'field'
#   key          => '' when key_kind eq 'self'; field name verbatim
#                   from the comparator AST (e.g. 'price', 'createdAt')
#                   when key_kind eq 'field' — no case normalisation
#                   applied. Perl hash lookups are case-sensitive so
#                   the key here must match the actual hash key the
#                   user populated.
#   compare_type => 'numeric' | 'string' | 'auto'
#   direction    => 'asc' | 'desc'
#
# Accepted comparator catalogue (gated upstream at parse time —
# anything outside refuses with BF101 before reaching this helper):
#
#   (a,b) => a.f - b.f                       → field, numeric
#   (a,b) => a - b                           → self,  numeric
#   (a,b) => a[.f].localeCompare(b[.f])      → field|self, string
#   (a,b) => a.f > b.f ? 1 : -1              → field|self, auto
#   any of the above ||-chained              → multi-key tie-breaks
#   (and reversed-operand variants for `desc`).
#
# `auto` (relational-ternary lowering) compares numerically when both
# keys `looks_like_number`, else lexically — Go's `bf_sort` applies the
# same rule so the two template adapters stay byte-equal.
#
# A future `nulls => 'first' | 'last'` knob can land per key without
# churn — the opts hash is the right place to grow.

# Evaluator-driven sort / reduce (#2018): the comparator / reducer body rides
# as a serialized-ParsedExpr JSON string and is evaluated per element, delegating
# to the shared BarefootJS::Evaluator. The adapter emits `bf->sort_eval(...)` /
# `bf->reduce_eval(...)` for any pure comparator / reducer body; a body it can't
# model (e.g. localeCompare) keeps the legacy `bf->sort` / `bf->reduce` path.
sub sort_eval ($self, $recv, $cmp_json, $param_a, $param_b, $base_env = {}) {
    return BarefootJS::Evaluator::sort_by_json($recv, $cmp_json, $param_a, $param_b, $base_env);
}

sub reduce_eval ($self, $recv, $body_json, $acc_name, $item_name, $init, $direction = 'left', $base_env = {}) {
    return BarefootJS::Evaluator::fold_json($recv, $body_json, $acc_name, $item_name, $init, $direction, $base_env);
}

# Evaluator-driven higher-order predicates (#2018, P2): the predicate body
# rides as a serialized-ParsedExpr JSON string evaluated per element, delegating
# to the shared BarefootJS::Evaluator. The adapter emits `bf->filter_eval(...)`
# etc. for any pure predicate; a body it can't model (e.g. a method-call
# predicate) keeps the legacy `grep` / `bf->find` path. `find_eval` /
# `find_index_eval` take a `$forward` flag (false → findLast / findLastIndex).
sub filter_eval ($self, $recv, $pred_json, $param, $base_env = {}) {
    return BarefootJS::Evaluator::filter_json($recv, $pred_json, $param, $base_env);
}

sub every_eval ($self, $recv, $pred_json, $param, $base_env = {}) {
    return BarefootJS::Evaluator::every_json($recv, $pred_json, $param, $base_env);
}

sub some_eval ($self, $recv, $pred_json, $param, $base_env = {}) {
    return BarefootJS::Evaluator::some_json($recv, $pred_json, $param, $base_env);
}

sub find_eval ($self, $recv, $pred_json, $param, $forward = 1, $base_env = {}) {
    return BarefootJS::Evaluator::find_json($recv, $pred_json, $param, $forward, $base_env);
}

sub find_index_eval ($self, $recv, $pred_json, $param, $forward = 1, $base_env = {}) {
    return BarefootJS::Evaluator::find_index_json($recv, $pred_json, $param, $forward, $base_env);
}

sub flat_map_eval ($self, $recv, $proj_json, $param, $base_env = {}) {
    return BarefootJS::Evaluator::flat_map_json($recv, $proj_json, $param, $base_env);
}

# Value-producing `.map(cb)` (#2073): project each element through the
# serialized projection body, one result per element (no flatten). Composes
# through the array-method chain (`.map(cb).join(' ')`).
sub map_eval ($self, $recv, $proj_json, $param, $base_env = {}) {
    return BarefootJS::Evaluator::map_json($recv, $proj_json, $param, $base_env);
}

sub sort ($self, $recv, $opts = {}) {
    return [] unless ref($recv) eq 'ARRAY';

    # Normalise the per-key specs (priority order, length >= 1).
    my @spec = map {
        {
            key_kind     => $_->{key_kind}     // 'self',
            key          => $_->{key}          // '',
            compare_type => $_->{compare_type} // 'numeric',
            direction    => $_->{direction}    // 'asc',
        }
    } @{ $opts->{keys} // [] };
    return [ @$recv ] unless @spec;

    # JS moves every `undefined` element to the end without handing it to
    # the comparator.
    my @tail = grep { _undef_p($_) } @$recv;

    # Schwartzian transform: project each item to all its sort keys
    # once, then compare projected keys. Cheaper than re-resolving the
    # field accessors inside every comparison for non-trivial arrays.
    my @keyed = map {
        my $item = $_;
        my @ks = map {
            $_->{key_kind} eq 'field' ? _field_value($item, $_->{key}) : $item;
        } @spec;
        [ \@ks, $item ];
    } grep { !_undef_p($_) } @$recv;

    my $cmp = sub {
        for my $i (0 .. $#spec) {
            my $sp = $spec[$i];
            my $c  = _compare_sort_key($a->[0][$i], $b->[0][$i], $sp->{compare_type});
            next if $c == 0;            # tie on this key — try the next
            return $sp->{direction} eq 'desc' ? -$c : $c;
        }
        return 0;
    };

    my @sorted = sort $cmp @keyed;
    return [ (map { $_->[1] } @sorted), @tail ];
}

# Compare two projected keys, ascending orientation (-1 / 0 / 1); the
# caller negates for 'desc'. 'auto' compares numerically when both
# keys look like numbers, else lexically (matches Go's `bf_sort`).
# A nil key (`null` / `undefined`) reads as '' lexically and `null` as 0
# numerically, so the order stays total without warnings; a numeric
# `a.f - b.f` over an `undefined` key is NaN, which the sort reads as
# "equal".
sub _compare_sort_key ($av, $bv, $compare_type) {
    my $str = sub ($v) { _nullish($v) ? '' : $v };
    if ($compare_type eq 'string') {
        return $str->($av) cmp $str->($bv);
    }
    if ($compare_type eq 'auto') {
        if (!_undef_p($av) && !_undef_p($bv) && looks_like_number($av // '') && looks_like_number($bv // '')) {
            return ($av // 0) <=> ($bv // 0);
        }
        return $str->($av) cmp $str->($bv);
    }
    return 0 if _undef_p($av) || _undef_p($bv);
    return ($av // 0) <=> ($bv // 0);    # numeric
}

# Fold an array into a scalar via the arithmetic-fold catalogue
# (#1448 Tier C). Mirrors Go's `bf_reduce` and JS `reduce(fn, init)` /
# `reduceRight(fn, init)` for the shapes `(acc, x) => acc <op> x` /
# `(acc, x) => acc <op> x.field`:
#
#   bf->reduce($recv, {
#     op        => '+' | '*',
#     key_kind  => 'self' | 'field',
#     key       => '<field>',         # when key_kind eq 'field'
#     type      => 'numeric' | 'string',
#     init      => <seed>,            # number, or string for concat
#     direction => 'left' | 'right',  # 'right' = reduceRight (default 'left')
#   })
#
# Numeric folds accumulate with `+` / `*` (non-numeric keys coalesce to
# 0); string folds concatenate via `bf->string` (undef → ''). The init
# seeds the accumulator, so an empty array returns it unchanged — exactly
# like JS. `direction => 'right'` folds right-to-left (reduceRight); only
# observable for string concat, since numeric sum / product commute.
# Float stringification can diverge from Go's for inexact binary
# fractions (e.g. 0.1 + 0.2); integer sums — the common case — agree.
sub reduce ($self, $recv, $opts = {}) {
    my $op        = $opts->{op}        // '+';
    my $key_kind  = $opts->{key_kind}  // 'self';
    my $key       = $opts->{key}       // '';
    my $type      = $opts->{type}      // 'numeric';
    my $direction = $opts->{direction} // 'left';

    my @items = ref($recv) eq 'ARRAY' ? @$recv : ();
    # reduceRight folds right-to-left; reversing the snapshot keeps the
    # single forward loop below. Only observable for string concat —
    # numeric sum / product commute. Qualify as CORE::reverse — this
    # package defines `sub reverse` (the `.reverse()` helper), so a bare
    # `reverse` is ambiguous under `use warnings`.
    @items = CORE::reverse(@items) if $direction eq 'right';
    my $project = sub ($item) {
        $key_kind eq 'field' && ref($item) eq 'HASH' ? $item->{$key} : $item;
    };
    # The catalogue folds read a nil (`null` / `undefined`) item as '' / 0
    # (`string` / the numeric guard below), as they always have.

    if ($type eq 'string') {
        my $acc = $opts->{init} // '';
        $acc .= $self->string($project->($_)) for @items;
        return $acc;
    }

    my $acc = $opts->{init} // 0;
    for my $item (@items) {
        my $n = $project->($item);
        # Guard `defined` before `looks_like_number` so a missing field
        # (undef) folds as 0 without an "uninitialized value" warning
        # under `use warnings` — matching the `$av // ''` style `sort` uses.
        $n = 0 if _nullish($n) || !looks_like_number($n);
        $op eq '*' ? ($acc *= $n) : ($acc += $n);
    }
    return $acc;
}

# ---------------------------------------------------------------------------
# JSX intrinsic-element spread (#1407)
# ---------------------------------------------------------------------------
#
# Mirrors the JS `spreadAttrs` runtime
# (`packages/client/src/runtime/spread-attrs.ts`) and the Go adapter's
# `bf.SpreadAttrs` so SSR output stays byte-equal across the three
# adapters. Generated Mojo templates invoke this as
# `<%== bf->spread_attrs($bag) %>`.
#
# Skip rules: nil/false values, event handlers (`on[A-Z]…` shape
# matching JS `key[2] === key[2].toUpperCase()` — true for any
# character whose uppercase is itself, including digits and
# underscore), `children`. `ref` is intentionally NOT filtered,
# matching the JS reference.
#
# Key remap: className → class, htmlFor → for; SVG camelCase
# attrs preserved (case-sensitive XML spec); other camelCase keys
# lowered to kebab-case with a leading `-` for an initial
# uppercase letter (mirrors JS `key.replace(/([A-Z])/g, '-$1')`).
#
# `style` is routed through `_style_to_css` so object literals
# serialise to a real CSS string instead of Perl's default
# `HASH(0x...)` form.
#
# Output is deterministic: keys are sorted alphabetically before
# emission, matching the Go adapter's `sort.Strings(keys)` policy
# and Mojo::JSON's marshal order.
#
# The return value is a Mojo::ByteStream so the calling template's
# `<%==` raw-emit skips re-escaping (the helper has already
# HTML-escaped each value).

my %SVG_CAMEL_CASE_ATTRS = map { $_ => 1 } qw(
    allowReorder attributeName attributeType autoReverse
    baseFrequency baseProfile calcMode clipPathUnits
    contentScriptType contentStyleType diffuseConstant edgeMode
    externalResourcesRequired filterRes filterUnits glyphRef
    gradientTransform gradientUnits kernelMatrix kernelUnitLength
    keyPoints keySplines keyTimes lengthAdjust limitingConeAngle
    markerHeight markerUnits markerWidth maskContentUnits
    maskUnits numOctaves pathLength patternContentUnits
    patternTransform patternUnits pointsAtX pointsAtY pointsAtZ
    preserveAlpha preserveAspectRatio primitiveUnits refX refY
    repeatCount repeatDur requiredExtensions requiredFeatures
    specularConstant specularExponent spreadMethod startOffset
    stdDeviation stitchTiles surfaceScale systemLanguage
    tableValues targetX targetY textLength viewBox viewTarget
    xChannelSelector yChannelSelector zoomAndPan
);

sub _to_attr_name ($key) {
    return 'class' if $key eq 'className';
    return 'for'   if $key eq 'htmlFor';
    return $key    if $SVG_CAMEL_CASE_ATTRS{$key};
    # camelCase → kebab-case, with a leading `-` for an initial
    # uppercase letter (JS-reference parity, even though that case
    # produces an HTML-invalid attribute name — same documented
    # behaviour as the Go adapter's `toAttrName`).
    my $out = $key;
    $out =~ s/([A-Z])/-\L$1/g;
    return $out;
}

sub _form_escape ($s) {
    # application/x-www-form-urlencoded serialisation, matching the browser's
    # `URLSearchParams` (which the SSR query render must equal): keep ASCII
    # alphanumerics and `* - . _`; encode every other byte as `%XX` (UPPER hex);
    # space → `+`. Non-ASCII is encoded byte-wise over its UTF-8 bytes.
    my $bytes = defined $s ? "$s" : '';
    utf8::encode($bytes) if utf8::is_utf8($bytes);
    $bytes =~ s/([^A-Za-z0-9*\-._ ])/sprintf('%%%02X', ord($1))/ge;
    $bytes =~ tr/ /+/;
    return $bytes;
}

sub _html_escape ($value) {
    # HTML attribute-value escape for SSR string emission. The
    # spread bag's values reach the browser as part of a generated
    # `key="..."` substring inside the rendered HTML, so the
    # escape set has to cover everything that could break either
    # the surrounding double-quoted attribute or the enclosing
    # tag: `&`, `<`, `>`, `"`, and `'`. Matches Go's
    # `template.HTMLEscapeString` semantics byte-for-byte (using
    # `&#34;` / `&#39;` for quotes rather than the named entities)
    # so the SSR output is identical across the Go and Mojo
    # adapters (#1407, #1413 review). The CSR-side
    # `applyRestAttrs` calls `el.setAttribute(name, String(value))`
    # — which does its own DOM-level escaping in the browser —
    # so JS doesn't need an explicit escape pass; Perl/Go emit a
    # string, so we do.
    my $s = defined $value ? "$value" : '';
    $s =~ s/&/&amp;/g;
    $s =~ s/</&lt;/g;
    $s =~ s/>/&gt;/g;
    $s =~ s/"/&#34;/g;
    $s =~ s/'/&#39;/g;
    return $s;
}

my %VOID_ELEMENTS = map { $_ => 1 }
    qw(area base br col embed hr img input link meta param source track wbr);

# Rendered markup as the text of an attribute value. `<`, `>`, `"` and `'` are
# always escaped. `&` is escaped inside a tag and inside an element, so the
# value reads back as the markup itself; text outside any element is already
# escaped, so its character references are kept and it is not encoded twice.
# Shared cases: adapter-tests/vectors/attr-markup.json.
sub _escape_markup_attr ($html) {
    my @parts = split /(<[^<>]*>)/, $html, -1;
    my $depth = 0;
    my $out = '';
    for my $i (0 .. $#parts) {
        my $part = $parts[$i];
        if ($i % 2) {
            if (index($part, '</') == 0) {
                $depth-- if $depth > 0;
            }
            elsif ($part =~ m{\A<([A-Za-z][^\s/>]*)} && !$VOID_ELEMENTS{ CORE::lc($1) } && $part !~ m{/>\z}) {
                $depth++;
            }
            $out .= _html_escape($part);
        }
        elsif ($depth) {
            $out .= _html_escape($part);
        }
        else {
            my $text = $part;
            $text =~ s/&(?!(?:[A-Za-z][A-Za-z0-9]*|#[0-9]+|#[xX][0-9A-Fa-f]+);)/&amp;/g;
            $text =~ s/</&lt;/g;
            $text =~ s/>/&gt;/g;
            $text =~ s/"/&#34;/g;
            $text =~ s/'/&#39;/g;
            $out .= $text;
        }
    }
    return $out;
}

# The print of a dynamic attribute value. Markup a component received (JSX
# children, a JSX-valued prop) would be emitted by the engine as it is inside an
# attribute too, so it is escaped here. Any other value is returned unchanged
# for the engine to escape.
sub attr_value ($self, $value = undef) {
    return $value unless _is_markup($value);
    return $self->backend->mark_raw(_escape_markup_attr("$value"));
}

# The style-value rule, a port of packages/shared/src/style-value.ts, held to
# it by adapter-tests/vectors/style-values.json: a number gets `px` as Hono
# writes it, unless the property is a custom property, matches Hono's unitless
# pattern, or is one React treats as unitless (vendor-prefixed included).
my $HONO_UNITLESS_STYLE = qr{\A(?:a|border-im|column(?:-c|s)|flex(?:\z|-[^b])|grid-(?!.*gap)(?:ar|[^a])|font-w|li|or|sca|st|ta|wido|z)|ty\z};
my %REACT_UNITLESS_STYLE = map { $_ => 1 } qw(
    animation-iteration-count aspect-ratio border-image-outset border-image-slice
    border-image-width box-flex box-flex-group box-ordinal-group column-count columns flex
    flex-grow flex-positive flex-shrink flex-negative flex-order grid-area grid-row grid-row-end
    grid-row-span grid-row-start grid-column grid-column-end grid-column-span grid-column-start
    font-weight line-clamp line-height opacity order orphans scale tab-size widows z-index zoom
    fill-opacity flood-opacity stop-opacity stroke-dasharray stroke-dashoffset stroke-miterlimit
    stroke-opacity stroke-width
);

# The unit a style value takes on the property `$name`: 'px' or ''. Only a
# value that is a number takes one. A string that was read as a number keeps
# its string flag, as a native boolean has one, so neither counts.
sub _style_unit ($name, $value) {
    return '' unless _json_is_number($value);
    return '' if $name =~ /\A--/ || $name =~ $HONO_UNITLESS_STYLE;
    my $unprefixed = $name =~ s/\A-?(?:webkit|web-kit|moz|ms|o)-//r;
    return $REACT_UNITLESS_STYLE{$unprefixed} ? '' : 'px';
}

# A property name Hono's `isValidStylePropertyName` accepts.
my $STYLE_NAME = qr{\A[^\x00-\x20"'():;\\/\[\]\{\}\x{7F}-\x{A0}\x{1680}\x{2000}-\x{200A}\x{2028}\x{2029}\x{202F}\x{205F}\x{3000}\x{FEFF}]+\z};

sub _style_to_css ($value) {
    return undef if _nullish($value);
    # Non-hashref values pass through stringified — matches the JS
    # `typeof value !== 'object'` branch in `styleToCss`.
    if (ref($value) ne 'HASH') {
        my $s = "$value";
        return CORE::length $s ? $s : undef;
    }
    my @parts;
    for my $key (sort keys %$value) {
        my $v = $value->{$key};
        next if _nullish($v);
        my $prop = $key;
        $prop =~ s/([A-Z])/-\L$1/g;
        # A number that gets a unit is spelled as JS spells it.
        my $unit = _style_unit($prop, $v);
        my $text = $unit ? BarefootJS::Evaluator::_format_number($v + 0) . $unit : "$v";
        # A hash is data: a declaration Hono would leave out is left out.
        next unless $prop =~ $STYLE_NAME && !_has_unsafe_style_value($text);
        push @parts, "$prop:$text";
    }
    return @parts ? CORE::join(';', @parts) : undef;
}


# Object-rest residual for a `.map()` destructure binding
# (`{ id, ...rest } => …`, #2087 Phase B): returns a NEW hashref holding
# every key of `$bag` except those named in `$keys` (an ARRAY ref of key
# strings). This is plain JS destructure semantics (`const { id, ...rest }
# = item`) — unlike `spread_attrs` below, there's no event-handler /
# `children` filtering or key remapping here, because the residual is a
# *value* the template may read fields off of (`$rest->{flag}`) or later
# forward wholesale to `spread_attrs` (`{...rest}` on an element) — either
# consumer applies its own rules downstream. A non-hashref `$bag` returns
# an empty hashref rather than dying, so this stays safe as a `my` local
# initializer even off unexpected/absent data (same defensive contract as
# `spread_attrs`'s "no bag → nothing").
# Structural scan for characters that could break a value out of a CSS
# declaration -- ported byte-for-byte from Hono's own `hasUnsafeStyleValue`
# (`hono/jsx/utils.ts`), the ORACLE this adapter's dynamic `style={{...}}`
# values must match (#2261). NOT real CSSOM property validation. Every
# character this scan tests is ASCII, so scanning by character (this file's
# `use utf8` makes Perl string ops character-indexed) agrees with Hono's
# UTF-16-code-unit scan for every input -- a non-ASCII codepoint can never
# spuriously match one of these single-character comparisons.
sub _has_unsafe_style_value ($value) {
    my $quote = '';
    my @block_stack;
    my $len = CORE::length $value;
    my $i = 0;
    while ($i < $len) {
        my $c = substr($value, $i, 1);
        if ($c eq '\\') {
            return 1 if $i == $len - 1;
            $i++;
        }
        elsif ($quote ne '') {
            return 1 if $c eq "\n" || $c eq "\f" || $c eq "\r";
            $quote = '' if $c eq $quote;
        }
        elsif ($c eq '/' && $i + 1 < $len && substr($value, $i + 1, 1) eq '*') {
            my $end = index($value, '*/', $i + 2);
            return 1 if $end < 0;
            $i = $end + 1;
        }
        elsif ($c eq '"' || $c eq "'") {
            $quote = $c;
        }
        elsif ($c eq '(') {
            push @block_stack, ')';
        }
        elsif ($c eq '[') {
            push @block_stack, ']';
        }
        elsif ($c eq '{' || $c eq '}') {
            return 1;
        }
        elsif ($c eq ')' || $c eq ']') {
            return 1 if !@block_stack || $block_stack[-1] ne $c;
            pop @block_stack;
        }
        elsif ($c eq ';' && !@block_stack) {
            return 1;
        }
        $i++;
    }
    return ($quote ne '' || @block_stack) ? 1 : 0;
}

# Builds the CSS string for a `style={{...}}` JSX object-literal attribute
# (#2261). `@pairs` alternates CSS key (always compile-time-known), then
# value. A value that fails `_has_unsafe_style_value` (after JS-`String()`-
# style stringification) is DROPPED -- the whole `key:value` pair is
# omitted -- matching Hono's oracle exactly. The joined string is STILL
# HTML-escaped (mirroring Hono's own `escapeToBuffer` call) since a
# structurally "safe" value can still carry a literal `"`/`'`/`&`. Marked
# raw so the calling template's raw-emit form doesn't re-escape it.
sub style_object ($self, @pairs) {
    my @parts;
    for (my $i = 0; $i + 1 < @pairs; $i += 2) {
        my $key = $self->string($pairs[$i]);
        my $value = $self->string($pairs[$i + 1]) . _style_unit($key, $pairs[$i + 1]);
        next if _has_unsafe_style_value($value);
        push @parts, _html_escape($key) . ":" . _html_escape($value);
    }
    return $self->backend->mark_raw(CORE::join(';', @parts));
}

sub omit ($self, $bag, $keys) {
    return {} unless defined $bag && ref($bag) eq 'HASH';
    my %exclude = map { $_ => 1 } @$keys;
    return { map { $_ => $bag->{$_} } grep { !$exclude{$_} } keys %$bag };
}

sub spread_attrs ($self, $bag) {
    return '' unless defined $bag && ref($bag) eq 'HASH';
    my @parts;
    for my $key (sort keys %$bag) {
        # Event handlers: skip when key starts `on` and the third
        # character is its own uppercase form (uppercase letter,
        # digit, underscore, …). Mirrors the JS predicate.
        if (CORE::length($key) > 2 && substr($key, 0, 2) eq 'on') {
            my $c = substr($key, 2, 1);
            next if CORE::uc($c) eq $c;
        }
        next if $key eq 'children';
        # Caller keys must form one attribute name. Reject JS whitespace and
        # delimiters that could end the attribute or start another.
        my $name = _to_attr_name($key);
        next unless $name =~ m{\A[^\x09-\x0D\x20\x{00A0}\x{1680}\x{2000}-\x{200A}\x{2028}\x{2029}\x{202F}\x{205F}\x{3000}\x{FEFF}"'<>/=]+\z};
        my $val = $bag->{$key};
        # null / undefined → drop.
        next if _nullish($val);
        # Boolean values arrive as Mojo::JSON sentinel objects
        # (`Mojo::JSON::true` / `false`) — both from JSON-deserialised
        # props and from the test harness's `toPerlLiteral`
        # (which emits the sentinels rather than plain 0/1 to avoid
        # conflating booleans with numeric attribute values like
        # `tabindex="0"`). The contract is: callers MUST use the
        # sentinels for boolean values; plain Perl scalars 0/1
        # render as numeric attribute values, matching how JS
        # `spreadAttrs` treats a `0`/`1` JS number.
        if (ref($val) eq 'JSON::PP::Boolean' || ref($val) eq 'Mojo::JSON::_Bool') {
            next unless $val;
            push @parts, $name;
            next;
        }
        # `style` routes through `_style_to_css` so object literals
        # serialise to a real CSS string.
        if ($key eq 'style') {
            my $css = _style_to_css($val);
            next unless defined $css && CORE::length $css;
            push @parts, qq{style="} . _html_escape($css) . qq{"};
            next;
        }
        push @parts, $name . qq{="} . _html_escape($val) . qq{"};
    }
    return '' unless @parts;
    # Mark the result raw so the calling template's `<%==` raw-emit
    # doesn't re-escape the already-escaped values (the Mojo backend
    # returns a Mojo::ByteStream).
    return $self->backend->mark_raw(CORE::join(' ', @parts));
}

# ---------------------------------------------------------------------------
# BarefootJS::ScopeId -- deterministic, position-only scope ids
# (spec/scope-ids.md). Perl port of packages/shared/src/scope-id.ts, held to
# packages/adapter-tests/vectors/scope-ids.json by t/scope_id_vectors.t. A
# server render names every component instance with a `bf-s` id: `Name_` + 6
# base36 characters + a unit tag (+ an async tag).
#
#   * The UNIT is what the router swaps or keeps as a whole: the document (the
#     shell), the children of one `<Region>`, one permanent node, one fragment
#     response. Its tag is spelled from the name the author wrote by an
#     injective escape, so ids of two units never share a text.
#   * The 6 characters hash the instance's POSITION in its unit, never its
#     props. A component a compiled parent renders (`child`) is placed by the
#     parent's slot scope and its row path; a component nothing compiled placed
#     (`root`) is placed by its call path.
#   * Within one async domain a per-render set of the id bases already used
#     settles the rest (duplicate loop keys, a hash collision): the occurrence
#     number `k` advances until the base is free. This runtime has no async
#     domains, so a render holds one set.
#
# A unit is a hashref `{ kind => 'document' }`, `{ kind => 'region', id => ... }`,
# `{ kind => 'permanent', key => ... }` or `{ kind => 'fragment', namespace =>
# ... }`. A position is a hashref
#
#   { kind => 'child', unit => $unit, parent => $slot_scope, row => $row_path }
#   { kind => 'root',  unit => $unit, path => $call_path }
#
# each with an optional `async => [ordinals]`. Text is read as Perl characters
# (a decoded string); it is hashed as its UTF-8 bytes.
# ---------------------------------------------------------------------------
package BarefootJS::ScopeId;

# A literal, for the same reason as BarefootJS::Date's (see the note there).
our $VERSION = "0.47.1";

# Length of the base36 part after `Name_`. Existing selectors expect 6.
use constant SCOPE_ID_SUFFIX_LENGTH => 6;
# 36**6: the suffix space. Below 2**32, so a 32-bit hash covers it.
use constant SUFFIX_SPACE => 2_176_782_336;

our $DOCUMENT_UNIT = { kind => 'document' };

# The tag sigil per unit kind. `!` is reserved for ids the browser mints.
my %UNIT_SIGIL = (region => '.', permanent => '~', fragment => '^');

my @BASE36 = ('0' .. '9', 'a' .. 'z');

# FNV-1a, 32 bits, over the UTF-8 bytes of `$text`. The multiply by the FNV
# prime 0x01000193 (= 0x0100 * 2**16 + 0x0193) is split into 16-bit halves
# with every intermediate below 2**33 and the result reduced by hand, so the
# answer is the same on a 32-bit perl (where a wider product silently turns
# into a double) and does not rely on 64-bit integers.
sub fnv1a32 ($text) {
    my $bytes = $text;
    utf8::encode($bytes);
    my $h = 0x811C9DC5;
    for my $byte (unpack 'C*', $bytes) {
        $h ^= $byte;
        my ($lo, $hi) = ($h & 0xFFFF, $h >> 16);
        my $cross = (($hi * 0x0193) + ($lo * 0x0100)) & 0xFFFF;
        my $low   = $lo * 0x0193;
        $h = ($cross << 16) + $low;
        $h -= 4_294_967_296 while $h >= 4_294_967_296;
    }
    return $h;
}

# `$n` (a non-negative integer) in lowercase base36.
sub to_base36 ($n) {
    return '0' if $n == 0;
    my $out = '';
    while ($n > 0) {
        $out = $BASE36[$n % 36] . $out;
        $n = int($n / 36);
    }
    return $out;
}

# Spell an author-written name in the tag alphabet: `[A-Za-z0-9]` as it is,
# every other UTF-8 byte as `-` and two lowercase hex digits.
sub escape_unit_name ($text) {
    my $bytes = $text;
    utf8::encode($bytes);
    return join '', map { /[A-Za-z0-9]/ ? $_ : sprintf('-%02x', ord) } split //, $bytes;
}

# The tag a unit appends to every id minted in it.
sub unit_tag ($unit) {
    my $kind = $unit->{kind};
    return '' if $kind eq 'document';
    return $UNIT_SIGIL{region}    . escape_unit_name($unit->{id})        if $kind eq 'region';
    return $UNIT_SIGIL{permanent} . escape_unit_name($unit->{key})       if $kind eq 'permanent';
    return $UNIT_SIGIL{fragment}  . escape_unit_name($unit->{namespace}) if $kind eq 'fragment';
    die "[barefootjs] unknown scope unit kind '$kind'\n";
}

# `:` and the boundary's ordinal in base36 for each async boundary around an
# instance, outermost first. '' outside async boundaries.
sub async_tag ($ordinals = undef) {
    my $out = '';
    for my $n (@{ $ordinals // [] }) {
        die "[barefootjs] an async boundary ordinal must be a non-negative integer, got "
          . (defined $n ? "'$n'" : 'undef') . "\n"
            unless defined $n && !ref $n && $n =~ /\A(?:0|[1-9][0-9]*)\z/;
        $out .= ':' . to_base36($n);
    }
    return $out;
}

# The text a row key contributes. A string is used as it is, an integer in
# decimal (`'10'` and `10` are one key). Any other value is stringified the way
# JS `String()` does; ids built from such keys are deterministic here but not
# guaranteed equal across adapters. A non-finite number is refused.
sub row_key_text ($key) {
    if (BarefootJS::Evaluator::_is_number($key)) {
        my $n = $key + 0;
        die "[barefootjs] a scope row key must be finite, got $key\n"
            if $n != $n || $n == 9**9**9 || $n == -(9**9**9);
    }
    return BarefootJS::Evaluator::_to_string($key);
}

# Append row keys to an encoded row path. Each key is written as
# `<utf8 bytes>:<text>`, so no key text, NUL included, can make two different
# paths read the same, and appending to a received path equals encoding the
# whole key list at once.
sub row_path ($prefix, @keys) {
    my $out = $prefix;
    for my $key (@keys) {
        my $text  = row_key_text($key);
        my $bytes = $text;
        utf8::encode($bytes);
        $out .= CORE::length($bytes) . ':' . $text;
    }
    return $out;
}

# The hash input for one position and occurrence. Fields are joined by NUL.
sub scope_id_input ($name, $position, $k) {
    my $tag = unit_tag($position->{unit});
    return join "\0", 'c', $tag, $position->{parent}, $position->{row}, $name, $k
        if $position->{kind} eq 'child';
    return join "\0", 'r', $tag, $position->{path}, $name, $k;
}

sub _scope_id_base ($name, $position, $k) {
    my $suffix = to_base36(fnv1a32(scope_id_input($name, $position, $k)) % SUFFIX_SPACE);
    $suffix = ('0' x (SCOPE_ID_SUFFIX_LENGTH - CORE::length($suffix))) . $suffix;
    return $name . '_' . $suffix;
}

sub _scope_id_tag ($position) {
    return unit_tag($position->{unit}) . async_tag($position->{async});
}

# The id for one position and occurrence: `Name_`, 6 base36 characters, the
# unit tag and the async tag.
sub scope_id ($name, $position, $k = 0) {
    return _scope_id_base($name, $position, $k) . _scope_id_tag($position);
}

# The id for `$position` whose `Name_xxxxxx` base `$used` (a hashref used as a
# set) does not hold yet; the base is recorded in `$used`. `k` starts at 0 and
# advances only when the base is taken, so the first instance at a position
# always gets `scope_id($name, $position, 0)`. Pass one set per render of one
# response (and per async domain, where a runtime has them).
sub mint_scope_id ($used, $name, $position) {
    # Validate the tag before recording anything, so a refused position leaves `$used` as it was.
    my $tag  = _scope_id_tag($position);
    my $k    = 0;
    my $base = _scope_id_base($name, $position, $k);
    $base = _scope_id_base($name, $position, ++$k) while $used->{$base};
    $used->{$base} = 1;
    return $base . $tag;
}

# The key of a permanent node: the value of `data-bf-permanent`, else the
# node's `id`; undef when neither is set, which the router reads as ordinary
# content.
sub permanent_key_of ($marker, $id = undef) {
    return $marker if defined $marker && CORE::length $marker;
    return $id     if defined $id     && CORE::length $id;
    return undef;
}

# The unit as a phrase in a message.
sub describe_scope_unit ($unit) {
    my $kind = $unit->{kind};
    return 'the document'                           if $kind eq 'document';
    return qq{the region "$unit->{id}"}             if $kind eq 'region';
    return qq{the permanent node "$unit->{key}"}    if $kind eq 'permanent';
    return qq{the fragment "$unit->{namespace}"};
}

# The ways to keep a shape the error refuses (the table in spec/scope-ids.md).
sub ownership_ways_out ($component) {
    return "Create the state inside <$component> and pass it data only; or share it with provideContext in the layout "
         . "and useContext in <$component>; or keep it in a signal created at module scope, which a client navigation does not reload.";
}

# The refusal for `$props` (`[name, why]` pairs) of `<$component>` rendered in
# `$unit` (a phrase), outside the unit of `$host` (a component name; the phrase
# "the component that renders it" when unknown). The words are
# `unsendableCrossingMessage` in packages/shared/src/unit-ownership.ts.
sub unsendable_crossing_message ($component, $unit, $host, $props) {
    my $host_text = defined $host ? "'$host'" : 'the component that renders it';
    my $listed    = join ', ', map { "'$_->[0]' ($_->[1])" } @$props;
    return "<$component> is rendered in $unit, outside the unit of $host_text. It initializes on its own there "
         . "and takes props that can be serialized; it cannot take $listed: a function, a signal or a memo "
         . "belongs to $host_text. " . ownership_ways_out($component);
}

# ---------------------------------------------------------------------------
# BarefootJS::Date -- this runtime's native date/time type, holding a single
# epoch-ms integer. Exists so a Perl host can hand `date()` (above) a real
# typed value instead of always going through the ISO-8601 string half of
# the helper's contract (mirrors the Go runtime's `time.Time` / the Ruby
# runtime's `Time` as the "native" receiver shape in spec/template-helpers.md
# "date"). Deliberately minimal: one field, one constructor -- this is a
# value wrapper, not a full calendar API.
# ---------------------------------------------------------------------------
package BarefootJS::Date;

# Must carry its own literal $VERSION. META's `provides` is built by
# Module::Metadata (see Makefile.PL), which reads each package's own
# $VERSION and reports undef for one that has none -- and since a dist
# with `provides` makes PAUSE index from META instead of scanning the
# .pm files, an undef here is what PAUSE compares against the previously
# indexed version. That reads as a *decreasing* version number and the
# package drops out of the index -- which is what happened to this one in
# BarefootJS-0.30.0, freezing it at the 0.29.0 tarball. It has to be
# a literal string: Module::Metadata evaluates the version line in a Safe
# compartment where `$BarefootJS::VERSION` is not visible and collapses to
# 0. scripts/sync-perl-versions.ts bumps every `our $VERSION` line in the
# file, so this stays in lockstep with the package version above.
our $VERSION = "0.47.1";

sub new {
    my ($class, $epoch_ms) = @_;
    return bless { epoch_ms => $epoch_ms }, $class;
}

package BarefootJS;

1;
__END__

=encoding utf8

=head1 NAME

BarefootJS - Engine- and framework-agnostic server runtime for BarefootJS marked templates

=head1 SYNOPSIS

    use BarefootJS;

    # A host injects a rendering backend (see BarefootJS::Backend::Xslate or
    # Mojolicious::Plugin::BarefootJS for shipping backends).
    my $bf = BarefootJS->new($context, { backend => $backend });

    # The compiled marked template calls the runtime as a `bf` object:
    #   <: $bf.scope_attr() :>  <: $bf.json($data) :>  <: $bf.spread_attrs($h) :>

=head1 DESCRIPTION

BarefootJS compiles JSX/TSX into a marked template plus client JS. This module
is the server-side runtime the marked templates call into at render time. It is
deliberately template-engine- and web-framework-agnostic: every operation that
depends on I<how> a template is rendered — JSON marshalling, raw-string marking,
JSX-children materialisation, and named-template rendering — is delegated to a
pluggable C<backend>.

That design lets the one runtime drive any backend. Shipping backends:

=over 4

=item * L<BarefootJS::Backend::Xslate> — Text::Xslate (Kolon); runs under any PSGI/Plack app.

=item * L<BarefootJS::Backend::Mojo> — Mojolicious (via L<Mojolicious::Plugin::BarefootJS>).

=back

The core itself pulls in only core Perl modules (C<POSIX>, C<Scalar::Util>);
no template engine or web framework is loaded unless a backend that needs one
is used.

=head1 METHODS

=head2 island

    # Mojolicious (.html.ep)
    <%= bf->island('LikeButton', id => 1, initial => 12) %>
    # Text::Xslate (Kolon)
    <: $bf.island('LikeButton', { id => 1, initial => 12 }) :>

Renders a compiled component as a self-contained island inside a template the
host application renders itself, and returns the HTML as the backend's
raw-HTML value. Each call gives the island a fresh scope id, records the props
for C<bf-p>, seeds the component's C<ssrDefaults> from the build manifest
(C<< $config->{manifest} >>, a hashref or a coderef returning one), and shares
this instance's script, preload and portal collectors, so one C<scripts> and
one C<portals> in the layout emit every island's assets once.

=head1 SEE ALSO

L<BarefootJS::Backend::Xslate>, L<Mojolicious::Plugin::BarefootJS>,
L<https://github.com/piconic-ai/barefootjs>

=head1 AUTHOR

kobaken E<lt>kentafly88@gmail.comE<gt>

=head1 LICENSE

Copyright (c) 2025-present BarefootJS Contributors.

This library is free software; you can redistribute it and/or modify it under
the MIT License. See the F<LICENSE> file in the distribution for the full text.

=cut
