# frozen_string_literal: true

require 'minitest/autorun'
require 'tmpdir'
require 'fileutils'
require 'barefoot_js'
require 'barefoot_js/backend/erb'

# A slotless child rendered through `register_components_from_manifest` (a
# loop row's root) mints its own `<Name>_<suffix>` scope id, and the client
# hydrates it by that prefix, so it must be the export name (`Badge`), not
# the template path (`ui/badge/Badge`). Each export is also reachable under
# the snake_case key a compiled template calls (`toggle_group`), not only
# under its directory name (`toggle-group`).
class ManifestScopeTest < Minitest::Test
  def test_slotless_ui_children_are_scoped_by_export_name
    Dir.mktmpdir do |dir|
      %w[ui/badge/Badge ui/toggle-group/ToggleGroup ui/toggle-group/ToggleGroupItem ui/legacy/index].each do |name|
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
      assert_match(/\A<b bf-s="ToggleGroup_\d+"><\/b>/, render.('toggle_group'), 'the key a compiled template calls')
      assert_match(/\A<b bf-s="ToggleGroupItem_\d+"><\/b>/, render.('toggle_group_item'), 'a second export of the module')
      assert_match(%r{\A<b bf-s="ui/legacy/index_\d+"></b>}, render.('legacy'), 'a build without `components` keeps the template name')
    end
  end

  # A renderer the host registered before the bulk registration (which the
  # first `island` call runs) is kept, and an export key wins over another
  # module's directory key whatever order the manifest lists them.
  def test_held_renderers_and_cross_module_exports
    Dir.mktmpdir do |dir|
      %w[ui/cards/Header ui/header/SiteHeader ui/toggle-group/ToggleGroup ui/toast/ToastProvider ui/toast/Toast ui/alert/AlertProvider ui/alert/Alert].each do |name|
        FileUtils.mkdir_p(File.join(dir, File.dirname(name)))
        File.write(File.join(dir, "#{name}.erb"), %(<b bf-s="<%= bf.scope_attr %>"></b>\n))
      end
      bf = BarefootJS::Context.new(BarefootJS::Backend::Erb.new(path: dir))
      bf.register_child_renderer('toggle_group', ->(*) { 'custom' })
      bf.register_child_renderer('toast', ->(*) { 'custom toast' })
      manifest = {
        'ui/cards/index': { markedTemplate: 'ui/cards/Header.erb', components: { Header: { markedTemplate: 'ui/cards/Header.erb' } } },
        'ui/header/index': {
          markedTemplate: 'ui/header/SiteHeader.erb',
          components: { SiteHeader: { markedTemplate: 'ui/header/SiteHeader.erb' } },
        },
        'ui/toggle-group/index': {
          markedTemplate: 'ui/toggle-group/ToggleGroup.erb',
          components: { ToggleGroup: { markedTemplate: 'ui/toggle-group/ToggleGroup.erb' } },
        },
        # The entry template is the provider; `toast` is both the directory
        # key and the key of the `Toast` export.
        'ui/toast/index': {
          markedTemplate: 'ui/toast/ToastProvider.erb',
          components: {
            ToastProvider: { markedTemplate: 'ui/toast/ToastProvider.erb' },
            Toast: { markedTemplate: 'ui/toast/Toast.erb' },
          },
        },
        'ui/alert/index': {
          markedTemplate: 'ui/alert/AlertProvider.erb',
          components: {
            AlertProvider: { markedTemplate: 'ui/alert/AlertProvider.erb' },
            Alert: { markedTemplate: 'ui/alert/Alert.erb' },
          },
        },
      }
      # A second registration (the first `island` call after the host ran
      # it) keeps what the first one resolved.
      2.times { bf.register_components_from_manifest(manifest) }
      render = ->(key) { bf.render_child(key, {}).to_s }
      assert_equal 'custom toast', render.('toast'), 'a held directory key is kept'
      assert_match(/\A<b bf-s="Alert_\d+"><\/b>/, render.('alert'), 'the export, after registering twice')
      assert_equal 'custom', render.('toggle_group'), 'a renderer the host registered is kept'
      assert_match(/\A<b bf-s="Header_\d+"><\/b>/, render.('header'), 'the export, not ui/header/index')
      assert_match(/\A<b bf-s="SiteHeader_\d+"><\/b>/, render.('site_header'))
    end
  end
end
