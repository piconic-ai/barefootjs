# frozen_string_literal: true

require 'minitest/autorun'
require 'json'
require 'barefoot_js'

# Style-value vector conformance: every case of
# packages/adapter-tests/vectors/style-values.json, generated from the JS
# reference packages/shared/src/style-value.ts, runs through `style_object` and
# through a spread's object-valued `style`. Skipped outside a monorepo checkout.
STYLE_VALUE_VECTORS_PATH = File.expand_path('../../adapter-tests/vectors/style-values.json', __dir__)

class StyleValueVectorsTest < Minitest::Test
  class PureBackend
    def mark_raw(str)
      str
    end
  end

  SPECIAL = {
    'NaN' => Float::NAN, 'Infinity' => Float::INFINITY, '-Infinity' => -Float::INFINITY, '-0' => -0.0
  }.freeze

  def test_cases
    skip 'style-value vectors not available' unless File.exist?(STYLE_VALUE_VECTORS_PATH)

    bf = BarefootJS::Context.new(PureBackend.new)
    JSON.parse(File.read(STYLE_VALUE_VECTORS_PATH, encoding: Encoding::UTF_8))['cases'].each do |c|
      value = c['value'].is_a?(Hash) ? SPECIAL.fetch(c['value']['$num']) : c['value']
      assert_equal "#{c['cssName']}:#{c['expect']}", bf.style_object(c['cssName'], value).to_s, c['note']
      spread_name = c['key'].gsub(/[A-Z]/) { |m| "-#{m.downcase}" }
      assert_equal %(style="#{spread_name}:#{c['expect']}"),
                   bf.spread_attrs({ 'style' => { c['key'] => value } }).to_s, c['note']
    end
  end
end
