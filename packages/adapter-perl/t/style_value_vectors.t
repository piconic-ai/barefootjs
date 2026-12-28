use strict;
use warnings;
use utf8;
use Test::More;
use FindBin;
use File::Spec;
use JSON::PP ();

use lib "$FindBin::Bin/../lib";
use BarefootJS;

# Golden style-value vectors: every case of
# packages/adapter-tests/vectors/style-values.json, generated from the JS
# reference packages/shared/src/style-value.ts, run through `style_object` and
# through a spread's object-valued `style`. The file is not shipped in the CPAN
# dist, so skip outside a monorepo checkout.

my $vectors_path = File::Spec->catfile(
    $FindBin::Bin, '..', '..', 'adapter-tests', 'vectors', 'style-values.json'
);
plan skip_all => 'style-value vectors not available outside the monorepo checkout'
    unless -e $vectors_path;

{
    package PureBackend;
    sub new      { bless {}, shift }
    sub mark_raw { $_[1] }
}
my $bf = bless { c => undef, config => {}, backend => PureBackend->new }, 'BarefootJS';

my $text = do {
    open my $fh, '<:raw', $vectors_path or die "$vectors_path: $!";
    local $/;
    <$fh>;
};

my $inf = 9**9**9;
my %special = (NaN => -sin($inf), Infinity => $inf, '-Infinity' => -$inf, '-0' => -0.0);

for my $case (@{ JSON::PP->new->utf8->decode($text)->{cases} }) {
    my $value = ref $case->{value} ? $special{ $case->{value}{'$num'} } : $case->{value};
    is "" . $bf->style_object($case->{cssName}, $value),
        "$case->{cssName}:$case->{expect}", "style_object: $case->{note}";
    (my $spread_name = $case->{key}) =~ s/([A-Z])/-\L$1/g;
    is "" . $bf->spread_attrs({ style => { $case->{key} => $value } }),
        qq{style="$spread_name:$case->{expect}"}, "spread: $case->{note}";
}

done_testing;
