# frozen_string_literal: true

require 'minitest/autorun'
require 'json'
require 'barefoot_js'

# render_from_server + client_root (#4100): a "use client" child that a
# server component's template renders is a hydration root of its own. Ruby
# port of packages/adapter-perl/t/render_from_server.t.
#
# The renderers below stand in for compiled templates: a client component's
# template calls `client_root` first, a server component's never does.
class RenderFromServerStubBackend
  def materialize(value)
    value.respond_to?(:call) ? value.call : value
  end

  def mark_raw(str)
    BarefootJS::SafeString.new(str.to_s)
  end

  def encode_json(data)
    JSON.generate(data)
  end
end

class RenderFromServerTest < Minitest::Test
  def new_bf(scope = 'Page_test')
    bf = BarefootJS::Context.new(RenderFromServerStubBackend.new)
    bf._scope_id(scope)
    bf
  end

  # What the host's child renderer does: a child instance on the caller's slot.
  def child_of(caller, props)
    child = BarefootJS::Context.new(caller.backend)
    slot = props[:_bf_slot]
    child._scope_id("#{caller._scope_id}_#{slot}")
    child._is_child(true)
    child._bf_parent(caller._scope_id)
    child._bf_mount(slot)
    child._child_renderers(caller._child_renderers)
    child
  end

  def marker(bf)
    %(<b bf-s="#{bf.scope_attr}" #{bf.hydration_attrs}#{bf.props_attr}></b>)
  end

  def client_renderer(name, inner = nil)
    lambda do |props, caller|
      child = child_of(caller, props)
      child.client_root(name)
      marker(child) + (inner ? inner.call(child) : '')
    end
  end

  # A server component's template: `hydration_attrs(false)` on an element
  # root, `scope_comment(false)` on a fragment root.
  def server_renderer
    lambda do |props, caller|
      child = child_of(caller, props)
      %(<td bf-s="#{child.scope_attr}" #{child.hydration_attrs(false)}></td>) +
        child.scope_comment(false) + '<i></i>' + child.scope_comment_end
    end
  end

  def test_a_client_child_of_a_server_component_is_its_own_root
    bf = new_bf
    bf.register_child_renderer('avatar', client_renderer('Avatar'))

    out = bf.render_from_server('avatar', { name: 'Ada', _bf_slot: 's0', key: 'k1' })

    assert_match(/\A<b bf-s="Avatar_\d{6}" bf-r="" bf-p='\{&#34;name&#34;:&#34;Ada&#34;\}'><\/b>\z/, out,
                 'own scope, a root, no host/slot identity, its own props without the render-only keys')
  end

  def test_a_caller_prop_named_scope_id_stays_in_the_payload
    bf = new_bf
    bf.register_child_renderer('avatar', client_renderer('Avatar'))

    out = bf.render_from_server('avatar', { scope_id: 'database-scope', _bf_slot: 's0' })

    assert_includes out, "bf-p='{&#34;scope_id&#34;:&#34;database-scope&#34;}'"
  end

  # A computed prop can be non-finite (`ratio={1 / denominator}`). JSON has
  # no spelling for it, and `JSON.stringify` writes `null`; Ruby's
  # `JSON.generate` would raise and abort the page render.
  def test_a_non_finite_prop_is_null_in_the_payload
    bf = new_bf
    bf.register_child_renderer('metric', client_renderer('Metric'))
    bf.register_child_renderer('pair', lambda { |props, caller|
      child = child_of(caller, props)
      child.client_root('Pair')
      child.scope_comment + child.scope_comment_end
    })
    props = { ratio: Float::INFINITY, low: -Float::INFINITY, n: Float::NAN, nested: { xs: [Float::NAN, 1.5] }, _bf_slot: 's0' }

    out = bf.render_from_server('metric', props.dup)
    assert_includes(
      out,
      "bf-p='{&#34;ratio&#34;:null,&#34;low&#34;:null,&#34;n&#34;:null,&#34;nested&#34;:{&#34;xs&#34;:[null,1.5]}}'",
    )

    fragment = bf.render_from_server('pair', props.dup)
    assert_includes fragment, '|{"ratio":null,"low":null,"n":null,"nested":{"xs":[null,1.5]}}-->'
  end

  def test_captured_jsx_is_not_serialized
    bf = new_bf
    bf.register_child_renderer('card', client_renderer('Card'))

    out = bf.render_from_server(
      'card',
      {
        title: 'T',
        children: -> { bf.backend.mark_raw('<i>secret-markup</i>') },
        header: bf.backend.mark_raw('<h1>x</h1>'),
        _bf_slot: 's0',
      },
    )

    assert_includes out, "bf-p='{&#34;title&#34;:&#34;T&#34;}'"
    refute_match(/secret-markup|children|header/, out, 'markup the engine rendered stays out')
  end

  def test_a_client_child_of_a_client_component_stays_a_child
    bf = new_bf('Panel_test')
    bf.register_child_renderer('avatar', client_renderer('Avatar'))

    out = bf.render_child('avatar', { name: 'Ada', _bf_slot: 's0' })

    assert_equal '<b bf-s="Panel_test_s0" bf-h="Panel_test" bf-m="s0"></b>', out
  end

  def test_a_nested_client_child_does_not_take_the_outer_call
    bf = new_bf
    bf.register_child_renderer('avatar', client_renderer('Avatar'))
    bf.register_child_renderer('panel', client_renderer('Panel', lambda { |panel|
      panel.render_child('avatar', { name: 'inner', _bf_slot: 's0' })
    }))

    out = bf.render_from_server('panel', { title: 'T', _bf_slot: 's0' })

    panel_id = out[/bf-s="(Panel_\d{6})"/, 1]
    assert panel_id, 'the panel is a root with its own scope id'
    assert_match(/bf-s="#{panel_id}_s0" bf-h="#{panel_id}" bf-m="s0"><\/b>\z/, out,
                 'its child hangs off the panel scope, as a child, without props of its own')
    refute_includes out, 'inner'
  end

  def test_a_server_child_keeps_the_slot_scope_and_its_client_child_is_a_root
    bf = new_bf
    bf.register_child_renderer('avatar', client_renderer('Avatar'))
    bf.register_child_renderer('row', lambda { |props, caller|
      child = child_of(caller, props)
      %(<li bf-s="#{child.scope_attr}" #{child.hydration_attrs(false)}>) +
        child.render_from_server('avatar', { name: props[:name], _bf_slot: 's0' }) + '</li>'
    })

    out = bf.render_from_server('row', { name: 'Ada', token: 'tok_SECRET', _bf_slot: 's3' })

    assert_match(
      /\A<li bf-s="Page_test_s3" ><b bf-s="Avatar_\d{6}" bf-r="" bf-p='\{&#34;name&#34;:&#34;Ada&#34;\}'><\/b><\/li>\z/, out
    )
    refute_includes out, 'tok_SECRET'
  end

  def test_a_server_child_of_a_client_component_keeps_its_host_link
    bf = new_bf('Panel_test')
    bf.register_child_renderer('cell', server_renderer)

    out = bf.render_child('cell', { token: 'tok_SECRET', _bf_slot: 's0' })

    assert_equal(
      '<td bf-s="Panel_test_s0" bf-h="Panel_test" bf-m="s0"></td>' \
      '<!--bf-scope:Panel_test_s0|h=Panel_test|m=s0--><i></i><!--bf-/scope:Panel_test_s0-->',
      out,
      'the walk skips it: its id starts with the host name; no bf-r, no props',
    )
  end

  def test_a_server_grandchild_of_a_client_component_keeps_a_host_link
    bf = new_bf('Panel_test')
    bf.register_child_renderer('cell', server_renderer)
    bf.register_child_renderer('avatar', client_renderer('Avatar'))
    bf.register_child_renderer('section', lambda { |props, caller|
      child = child_of(caller, props)
      %(<section bf-s="#{child.scope_attr}" #{child.hydration_attrs(false)}>) +
        child.render_from_server('cell', { _bf_slot: 's0' }) +
        child.render_from_server('avatar', { name: 'Ada', _bf_slot: 's1' }) +
        '</section>'
    })

    out = bf.render_child('section', { _bf_slot: 's2' })

    assert_match(/\A<section bf-s="Panel_test_s2" bf-h="Panel_test" bf-m="s2">/, out)
    assert_includes(
      out,
      '<td bf-s="Panel_test_s2_s0" bf-h="Panel_test_s2" bf-m="s0"></td>' \
      '<!--bf-scope:Panel_test_s2_s0|h=Panel_test_s2|m=s0-->',
      "the grandchild names its host too: its id still starts with the client component's",
    )
    assert_match(/<b bf-s="Avatar_\d{6}" bf-r="" bf-p=/, out, 'a client child down there is still its own root')
    assert_equal 1, out.scan('bf-r').length, 'and the only root'
  end

  def test_a_server_child_of_a_server_component_names_no_host
    bf = new_bf
    bf.register_child_renderer('cell', server_renderer)

    out = bf.render_from_server('cell', { token: 'tok_SECRET', _bf_slot: 's0' })

    assert_equal(
      '<td bf-s="Page_test_s0" ></td><!--bf-scope:Page_test_s0--><i></i><!--bf-/scope:Page_test_s0-->',
      out,
      'nothing in the browser owns that slot',
    )
  end

  def test_the_record_is_cleared_when_the_child_render_raises
    bf = new_bf
    bf.register_child_renderer('boom', ->(_props, _caller) { raise 'renderer exploded' })
    bf.register_child_renderer('avatar', client_renderer('Avatar'))

    assert_raises(RuntimeError) { bf.render_from_server('boom', { secret: 'x', _bf_slot: 's0' }) }
    assert_nil BarefootJS.current_child_call

    out = bf.render_child('avatar', { name: 'Ada', _bf_slot: 's1' })
    assert_equal '<b bf-s="Page_test_s1" bf-h="Page_test" bf-m="s1"></b>', out
  end

  def test_a_root_client_component_is_unchanged
    bf = new_bf('Counter_abc123')
    bf._props({ initial: '1' })

    assert_equal '', bf.client_root('Counter')
    assert_equal %(<b bf-s="Counter_abc123" bf-r="" bf-p='{&#34;initial&#34;:&#34;1&#34;}'></b>), marker(bf)
  end

  # The JSON sits inside an HTML comment, where nothing is decoded: a value
  # holding `-->` would end the comment, so `<` and `>` are written escaped.
  def test_scope_comment_props_json_cannot_end_the_comment
    bf = new_bf('Badge_abc123')
    bf._props({ label: 'A|h=x|m=y-->da<b>' })

    assert_equal '<!--bf-scope:Badge_abc123|{"label":"A|h=x|m=y--\\u003eda\\u003cb\\u003e"}-->', bf.scope_comment
  end

  def test_a_server_component_comment_carries_no_props
    bf = new_bf('Panel_test_s0')
    bf._props({ token: 'tok_SECRET' })
    bf._bf_parent('Panel_test')
    bf._bf_mount('s0')

    assert_equal '<!--bf-scope:Panel_test_s0|h=Panel_test|m=s0-->', bf.scope_comment(false)
  end
end
