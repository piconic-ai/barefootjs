use Test2::V0;
use utf8;
use File::Temp qw(tempdir);
use File::Spec;

use BarefootJS;
use BarefootJS::Backend::Xslate;

# Text::Xslate turns a `die` inside a method call into a warning and renders an
# empty value. The backend it builds fails the render instead, so a runtime error
# (such as a prop that cannot cross into another scope unit, or a child with
# no renderer) never ends up as a
# page with an empty `bf-s`.
my $dir = tempdir(CLEANUP => 1);
sub spew { my ($name, $body) = @_;
    open my $fh, '>:encoding(UTF-8)', File::Spec->catfile($dir, $name) or die $!;
    print $fh $body; close $fh }

spew('boom.tx', "before <: \$bf.render_child('missing', {}) :> after\n");
spew('nil.tx', "<: \$missing :>\n");
spew('fine.tx', "ok <: \$bf.row_push('a') :>\n");

my $backend = BarefootJS::Backend::Xslate->new(path => [$dir]);

subtest 'a runtime error fails the render' => sub {
    my $bf = BarefootJS->new(undef, { backend => $backend });
    my $err = dies { $backend->render_named('boom', $bf, {}) };
    like $err, qr/No renderer registered for child component 'missing'/;
};

subtest 'a render without an error is unchanged' => sub {
    my $bf = BarefootJS->new(undef, { backend => $backend });
    $bf->client_root('Page');
    is $backend->render_named('fine', $bf, {}), "ok \n";
};

subtest 'a warn_handler of the caller sees the other warnings, not the errors' => sub {
    my @seen;
    my $custom = BarefootJS::Backend::Xslate->new(
        path => [$dir], xslate_options => { verbose => 2, warn_handler => sub { push @seen, $_[0] } },
    );
    my $bf = BarefootJS->new(undef, { backend => $custom });
    like dies { $custom->render_named('boom', $bf, {}) }, qr/No renderer registered/, 'the error still fails the render';
    is \@seen, [], 'the handler was not asked about it';
    my $out = $custom->render_named('nil', $bf, {});
    like $seen[0], qr/nil/i, 'an ordinary warning (printing nil) reaches it';
};

done_testing;
