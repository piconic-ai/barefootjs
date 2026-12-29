use strict;
use warnings;
use utf8;
use feature 'signatures';
no warnings 'experimental::signatures';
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

# Which declarations of a spread `style` object are written at all.
my %entity = (amp => '&', lt => '<', gt => '>', quot => '"', '#34' => '"', '#39' => "'");
my $css = sub ($attr) {
    (my $text = "$attr") =~ s/\Astyle="|"\z//g;
    $text =~ s/&(amp|lt|gt|quot|#34|#39);/$entity{$1}/g;
    return $text;
};
for my $case (@{ JSON::PP->new->utf8->decode($text)->{declarations} }) {
    my ($note, $key, $value, $own) = @$case{qw(note key value expect)};
    is $css->($bf->spread_attrs({ style => { $key => $value } })), $own // '',
        "declaration: $note";
    is $css->($bf->spread_attrs({ style => { $key => $value, zIndex => 2 } })),
        CORE::join(';', grep { defined } $own, 'z-index:2'), "declaration with a sibling: $note";
    is $css->($bf->style_object($key, $value)), $own // '', "style_object declaration: $note"
        if $key eq 'content';
}

# A string that was read as a number is still a string: nothing respells it.
for my $name (qw(width opacity --gap)) {
    my $text = '007';
    my $sum  = $text + 0;
    is "" . $bf->spread_attrs({ style => { $name => $text } }),
        qq{style="$name:007"}, "spread: a numerically used string on $name";
}
my $half = '1.50';
my $sum  = $half + 0;
is "" . $bf->spread_attrs({ style => { width => $half } }), 'style="width:1.50"',
    'spread: a numerically used decimal string';

# A boolean is no number: it gets no unit and keeps its own spelling.
for my $case ([ 'native false', !!0, '', '0' ], [ 'native true', !!1, '1', '1' ],
    [ 'JSON false', JSON::PP::false, '0', 'false' ], [ 'JSON true', JSON::PP::true, '1', 'true' ])
{
    my ($note, $value, $spread, $object) = @$case;
    is "" . $bf->spread_attrs({ style => { width => $value } }), qq{style="width:$spread"},
        "spread: $note";
    is "" . $bf->style_object('width', $value), "width:$object", "style_object: $note";
}

done_testing;
