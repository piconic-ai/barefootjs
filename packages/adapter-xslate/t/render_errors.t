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

subtest 'another warning stays a warning' => sub {
    my @warnings;
    local $SIG{__WARN__} = sub { push @warnings, @_ };
    BarefootJS::Backend::Xslate::_rethrow_method_call_error("plain warning\n");
    is \@warnings, ["plain warning\n"];
};

done_testing;
