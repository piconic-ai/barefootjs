# frozen_string_literal: true

require 'minitest/autorun'
require 'json'
require 'barefoot_js'

# The runtime half of scope ids (spec/scope-ids.md): what `client_root` /
# `server_scope` mint from where a call sits, with no random source. The
# renderers stand in for compiled templates, which name their instance first.
class ScopeIdRuntimeTest < Minitest::Test
  SID = BarefootJS::ScopeId

  class StubBackend
    def materialize(value) = value.respond_to?(:call) ? value.call : value
    def mark_raw(str) = BarefootJS::SafeString.new(str.to_s)
    def encode_json(data) = JSON.generate(data)
  end

  def new_page
    BarefootJS::Context.new(StubBackend.new)
  end

  # A client component: names itself, prints its marker, then renders `inner`.
  def client(name, own: nil, inner: nil)
    lambda do |_props, caller|
      child = caller.child_context
      child.client_root(name, own)
      %(<b #{name} bf-s="#{child.scope_attr}" #{child.hydration_attrs}>) + (inner ? inner.call(child) : '') + '</b>'
    end
  end

  def server(name, inner)
    lambda do |_props, caller|
      child = caller.child_context
      child.server_scope(name)
      %(<i #{name} bf-s="#{child.scope_attr}">) + inner.call(child) + '</i>'
    end
  end

  def ids(html)
    html.scan(/bf-s="([^"]+)"/).flatten
  end

  def page_with(page_renderer)
    bf = new_page
    bf.register_child_renderer('page', page_renderer)
    bf.register_child_renderer('leaf', client('Leaf'))
    bf
  end

  def test_two_renders_of_one_tree_get_the_same_ids
    render = lambda do
      bf = new_page
      bf.register_child_renderer('leaf', client('Leaf'))
      root = bf.new_root
      root.client_root('Page')
      [root.scope_attr, bf.render_child('leaf', { _bf_slot: 's0' })]
    end
    assert_equal render.call, render.call
  end

  def test_a_root_is_not_random
    bf = new_page
    bf.client_root('Counter')
    assert_equal SID.mint_scope_id(Set.new, 'Counter', { kind: :root, unit: { kind: :document }, path: '', async: [] }),
                 bf.scope_attr
  end

  def test_two_roots_of_one_name_are_told_apart_by_render_order
    bf = new_page
    first = bf.new_root
    first.client_root('Counter')
    second = bf.new_root
    second.client_root('Counter')
    refute_equal first.scope_attr, second.scope_attr
    assert_equal SID.scope_id('Counter', { kind: :root, unit: { kind: :document }, path: '', async: [] }, 1),
                 second.scope_attr
  end

  def test_a_new_page_starts_with_an_empty_used_set
    a = new_page
    a.client_root('Counter')
    b = new_page
    b.client_root('Counter')
    assert_equal a.scope_attr, b.scope_attr
  end

  def test_a_child_in_the_same_unit_keeps_its_slot_scope_and_host_link
    bf = new_page
    bf._scope_id('Page_abc123')
    bf.register_child_renderer('leaf', client('Leaf'))
    out = bf.render_child('leaf', { _bf_slot: 's2' })
    assert_includes out, 'bf-s="Page_abc123_s2"'
    assert_includes out, 'bf-h="Page_abc123"'
    refute_includes out, 'bf-r'
  end

  def test_a_child_in_another_unit_is_an_independent_root
    bf = new_page
    bf._scope_id('Page_abc123')
    bf.register_child_renderer('leaf', client('Leaf'))
    out = bf.render_child('leaf', { n: 1, _bf_slot: 's0', _bf_in: bf.unit_region('main') })
    id = ids(out).first
    assert_match(/\ALeaf_[0-9a-z]{6}\.main\z/, id)
    assert_includes out, 'bf-r=""'
    refute_includes out, 'bf-h='
    assert_includes out, 'bf-call="Page_abc123_s0"'
    assert_equal SID.mint_scope_id(Set.new, 'Leaf', { kind: :child, unit: { kind: :region, id: 'main' }, parent: 'Page_abc123_s0', row: '', async: [] }), id
  end

  def test_a_permanent_child_is_tagged_with_its_key
    bf = new_page
    bf._scope_id('Page_abc123')
    bf.register_child_renderer('leaf', client('Leaf'))
    out = bf.render_child('leaf', { _bf_slot: 's0', _bf_in: bf.unit_permanent('dock') })
    assert_match(/\ALeaf_[0-9a-z]{6}~dock\z/, ids(out).first)
  end

  def test_an_unsendable_prop_at_a_crossing_is_refused
    bf = new_page
    bf._scope_id('Page_abc123')
    bf.register_child_renderer('leaf', client('Leaf'))
    err = assert_raises(TypeError) do
      bf.render_child('leaf', { _bf_slot: 's0', _bf_in: bf.unit_region('main'), _bf_unsendable: { 'onSave' => 'function' }, _bf_fn: ['onSave'] })
    end
    assert_equal "[barefootjs] #{BarefootJS.unsendable_crossing_message('Leaf', 'the region "main"', 'Page', { 'onSave' => 'function' })}", err.message
  end

  def test_a_function_prop_that_may_be_undefined_is_not_refused
    bf = new_page
    bf._scope_id('Page_abc123')
    bf.register_child_renderer('leaf', client('Leaf'))
    out = bf.render_child('leaf', { _bf_slot: 's0', _bf_in: bf.unit_region('main'), _bf_unsendable: { 'onSave' => 'function' } })
    assert_includes out, 'bf-r=""'
  end

  def test_loop_rows_are_told_apart_by_their_key
    bf = new_page
    bf._scope_id('List_abc123')
    bf.register_child_renderer('leaf', client('Leaf'))
    rows = %w[a b].map do |key|
      bf.row_scope('', key) { |row| bf.render_child('leaf', { _bf_slot: 's0', _bf_row_root: true, _bf_row: row }) }
    end
    assert_equal 2, ids(rows.join).uniq.length
    expected = SID.mint_scope_id(Set.new, 'Leaf', { kind: :child, unit: { kind: :document }, parent: 'List_abc123_s0', row: SID.row_path('', 'a'), async: [] })
    assert_equal expected, ids(rows[0]).first
  end

  def test_a_nested_loop_extends_the_row_it_is_in
    bf = new_page
    bf.row_scope('', 'x') do |outer|
      bf.row_scope(outer, 'y') { |inner| assert_equal SID.row_path('', 'x', 'y'), inner }
      assert_equal SID.row_path('', 'x'), outer
    end
  end

  def test_a_duplicate_row_key_still_gets_a_distinct_id
    bf = new_page
    bf._scope_id('List_abc123')
    bf.register_child_renderer('leaf', client('Leaf'))
    rows = 2.times.map do
      bf.row_scope('', 'dup') { |row| bf.render_child('leaf', { _bf_slot: 's0', _bf_row_root: true, _bf_row: row }) }
    end
    assert_equal 2, ids(rows.join).uniq.length
  end

  def test_a_client_child_of_a_server_component_is_an_independent_root
    bf = new_page
    bf._scope_id('Page_abc123')
    bf.register_child_renderer('leaf', client('Leaf'))
    bf.register_child_renderer('shell', server('Shell', ->(c) { c.render_from_server('leaf', { _bf_slot: 's0' }) }))
    out = bf.render_child('shell', { _bf_slot: 's1' })
    assert_includes out, 'bf-r=""'
    assert_match(/bf-s="Leaf_[0-9a-z]{6}"/, out)
  end
end
