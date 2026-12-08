use strict;
use warnings;
use utf8;
use Test::More;
use FindBin;
use File::Spec;
use JSON::PP ();

use lib "$FindBin::Bin/../lib";
use BarefootJS;

# Golden scope-id vectors (spec/scope-ids.md): every section of
# packages/adapter-tests/vectors/scope-ids.json, generated from the JS
# reference packages/shared/src/scope-id.ts, run against BarefootJS::ScopeId:
# the hash, the id for each position kind, unit and async domain (through this
# runtime's own `row_path`), and the occurrence rule within and across async
# domains. Cases are reported by their `note`.
#
# The file is not shipped in the CPAN dist (packages/adapter-tests only exists
# in a monorepo checkout), so skip everywhere else, as t/helper_vectors.t does.

binmode Test::More->builder->$_, ':encoding(UTF-8)'
    for qw(output failure_output todo_output);

my $vectors_path = File::Spec->catfile(
    $FindBin::Bin, '..', '..', 'adapter-tests', 'vectors', 'scope-ids.json'
);
plan skip_all => 'scope-id vectors not available outside the monorepo checkout'
    unless -e $vectors_path;

my $doc = do {
    open my $fh, '<:raw', $vectors_path or die "open $vectors_path: $!";
    local $/;
    JSON::PP->new->utf8->decode(scalar <$fh>);
};

# The position of a vector case, built through this runtime's `row_path`: the
# case's own `path` / `row` / `tag` are then what it must reproduce.
sub position_of {
    my ($raw) = @_;
    my %position = (kind => $raw->{kind}, unit => $raw->{unit});
    if ($raw->{kind} eq 'child') {
        $position{parent} = $raw->{parent};
        $position{row}    = BarefootJS::ScopeId::row_path('', @{ $raw->{rowKeys} });
    } else {
        $position{path} = BarefootJS::ScopeId::row_path('', @{ $raw->{pathOrdinals} });
    }
    $position{async} = $raw->{async} if exists $raw->{async};
    return \%position;
}

subtest 'hash' => sub {
    for my $case (@{ $doc->{hash} }) {
        is BarefootJS::ScopeId::fnv1a32($case->{text}), $case->{expect}, $case->{note};
    }
};

subtest 'ids' => sub {
    for my $case (@{ $doc->{ids} }) {
        my $raw      = $case->{position};
        my $position = position_of($raw);
        my $key      = $raw->{kind} eq 'child' ? 'row' : 'path';
        my $note     = $case->{note};
        is $position->{$key}, $raw->{$key}, "$note: the encoded path";
        is BarefootJS::ScopeId::unit_tag($raw->{unit}) . BarefootJS::ScopeId::async_tag($raw->{async}),
            $raw->{tag}, "$note: the tags";
        is BarefootJS::ScopeId::scope_id_input($case->{name}, $position, $case->{k}),
            $case->{input}, "$note: the hash input";
        is BarefootJS::ScopeId::scope_id($case->{name}, $position, $case->{k}),
            $case->{expect}, "$note: the id";
    }
};

# One used-set per async domain: a domain is its ordinals.
sub mint_all {
    my ($section) = @_;
    for my $case (@{ $doc->{$section} }) {
        my (%domains, @minted);
        for my $mint (@{ $case->{mints} }) {
            my $position = position_of($mint->{position});
            my $domain   = join ',', @{ $position->{async} // [] };
            push @minted, BarefootJS::ScopeId::mint_scope_id($domains{$domain} //= {}, $mint->{name}, $position);
        }
        is_deeply \@minted, $case->{expect}, $case->{note};
    }
}

subtest 'mint'    => sub { mint_all('mint') };
subtest 'domains' => sub { mint_all('domains') };

done_testing;
