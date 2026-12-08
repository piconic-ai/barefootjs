# frozen_string_literal: true

require 'minitest/autorun'
require 'tmpdir'
require 'json'
require 'barefoot_js'
require 'barefoot_js/backend/erb'

# `bf.island(name, props)` from a host template the app owns (partial
# adoption): two instances of one component and one of another, each a
# separate hydration root, with one `bf.scripts` collecting every script
# once. The component templates mirror what `@barefootjs/erb` emits for
# `LikeButton({ id, initial })` and `Counter({ start = 5 })`.
class IslandTest < Minitest::Test
  LIKE_BUTTON = <<~'ERB'
    <%- bf.register_preload('/client/runtime.js') -%>
    <%- bf.register_script('/client/LikeButton.js') -%>
    <%- bf.client_root('LikeButton') -%>
    <% v[:likes] = v[:initial] %><button class="like" bf-s="<%= bf.scope_attr %>" <%= bf.hydration_attrs %> <%= bf.props_attr %>><% if bf.truthy?(v[:liked]) %><%= bf.h('♥') %><% else %><%= bf.h('♡') %><% end %><%= bf.h(' ') %><%= bf.h(v[:likes]) %></button>
  ERB
  COUNTER = <<~'ERB'
    <%- bf.register_preload('/client/runtime.js') -%>
    <%- bf.register_script('/client/Counter.js') -%>
    <%- bf.client_root('Counter') -%>
    <% v[:count] = v[:start] %><button class="counter" bf-s="<%= bf.scope_attr %>" <%= bf.hydration_attrs %> <%= bf.props_attr %>><%= bf.h(v[:count]) %></button>
  ERB
  HOST = <<~'ERB'
    <% v[:entries].each do |e| %><article><h2><%= bf.h(e[:title]) %></h2><%= bf.island('LikeButton', id: e[:id], initial: e[:likes]) %></article>
    <% end %><%= bf.island('Counter') %>
    <%= bf.scripts %>
  ERB

  def manifest
    defaults = {
      'LikeButton' => { id: { propName: 'id' }, initial: { propName: 'initial' }, liked: { value: false } },
      'Counter' => { start: { propName: 'start', value: 5 } },
    }
    JSON.parse(JSON.generate(defaults.to_h do |name, d|
      [name, { markedTemplate: "#{name}.erb", ssrDefaults: d,
               components: { name => { markedTemplate: "#{name}.erb", ssrDefaults: d } } }]
    end), symbolize_names: true)
  end

  def render_page(manifest_arg = manifest)
    Dir.mktmpdir do |dir|
      File.write(File.join(dir, 'LikeButton.erb'), LIKE_BUTTON)
      File.write(File.join(dir, 'Counter.erb'), COUNTER)
      File.write(File.join(dir, 'index.erb'), HOST)
      backend = BarefootJS::Backend::Erb.new(path: dir)
      bf = BarefootJS::Context.new(backend, manifest: manifest_arg)
      entries = [{ id: 1, title: '<First>', likes: 12 }, { id: 2, title: 'Second', likes: 3 }]
      [backend.render_named('index', bf, { entries: entries }), bf, backend]
    end
  end

  def test_instances_get_their_own_scope_props_and_values
    html, = render_page
    scopes = html.scan(/bf-s="([^"]+)"/).flatten
    assert_equal 3, scopes.length
    assert_equal 3, scopes.uniq.length, 'every island has its own bf-s'
    assert_match(/\ALikeButton_[0-9a-z]{6}\z/, scopes[0])
    assert_equal 'LikeButton_', scopes[0][0, 11]
    refute_equal scopes[0], scopes[1], 'two instances of one component are told apart by their render order'
    assert_includes html, %(bf-p='{&#34;id&#34;:1,&#34;initial&#34;:12}'>♡ 12</button>)
    assert_includes html, %(bf-p='{&#34;id&#34;:2,&#34;initial&#34;:3}'>♡ 3</button>)
    assert_match(%r{class="counter" bf-s="Counter_[0-9a-z]{6}" bf-r=""\s*>5</button>}, html, 'omitted prop takes its default')
    assert_includes html, '<article><h2>&lt;First&gt;</h2><button', 'host markup untouched'
  end

  def test_scripts_are_collected_once
    html, = render_page
    assert_equal ['/client/LikeButton.js', '/client/Counter.js'],
                 html.scan(%r{<script type="module" src="([^"]+)"}).flatten
    assert_equal ['/client/runtime.js'], html.scan(/modulepreload" crossorigin href="([^"]+)"/).flatten
  end

  def test_returns_an_html_safe_string_and_a_callable_manifest_works
    Dir.mktmpdir do |dir|
      File.write(File.join(dir, 'Counter.erb'), COUNTER)
      bf = BarefootJS::Context.new(BarefootJS::Backend::Erb.new(path: dir), manifest: -> { manifest })
      out = bf.island('Counter', start: 2)
      assert_kind_of BarefootJS::SafeString, out
      assert out.html_safe?, 'ActionView emits it without escaping'
      assert_match(/>2<\/button>\z/, out)
    end
  end

  def test_manifest_components_render_as_children
    # `Panel.tsx` exports `Panel` and `PanelItem`; the island's own
    # `render_child('panel_item', ...)` resolves without hand-registering.
    panel_manifest = JSON.parse(JSON.generate(
      'Panel' => { markedTemplate: 'PanelItem.erb', components: {
        PanelItem: { markedTemplate: 'PanelItem.erb', ssrDefaults: { on: { propName: 'defaultOn', value: false } } },
        Panel: { markedTemplate: 'Panel.erb' },
      } },
      'Wrapper' => { markedTemplate: 'Wrapper.erb' },
      'Shelf' => { markedTemplate: 'Shelf.erb' },
      'widgets/Chip' => { markedTemplate: 'widgets/Chip.erb', components: { Chip: { markedTemplate: 'widgets/Chip.erb' } } },
    ), symbolize_names: true)
    Dir.mktmpdir do |dir|
      File.write(File.join(dir, 'Panel.erb'),
                 %(<%- bf.client_root('Panel') -%><div bf-s="<%= bf.scope_attr %>"><%= bf.render_child('panel_item', { label: 'a', _bf_slot: 's0' }) %></div>\n))
      File.write(File.join(dir, 'Wrapper.erb'),
                 %(<%- bf.client_root('Wrapper') -%><p bf-s="<%= bf.scope_attr %>"><%= bf.render_child('panel_item', { label: 'b', _bf_slot: 's0' }) %></p>\n))
      File.write(File.join(dir, 'Shelf.erb'), %(<%- bf.client_root('Shelf') -%><p bf-s="<%= bf.scope_attr %>"><%= bf.render_child('chip', { _bf_slot: 's0' }) %></p>\n))
      Dir.mkdir(File.join(dir, 'widgets'))
      File.write(File.join(dir, 'widgets', 'Chip.erb'), %(<%- bf.client_root('Chip') -%><b bf-s="<%= bf.scope_attr %>">c</b>\n))
      File.write(File.join(dir, 'PanelItem.erb'), %(<%- bf.client_root('PanelItem') -%><i bf-s="<%= bf.scope_attr %>"><%= v[:label] %>:<%= v[:on] %></i>\n))
      backend = BarefootJS::Backend::Erb.new(path: dir)

      bf = BarefootJS::Context.new(backend, manifest: panel_manifest)
      assert_match(/\A<div bf-s="(Panel_[0-9a-z]{6})"><i bf-s="\1_s0">a:false<\/i><\/div>\z/, bf.island('Panel'))
      assert_match(/\A<p bf-s="(Wrapper_[0-9a-z]{6})"><i bf-s="\1_s0">b:false<\/i><\/p>\z/, bf.island('Wrapper'),
                   'a child imported from another source file')
      # A child built under a subdirectory loads `widgets/Chip`; its template
      # names it by its export, the prefix the client hydrates by.
      assert_match(/\A<p bf-s="(Shelf_[0-9a-z]{6})"><b bf-s="\1_s0">c<\/b><\/p>\z/, bf.island('Shelf'))

      kept = BarefootJS::Context.new(backend, manifest: panel_manifest)
      kept.register_child_renderer('panel_item', ->(_props, _caller) { 'kept' })
      assert_match(/>kept<\/div>\z/, kept.island('Panel'), 'a renderer the request holds is kept')
    end
  end

  # #4100: an island starts unlinked. A server-only tree in it names no
  # host, even when the island is rendered while a client component's
  # template runs (an enclosing, linked `render_child` call).
  def test_a_server_only_tree_in_an_island_names_no_host
    page_manifest = JSON.parse(JSON.generate(
      'Page' => { markedTemplate: 'Page.erb', components: {
        Page: { markedTemplate: 'Page.erb' },
        Row: { markedTemplate: 'Row.erb' },
      } },
    ), symbolize_names: true)
    Dir.mktmpdir do |dir|
      File.write(File.join(dir, 'Page.erb'),
                 %(<%- bf.server_scope('Page') -%><i bf-s="<%= bf.scope_attr %>" <%= bf.hydration_attrs(false) %>><%= bf.render_from_server('row', { _bf_slot: 's0' }) %></i>\n))
      File.write(File.join(dir, 'Row.erb'), %(<%- bf.server_scope('Row') -%><b bf-s="<%= bf.scope_attr %>" <%= bf.hydration_attrs(false) %>>row</b>\n))
      backend = BarefootJS::Backend::Erb.new(path: dir)
      root = BarefootJS::Context.new(backend, manifest: page_manifest)
      root._scope_id('Panel_test')
      root.register_child_renderer('host', ->(_props, _caller) { root.island('Page') })

      out = root.render_child('host', { _bf_slot: 's0' })

      assert_match(/\A<i bf-s="(Page_[0-9a-z]{6})" ><b bf-s="\1_s0" >row<\/b><\/i>\z/, out)
      refute_match(/bf-h=|bf-m=|bf-r=|bf-p=/, out)
    end
  end

  def test_string_keyed_manifest_seeds_defaults
    # `JSON.parse` without `symbolize_names:` -- the plain way to read it.
    Dir.mktmpdir do |dir|
      File.write(File.join(dir, 'Counter.erb'), COUNTER)
      bf = BarefootJS::Context.new(BarefootJS::Backend::Erb.new(path: dir), manifest: JSON.parse(JSON.generate(manifest)))
      assert_match(/>5<\/button>\z/, bf.island('Counter'))
    end
  end

  def test_unknown_component_raises
    bf = BarefootJS::Context.new(BarefootJS::Backend::Erb.new(path: Dir.tmpdir), manifest: manifest)
    err = assert_raises(ArgumentError) { bf.island('Nope') }
    assert_match(/island "Nope" is not a component in the build manifest/, err.message)
  end
end
