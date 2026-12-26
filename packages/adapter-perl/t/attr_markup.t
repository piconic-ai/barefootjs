use strict;
use warnings;
use utf8;
use Test::More;
use FindBin;
use File::Spec;
use JSON::PP ();

use lib "$FindBin::Bin/../lib";
use BarefootJS;

# Markup bound into an attribute (`bf->attr_value`): every case of
# packages/adapter-tests/vectors/attr-markup.json, shared with the other
# template runtimes. The file is not shipped in the CPAN dist, so those cases
# are skipped outside a monorepo checkout.

binmode Test::More->builder->$_, ':encoding(UTF-8)'
    for qw(output failure_output todo_output);

# A stand-in for the engines' markup wrappers, under the class name the
# runtime recognizes, so the test needs neither engine installed.
{
    package Mojo::ByteStream;
    use overload '""' => sub { ${ $_[0] } }, fallback => 1;
    package MarkupBackend;
    sub new { bless {}, shift }
    sub mark_raw { my ($self, $s) = @_; return bless \$s, 'Mojo::ByteStream' }
}

my $bf = bless { c => undef, config => {}, backend => MarkupBackend->new }, 'BarefootJS';

subtest 'other values are left to the engine' => sub {
    is $bf->attr_value('a "b" c'), 'a "b" c';
    is $bf->attr_value(3), 3;
    is $bf->attr_value(undef), undef;
};

my $vectors_path = File::Spec->catfile(
    $FindBin::Bin, '..', '..', 'adapter-tests', 'vectors', 'attr-markup.json'
);
if (-e $vectors_path) {
    my $doc = do {
        open my $fh, '<:raw', $vectors_path or die "open $vectors_path: $!";
        local $/;
        JSON::PP->new->utf8->decode(scalar <$fh>);
    };
    for my $case (@{ $doc->{cases} }) {
        my $out = $bf->attr_value($bf->backend->mark_raw($case->{html}));
        is ref($out), 'Mojo::ByteStream', "$case->{note}: stays markup";
        is "$out", $case->{expect}, $case->{note};
    }
}

done_testing;
