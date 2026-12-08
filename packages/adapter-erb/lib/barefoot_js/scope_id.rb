# frozen_string_literal: true

require 'set'

module BarefootJS
  # Deterministic, position-only scope ids (spec/scope-ids.md).
  #
  # A Ruby port of `packages/shared/src/scope-id.ts`, held to
  # `packages/adapter-tests/vectors/scope-ids.json` by
  # `test/scope_id_vectors_test.rb`. A server render names every component
  # instance with a `bf-s` id: `Name_` + 6 base36 characters + a unit tag.
  #
  # * The UNIT is what the router swaps or keeps as a whole: the document (the
  #   shell), the children of one `<Region>`, one permanent node, one fragment
  #   response. Its tag is spelled from the region id, permanent key or
  #   fragment namespace by an injective escape.
  # * The 6 characters hash the instance's POSITION in its unit, never its
  #   props: a component a compiled parent renders is placed by the parent's
  #   slot scope plus its row path; a component nothing compiled placed (a
  #   root) is placed by its call path.
  # * Within one render, the bases (`Name_suffix`) already minted are kept in a
  #   used-set, and the occurrence number `k` advances while the base is taken
  #   (duplicate loop keys, one root placed twice, a hash collision).
  #
  # A unit is a Hash: `{ kind: :document }`, `{ kind: :region, id: }`,
  # `{ kind: :permanent, key: }` or `{ kind: :fragment, namespace: }`. A position
  # is a Hash: `{ kind: :child, unit:, parent:, row:, async: }` or
  # `{ kind: :root, unit:, path:, async: }`; `async` is the ordinals of the
  # async boundaries around the instance (a template render has none).
  module ScopeId
    # Length of the base36 part after `Name_`. Existing selectors expect 6.
    SUFFIX_LENGTH = 6
    # 36**6: the suffix space, below 2**32.
    SUFFIX_SPACE = 36**SUFFIX_LENGTH

    DOCUMENT_UNIT = { kind: :document }.freeze

    UNIT_SIGIL = { region: '.', permanent: '~', fragment: '^' }.freeze

    module_function

    # FNV-1a, 32 bits, over the UTF-8 bytes of `text`.
    def fnv1a32(text)
      hash = 0x811c9dc5
      utf8_bytes(text).each { |byte| hash = ((hash ^ byte) * 0x01000193) & 0xFFFFFFFF }
      hash
    end

    # The bytes a string hashes and measures as: its UTF-8 spelling.
    def utf8_bytes(text)
      s = text.to_s
      (s.encoding == Encoding::UTF_8 || s.encoding == Encoding::BINARY ? s : s.encode('UTF-8')).bytes
    end

    # Spell an author-written name in the tag alphabet: `[A-Za-z0-9]` as it is,
    # every other UTF-8 byte as `-` and two lowercase hex digits.
    def escape_unit_name(text)
      utf8_bytes(text).map do |byte|
        alnum = (byte >= 48 && byte <= 57) || (byte >= 65 && byte <= 90) || (byte >= 97 && byte <= 122)
        alnum ? byte.chr : format('-%02x', byte)
      end.join
    end

    # The tag a unit appends to every id minted in it.
    def unit_tag(unit)
      case unit[:kind].to_sym
      when :document then ''
      when :region then UNIT_SIGIL[:region] + escape_unit_name(unit[:id])
      when :permanent then UNIT_SIGIL[:permanent] + escape_unit_name(unit[:key])
      when :fragment then UNIT_SIGIL[:fragment] + escape_unit_name(unit[:namespace])
      else raise ArgumentError, "[barefootjs] unknown scope unit kind #{unit[:kind].inspect}"
      end
    end

    # `:` and the ordinal in base36 for each async boundary around the
    # instance, outermost first. `''` outside async boundaries.
    def async_tag(ordinals = [])
      (ordinals || []).map do |n|
        unless n.is_a?(Integer) && n >= 0
          raise ArgumentError, "[barefootjs] an async boundary ordinal must be a non-negative integer, got #{n.inspect}"
        end

        ":#{n.to_s(36)}"
      end.join
    end

    # The text a row key contributes. A string is used as it is, an integer in
    # decimal (`'10'` and `10` are one key). A non-finite number is refused.
    # A float that holds an integer reads as that integer, as JS `String(3)`
    # does; other floats keep Ruby's spelling, which JS does not always match
    # (spec/scope-ids.md: a cross-adapter id is guaranteed for string and safe
    # integer keys). `nil` and `BarefootJS::UNDEF` read as JS `null` and
    # `undefined`, a boolean as `true` / `false`.
    def row_key_text(key)
      case key
      when String then key
      when Integer then key.to_s
      when Float
        raise ArgumentError, "[barefootjs] a scope row key must be finite, got #{key}" unless key.finite?

        key == key.floor && key.abs < 1e21 ? key.to_i.to_s : key.to_s
      when nil then 'null'
      when true then 'true'
      when false then 'false'
      else key.to_s
      end
    end

    # Append row keys to an encoded row path. Each key is written as
    # `<utf8 bytes>:<text>`, so appending to a received path equals encoding the
    # whole key list at once.
    def row_path(prefix, *keys)
      keys.reduce(prefix.to_s) do |path, key|
        text = row_key_text(key)
        "#{path}#{utf8_bytes(text).length}:#{text}"
      end
    end

    # The hash input for one position and occurrence. Fields are joined by NUL.
    def scope_id_input(name, position, k)
      tag = unit_tag(position[:unit])
      if position[:kind].to_sym == :child
        ['c', tag, position[:parent], position[:row] || '', name, k.to_s].join("\0")
      else
        ['r', tag, position[:path] || '', name, k.to_s].join("\0")
      end
    end

    # `Name_` plus the 6 base36 characters, without the unit tag.
    def scope_id_base(name, position, k)
      suffix = (fnv1a32(scope_id_input(name, position, k)) % SUFFIX_SPACE).to_s(36).rjust(SUFFIX_LENGTH, '0')
      "#{name}_#{suffix}"
    end

    # Everything after the 6 characters: the unit tag, then the async tag.
    def scope_id_tag(position)
      unit_tag(position[:unit]) + async_tag(position[:async])
    end

    # The id for one position and occurrence: `Name_`, 6 base36 characters, the
    # unit tag and the async tag.
    def scope_id(name, position, k = 0)
      scope_id_base(name, position, k) + scope_id_tag(position)
    end

    # The id for `position` whose `Name_xxxxxx` base `used` does not hold yet;
    # the base is recorded in `used`. `k` starts at 0 and advances only when the
    # base is taken. Pass one set per render of one response.
    def mint_scope_id(used, name, position)
      tag = scope_id_tag(position)
      k = 0
      base = scope_id_base(name, position, k)
      base = scope_id_base(name, position, k += 1) while used.include?(base)
      used.add(base)
      base + tag
    end
  end
end
