# frozen_string_literal: true

require 'minitest/autorun'
require 'tmpdir'
require 'fileutils'
require 'barefoot_js'
require 'barefoot_js/backend/erb'

# A slotless child rendered through `register_components_from_manifest` (a
# loop row's root) mints its own `<Name>_<suffix>` scope id, and the client
# hydrates it by that prefix, so it must be the export name (`Badge`), not
# the template path (`ui/badge/Badge`).
class ManifestScopeTest < Minitest::Test
  def test_slotless_ui_children_are_scoped_by_export_name
    Dir.mktmpdir do |dir|
      %w[ui/badge/Badge ui/toggle-group/ToggleGroup ui/legacy/index].each do |name|
        FileUtils.mkdir_p(File.join(dir, File.dirname(name)))
        File.write(File.join(dir, "#{name}.erb"), %(<b bf-s="<%= bf.scope_attr %>"></b>\n))
      end
      bf = BarefootJS::Context.new(BarefootJS::Backend::Erb.new(path: dir))
      bf.register_components_from_manifest({
        'ui/badge/index': { markedTemplate: 'ui/badge/Badge.erb', components: { Badge: { markedTemplate: 'ui/badge/Badge.erb' } } },
        'ui/toggle-group/index': {
          markedTemplate: 'ui/toggle-group/ToggleGroup.erb',
          components: {
            ToggleGroupItem: { markedTemplate: 'ui/toggle-group/ToggleGroupItem.erb' },
            ToggleGroup: { markedTemplate: 'ui/toggle-group/ToggleGroup.erb' },
          },
        },
        'ui/legacy/index': { markedTemplate: 'ui/legacy/index.erb' },
      })
      render = ->(key) { bf.render_child(key, {}).to_s }
      assert_match(/\A<b bf-s="Badge_\d+"><\/b>/, render.('badge'), 'directory key -> export')
      assert_match(/\A<b bf-s="ToggleGroup_\d+"><\/b>/, render.('toggle-group'), "the entry's primary export")
      assert_match(%r{\A<b bf-s="ui/legacy/index_\d+"></b>}, render.('legacy'), 'a build without `components` keeps the template name')
    end
  end
end
