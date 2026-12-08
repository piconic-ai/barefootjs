use Test2::V0;

# The `<Name>_<suffix>` part of a scope id (spec/scope-ids.md "Format").
#
# This file used to hold `BarefootJS::scope_id_suffix`, the random six digits a
# Perl-side id with no slot to derive from took. Its old inline form,
# `substr(rand() =~ s/^0\.//r, 0, 6)`, put a `.` into the id whenever Perl
# stringified a small `rand()` in exponent form (`3.2247e-05` -> `3.2247`), e.g.
# `TableRow_3.2247`, and that guard is what these tests keep for the id that
# replaced it: the suffix is six base36 characters, zero-padded, whatever the
# hash is, and no id the runtime mints comes from a random source at all.

use FindBin qw($Bin);
use lib "$Bin/../lib";

# Make any call to `rand` loud before BarefootJS.pm is compiled, so a mint site
# that still reached for one would die here.
BEGIN {
    *CORE::GLOBAL::rand = sub { die "a scope id must not come from rand()\n" };
}

use BarefootJS;

my $DOC = { kind => 'document' };

sub root_at { return { kind => 'root', unit => $DOC, path => $_[0] } }

subtest 'the suffix is six base36 characters' => sub {
    my @bad = grep { $_ !~ /\ATile_[0-9a-z]{6}\z/ }
        map { BarefootJS::ScopeId::scope_id('Tile', root_at($_)) } 1 .. 10_000;
    is \@bad, [], 'no malformed suffix in 10k positions';
};

subtest 'a small hash is zero-padded, with no dot' => sub {
    # Find a position whose suffix starts with `0` (about 1 in 36): the hash is
    # a function of the position, so the search is the same on every run.
    my ($padded) = grep { /\ATile_0/ } map { BarefootJS::ScopeId::scope_id('Tile', root_at($_)) } 1 .. 1000;
    like $padded, qr/\ATile_0[0-9a-z]{5}\z/, 'leading zero kept, still six characters';
    unlike $padded, qr/\./, 'no dot';
    is BarefootJS::ScopeId::to_base36(0), '0', 'base36 of zero';
    is BarefootJS::ScopeId::to_base36(2_176_782_335), 'zzzzzz', 'the largest suffix';
};

subtest 'minting uses no random source' => sub {
    my $bf = BarefootJS->new(undef, { backend => bless({}, 'NoBackend') });
    ok lives { $bf->client_root('Counter') }, 'a root mints without rand()';
    like $bf->scope_attr, qr/\ACounter_[0-9a-z]{6}\z/;
    ok lives { BarefootJS::ScopeId::mint_scope_id({}, 'Counter', root_at('')) }, 'nor does mint_scope_id';
};

subtest 'the old helper is gone' => sub {
    ok !BarefootJS->can('scope_id_suffix'), 'a host can no longer ask for a random suffix to name an id';
};

done_testing;
