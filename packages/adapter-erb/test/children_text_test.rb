# frozen_string_literal: true

require 'minitest/autorun'
require 'tmpdir'
require 'barefoot_js'
require 'barefoot_js/backend/erb'

# What a component prints for its `children`: a plain value is text, and
# finished markup (`mark_raw`, or a host view's own `html_safe?` string) is
# printed as it is. The template mirrors what `@barefootjs/erb` emits for
# `Box({ children: kids })`.
class ChildrenTextTest < Minitest::Test
  BOX = '<%- bf.client_root("Box") -%><p><%= bf.h(bf.child_text(v[:children])) %>|<%= bf.h(bf.child_text(v[:kids])) %>|<%= bf.h(v[:title]) %></p>'
  MANIFEST = {
    Box: { markedTemplate: 'Box.erb', ssrDefaults: { kids: { propName: 'children' } } },
  }.freeze

  # A host view's string that carries its own `html_safe?`, as Rails' does.
  class HostMarkup < String
    def html_safe?
      true
    end
  end

  def render_box(children, title: '')
    Dir.mktmpdir do |dir|
      File.write(File.join(dir, 'Box.erb'), BOX)
      bf = BarefootJS::Context.new(BarefootJS::Backend::Erb.new(path: dir), manifest: MANIFEST)
      bf.island('Box', children: children, title: title)
    end
  end

  def test_a_plain_value_is_text
    assert_equal '<p>&lt;b&gt;x&lt;/b&gt; &amp; y|&lt;b&gt;x&lt;/b&gt; &amp; y|</p>', render_box('<b>x</b> & y')
    assert_equal '<p>2|2|</p>', render_box(2.0)
    assert_equal '<p>ab|ab|</p>', render_box(%w[a b])
    assert_equal '<p>||</p>', render_box(nil)
  end

  def test_finished_markup_is_printed_as_it_is
    assert_equal '<p><b>x</b>|<b>x</b>|</p>', render_box(BarefootJS::SafeString.new('<b>x</b>'))
    assert_equal '<p><b>x</b>|<b>x</b>|</p>', render_box(HostMarkup.new('<b>x</b>'))
  end

  def test_only_children_take_a_host_string_as_markup
    assert_equal '<p>a|a|&lt;i&gt;t&lt;/i&gt;</p>', render_box('a', title: HostMarkup.new('<i>t</i>'))

    shared = HostMarkup.new('<b>x</b>')
    assert_equal '<p><b>x</b>|<b>x</b>|&lt;b&gt;x&lt;/b&gt;</p>', render_box(shared, title: shared),
                 'one string object passed as both props'
  end

  # `signal_init` returns template variables, so `children` is the variable the
  # template reads.
  def test_signal_init_children
    [[HostMarkup.new('<b>x</b>'), '<b>x</b>'], ['<b>x</b>', '&lt;b&gt;x&lt;/b&gt;']].each do |children, printed|
      Dir.mktmpdir do |dir|
        File.write(File.join(dir, 'box.erb'), '<p><%= bf.h(bf.child_text(v[:children])) %>|<%= bf.h(v[:title]) %></p>')
        bf = BarefootJS::Context.new(BarefootJS::Backend::Erb.new(path: dir))
        vars = { children: children, title: children }.freeze
        bf.register_components_from_manifest(
          { 'ui/box/index' => { markedTemplate: 'box.erb' } }, signal_init: { 'box' => ->(_props) { vars } },
        )
        assert_equal "<p>#{printed}|&lt;b&gt;x&lt;/b&gt;</p>", bf.render_child('box')
      end
    end
  end
end
