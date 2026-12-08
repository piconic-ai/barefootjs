# frozen_string_literal: true

require 'minitest/autorun'
require 'json'
require 'barefoot_js'

# Scope-id vector conformance (spec/scope-ids.md, "Reference and vectors"):
# every case of packages/adapter-tests/vectors/scope-ids.json runs against
# `BarefootJS::ScopeId`, the Ruby port of `packages/shared/src/scope-id.ts`.
# The file is generated from that reference; there are no divergences, so a
# failing case is a bug here. Cases are reported by their `note`. Skipped
# outside a monorepo checkout (the file lives in packages/adapter-tests).
SCOPE_ID_VECTORS_PATH = File.expand_path('../../adapter-tests/vectors/scope-ids.json', __dir__)

class ScopeIdVectorsTest < Minitest::Test
  SID = BarefootJS::ScopeId

  def vectors
    skip 'scope-id vectors not available outside the monorepo checkout' unless File.exist?(SCOPE_ID_VECTORS_PATH)
    @vectors ||= JSON.parse(File.read(SCOPE_ID_VECTORS_PATH, encoding: Encoding::UTF_8), symbolize_names: true)
  end

  def unit_of(unit)
    unit.merge(kind: unit[:kind].to_sym)
  end

  # A vector position, rebuilt through THIS port's `row_path`: the row path is
  # what `rowKeys` / `pathOrdinals` encode to, so a wrong byte length shows up
  # as a different `row` / `path` before it shows up as a different id.
  def position_of(pos)
    base = { unit: unit_of(pos[:unit]), async: pos[:async] || [] }
    if pos[:kind] == 'child'
      base.merge(kind: :child, parent: pos[:parent], row: SID.row_path('', *pos[:rowKeys]))
    else
      base.merge(kind: :root, path: SID.row_path('', *pos[:pathOrdinals]))
    end
  end

  def test_hash_vectors
    failures = vectors[:hash].reject { |c| SID.fnv1a32(c[:text]) == c[:expect] }
    assert_empty failures.map { |c| c[:note] }, 'fnv1a32 differs from the reference'
  end

  def test_id_vectors
    problems = []
    vectors[:ids].each do |c|
      position = position_of(c[:position])
      key = c[:position][:kind] == 'child' ? :row : :path
      problems << "#{c[:note]}: #{key} #{position[key].inspect}, want #{c[:position][key].inspect}" if position[key] != c[:position][key]
      tag = SID.unit_tag(position[:unit]) + SID.async_tag(position[:async])
      problems << "#{c[:note]}: tag #{tag.inspect}, want #{c[:position][:tag].inspect}" if tag != c[:position][:tag]
      input = SID.scope_id_input(c[:name], position, c[:k])
      problems << "#{c[:note]}: input #{input.inspect}, want #{c[:input].inspect}" if input != c[:input]
      id = SID.scope_id(c[:name], position, c[:k])
      problems << "#{c[:note]}: id #{id}, want #{c[:expect]}" if id != c[:expect]
    end
    assert_empty problems
  end

  # One used-set per async domain; the cases mint in order and the list is compared.
  def test_mint_and_domain_vectors
    problems = []
    (vectors[:mint] + vectors[:domains]).each do |c|
      used = Hash.new { |h, ordinals| h[ordinals] = Set.new }
      got = c[:mints].map do |m|
        position = position_of(m[:position])
        SID.mint_scope_id(used[position[:async]], m[:name], position)
      end
      problems << "#{c[:note]}: #{got.inspect}, want #{c[:expect].inspect}" if got != c[:expect]
    end
    assert_empty problems
  end

  def test_the_same_key_as_a_string_and_an_integer
    assert_equal SID.row_path('', 10), SID.row_path('', '10')
  end

  def test_a_non_finite_key_is_refused
    assert_raises(ArgumentError) { SID.row_path('', Float::NAN) }
    assert_raises(ArgumentError) { SID.row_path('', Float::INFINITY) }
  end

  def test_the_length_is_in_utf8_bytes_not_characters
    assert_equal '3:日', SID.row_path('', '日')
  end

  def test_appending_a_key_equals_encoding_the_whole_list
    assert_equal SID.row_path('', 'a', 3), SID.row_path(SID.row_path('', 'a'), 3)
  end

  def test_a_nul_in_a_key_cannot_make_two_paths_read_the_same
    refute_equal SID.row_path('', "a\0b"), SID.row_path(SID.row_path('', 'a'), 'b')
  end

  def test_a_refused_position_leaves_the_used_set_as_it_was
    used = Set.new
    position = { kind: :root, unit: { kind: :document }, path: '', async: [-1] }
    assert_raises(ArgumentError) { SID.mint_scope_id(used, 'Counter', position) }
    assert_empty used
  end
end
