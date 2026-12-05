use Test2::V0;

# props_attr — the `bf-p` hydration-payload attribute. The encoded JSON is
# embedded in a SINGLE-quoted attribute, so it must be attribute-escaped: a
# raw `'` inside a string value (e.g. a blog paragraph) terminates the
# attribute early and the client hydrates from truncated JSON (empty island
# text; found via the shared blog-ssr e2e). Same fix across the Perl,
# Python, Ruby, and Rust runtimes — keep the four tests in sync.

use FindBin qw($Bin);
use lib "$Bin/../lib";

use BarefootJS;
use JSON::PP ();

{
    package PropsAttrStubBackend;
    sub new         { bless {}, shift }
    sub encode_json { JSON::PP->new->canonical->encode($_[1]) }
}

sub bf_with {
    my ($props) = @_;
    my $bf = BarefootJS->new(undef, { backend => PropsAttrStubBackend->new });
    $bf->_props($props) if $props;
    return $bf;
}

is bf_with(undef)->props_attr, '', 'no props emits nothing';
is bf_with({})->props_attr,    '', 'empty props emits nothing';

my $attr = bf_with({ note => q{it's <b> & co} })->props_attr;
is $attr, q{ bf-p='{&#34;note&#34;:&#34;it&#39;s &lt;b&gt; &amp; co&#34;}'},
    'JSON is attribute-escaped';

my ($value) = $attr =~ /bf-p='([^']*)'/;
my %ent = ('&#34;' => '"', '&#39;' => "'", '&lt;' => '<', '&gt;' => '>', '&amp;' => '&');
(my $decoded = $value) =~ s/(&#34;|&#39;|&lt;|&gt;|&amp;)/$ent{$1}/g;
# Assign first: `is JSON::PP->...` parses as indirect-object notation.
my $parsed = JSON::PP->new->decode($decoded);
is $parsed, { note => q{it's <b> & co} },
    'attribute round-trips through entity decoding';

# A non-finite number is `null` in the payload, as `JSON.stringify` writes
# it, at any depth. JSON::PP would write a bare `Inf` / `NaN` (not JSON) and
# Mojo::JSON a string in Perl's own spelling. A string spelling one stays a
# string, and a finite number stays a number.
my $inf = 9**9**9;
my $nan = $inf - $inf;
is bf_with({ ratio => $inf, floor => -$inf, score => $nan, count => 2 })->props_attr,
    q{ bf-p='{&#34;count&#34;:2,&#34;floor&#34;:null,&#34;ratio&#34;:null,&#34;score&#34;:null}'},
    'a non-finite number prop is null';
is bf_with({ range => { min => 0, max => $inf }, samples => [1, $nan, -$inf] })->props_attr,
    q{ bf-p='{&#34;range&#34;:{&#34;max&#34;:null,&#34;min&#34;:0},&#34;samples&#34;:[1,null,null]}'},
    'a non-finite number inside an object or array prop is null';
is bf_with({ a => 'Infinity', b => 'nan', c => 'inf', d => '-Inf' })->props_attr,
    q{ bf-p='{&#34;a&#34;:&#34;Infinity&#34;,&#34;b&#34;:&#34;nan&#34;,&#34;c&#34;:&#34;inf&#34;,&#34;d&#34;:&#34;-Inf&#34;}'},
    'a string that spells a non-finite number stays a string';

{
    my $bf = bf_with({ ratio => $inf, score => $nan });
    $bf->_scope_id('Gauge_x');
    is $bf->scope_comment, '<!--bf-scope:Gauge_x|{"ratio":null,"score":null}-->',
        'a fragment root\'s scope comment carries null too';
}

done_testing;
