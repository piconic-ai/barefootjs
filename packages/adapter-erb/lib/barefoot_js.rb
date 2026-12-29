# frozen_string_literal: true

require 'set'
require 'time'
require 'barefoot_js/undefined'
require 'barefoot_js/evaluator'
require 'barefoot_js/search_params'
require 'barefoot_js/scope_id'

# BarefootJS - engine- and framework-agnostic server runtime for BarefootJS
# marked templates (ERB port).
#
# Ruby port of BarefootJS.pm (@barefootjs/perl), keeping method names 1:1
# with the Perl runtime (already snake_case) so the ERB compile-time
# adapter and this runtime share one naming contract. This module is
# deliberately template-engine- and framework-agnostic: every operation
# that depends on *how* a template is rendered -- JSON marshalling,
# raw-string marking, JSX-children materialisation, and named-template
# rendering -- is delegated to a pluggable `backend` (see
# BarefootJS::Backend::Erb for the ERB reference implementation), which
# is the only component that knows about a specific template engine.
#
# Value domain: JSON-shaped Ruby data with SYMBOL hash keys throughout
# (props, env hashes, array-of-hash records). Ruby's real Integer/Float/
# String/true/false/nil type system maps onto the JS value domain far more
# directly than Perl's blurred numeric-string scalars, so this port needs
# none of the `JSON::PP::Boolean` sentinel-detection machinery the Perl
# runtime carries -- a Ruby `true`/`false` IS a boolean, distinguishable
# from `0`/`1` for free. Host `nil` is JS `null`; JS `undefined` is
# `BarefootJS::UNDEF` (barefoot_js/undefined.rb), so a props Hash has JS's
# four states: a key left out (absent), `UNDEF` (present `undefined`), `nil`
# (`null`) and a value.
module BarefootJS
  # Marker wrapper for a string that is ALREADY finished HTML and must not
  # be re-escaped by `Context#h` -- e.g. a named-slot / children capture
  # (`renderComponent`'s output-buffer slice) forwarded from a parent
  # template into a child's vars Hash. Stdlib ERB's `<%=` has no built-in
  # "safe string" concept the way Twig's `Markup` or Kolon's `mark_raw`
  # do, so the escape decision that elsewhere falls out of the template
  # engine has to be carried on the VALUE itself here; see
  # `Backend::Erb#mark_raw`, which is what actually wraps a string in this
  # class.
  class SafeString < String
    # Rails' ActionView (`<%= ... %>` in a host `.html.erb`) skips escaping
    # for a value that answers `html_safe?`, so an island returned from
    # `Context#island` drops into a Rails view as-is without this runtime
    # depending on ActiveSupport.
    def html_safe?
      true
    end
  end

  # The value of a `children` prop as a template reads it. A host's own
  # finished markup (a Rails view's `capture { ... }`, which answers
  # `html_safe?`) becomes the `SafeString` captured JSX children are; any
  # other value is returned as it is. Internal: applied to the `children`
  # prop only, where the runtime receives it.
  def self.children_value(value)
    return value if value.is_a?(SafeString)
    return value unless value.is_a?(String) && value.respond_to?(:html_safe?) && value.html_safe?

    SafeString.new(value)
  end

  # One child call in progress (`render_child`, `render_from_server`,
  # `island`): the props a `render_from_server` call passed, until the
  # child's template takes them (`Context#client_root`), and whether a
  # server component rendered by this call names its host: true below a
  # `"use client"` component, at any depth. `place` is where the call sits
  # (`Placement`), which the child's template reads when it names its
  # instance (`Context#client_root`, `Context#server_scope`); `nil` for an
  # island. Kept on a per-thread stack, like the caller keys; no entry means
  # a page root.
  ChildCall = Struct.new(:island_props, :linked, :place)

  # Where one `render_child` call sits (spec/scope-ids.md "Positions"), as the
  # compiled template of the caller states it and the runtime of the caller
  # knows it. The callee decides what to do with it: it adopts the slot scope
  # or mints its own id, and keeps its host link or is an independent root.
  #
  # - `host`: the scope id of the caller; `slot`: the slot of the caller the
  #   call is mounted at (`s0`), nil for a call with none; `scope`: the slot
  #   scope the call passes (`<host>_<slot>`, else the host's scope).
  # - `row_root`: the call is the root of a loop row, which mints its own id
  #   below the slot scope instead of taking it.
  # - `row`: the encoded row path of the loops around the call since the
  #   instance that minted its own id (`ScopeId.row_path`).
  # - `unit_in`: the unit written around the call (a `<Region>`, a permanent
  #   node), nil when none is; `caller_unit`: the unit the caller renders in.
  # - `from_server`: the caller is a component without `"use client"`.
  # - `used`: the used-set of this render (`Context#_scope_used`).
  # - `unsendable`: `{ name => why }` of the props the compiler found cannot
  #   reach an independent root; `fn`: the names among them whose value is a
  #   function the caller wrote (a template receives no function, so the
  #   adapter says so).
  Placement = Struct.new(
    :host, :slot, :scope, :row_root, :row, :unit_in, :caller_unit, :from_server, :used, :unsendable, :fn,
  )

  # The props a `render_child` call carries for the runtime, not for the
  # component: stripped from the props before any renderer or template sees
  # them (a rest bag must never spread them onto an element).
  CALL_KEYS = %i[_bf_slot _bf_row_root _bf_row _bf_in _bf_unsendable _bf_fn].freeze

  def self.current_child_call
    Thread.current[:barefoot_js_child_calls]&.last
  end

  # What is said when a prop cannot reach an independent root
  # (`packages/shared/src/unit-ownership.ts`, which the compiler's BF121 and the
  # Hono runtime share; `test/scope_id_ownership_test.rb` and the adapter's bun
  # suite hold these words equal to it). `unit` is a phrase (`the region
  # "main"`), `host` a component name or nil, `props` a `{ name => why }` Hash.
  def self.unsendable_crossing_message(component, unit, host, props)
    host_text = host.nil? || host.empty? ? 'the component that renders it' : "'#{host}'"
    props_text = props.map { |name, why| "'#{name}' (#{why})" }.join(', ')
    "<#{component}> is rendered in #{unit}, outside the unit of #{host_text}. " \
      'It initializes on its own there and takes props that can be serialized; ' \
      "it cannot take #{props_text}: a function, a signal or a memo belongs to #{host_text}. " \
      "Create the state inside <#{component}> and pass it data only; or share it with provideContext in the layout " \
      "and useContext in <#{component}>; or keep it in a signal created at module scope, which a client navigation does not reload."
  end

  # A manifest row's field, whether the manifest was parsed with
  # `symbolize_names: true` (symbol keys) or without (string keys).
  def self.manifest_key(hash, key)
    return nil unless hash.is_a?(Hash)

    hash.key?(key.to_sym) ? hash[key.to_sym] : hash[key.to_s]
  end

  # The manifest row for component `name`: the per-component row of a
  # source file named after it (`Counter` -> `Counter.components.Counter`),
  # the file's own row when it has no `components` map, or else the
  # per-component row of whichever source file exports it (`ToggleItem`
  # inside `Toggle.tsx`). `nil` when no source file exports `name`.
  # A deep copy of `value` with every Hash key a Symbol.
  def self.symbolize_keys(value)
    case value
    when Hash then value.to_h { |k, v| [k.to_sym, symbolize_keys(v)] }
    when Array then value.map { |v| symbolize_keys(v) }
    else value
    end
  end

  # PascalCase -> snake_case, the child name the compiled templates call
  # (`ToggleItem` -> `toggle_item`), mirroring the adapter's `toTemplateName`.
  def self.snake_case(name)
    name.to_s.gsub(/([A-Z])/) { "_#{Regexp.last_match(1)}" }.downcase.delete_prefix('_')
  end

  def self.island_entry(manifest, name)
    entry = manifest_key(manifest, name)
    if entry.is_a?(Hash)
      own = manifest_key(manifest_key(entry, :components), name)
      return own.is_a?(Hash) ? own : entry
    end
    manifest.keys.map(&:to_s).sort.each do |key|
      own = manifest_key(manifest_key(manifest_key(manifest, key), :components), name)
      return own if own.is_a?(Hash)
    end
    nil
  end

  # A manifest `markedTemplate` path as `render_named`'s name: `templates/`
  # prefix and `.erb` stripped (`templates/ui/button/index.erb` ->
  # `ui/button/index`).
  # The export a manifest entry's own row renders: the `components` row
  # whose template is the entry's `markedTemplate` (`ui/button/index` ->
  # `Button`). A slotless child is scoped by it, the prefix the client
  # hydrates by. nil for a build without a `components` map.
  def self.primary_component_name(entry)
    components = manifest_key(entry, :components)
    marked = manifest_key(entry, :markedTemplate)
    return nil unless components.is_a?(Hash) && marked

    components.keys.sort_by(&:to_s).each do |name|
      row = components[name]
      return name.to_s if row.is_a?(Hash) && manifest_key(row, :markedTemplate) == marked
    end
    nil
  end

  def self.template_name_from_marked(marked)
    marked.to_s.sub(%r{\Atemplates/}, '').sub(/\.erb\z/, '')
  end

  # Context is the `bf` object every compiled `.erb` template receives as a
  # local. One instance per render (root or child); `render_child` /
  # `register_components_from_manifest` construct a fresh child instance
  # per nested render, chaining scope/slot identity off the caller.
  class Context
    # The default of a helper's optional argument: the call passed none. JS
    # reads an omitted argument as `undefined`, so `omitted?` accepts `UNDEF`
    # too; an explicit `nil` is JS `null`, which each helper coerces like any
    # other value.
    OMITTED = Object.new.freeze
    private_constant :OMITTED

    # ---------------------------------------------------------------------
    # Minimal get/set accessors (Perl-style: no-arg reads, one-arg writes,
    # matching BarefootJS.pm's hand-rolled accessor base so the exact same
    # calling convention -- `bf._scope_id`, `bf._scope_id('root_s0')` --
    # ports across languages unchanged).
    # ---------------------------------------------------------------------
    def self.bf_accessor(name, default: nil)
      ivar = :"@#{name.to_s.sub(/\A_/, '')}"
      define_method(name) do |*args|
        if args.empty?
          unless instance_variable_defined?(ivar)
            instance_variable_set(ivar, default ? default.call : nil)
          end
          instance_variable_get(ivar)
        else
          instance_variable_set(ivar, args.first)
          self
        end
      end
    end
    private_class_method :bf_accessor

    bf_accessor :backend
    bf_accessor :_scripts, default: -> { [] }
    bf_accessor :_script_seen, default: -> { {} }
    bf_accessor :_preloads, default: -> { [] }
    bf_accessor :_preload_seen, default: -> { {} }
    bf_accessor :_portal_elements, default: -> { [] }
    bf_accessor :_scope_id
    bf_accessor :_is_child, default: -> { false }
    bf_accessor :_bf_parent
    bf_accessor :_bf_mount
    bf_accessor :_props
    bf_accessor :_data_key
    bf_accessor :_child_renderers, default: -> { {} }
    # The `Name_suffix` bases this render has minted (spec/scope-ids.md
    # "Occurrence number"). One set per render of one response: a root Context
    # holds its own, and every child, island and `new_root` of it shares that
    # object. No set outlives its render and none is process-global.
    bf_accessor :_scope_used, default: -> { Set.new }
    # The unit this instance renders in (`ScopeId` units): the document unless
    # a `<Region>` or a permanent node is around it.
    bf_accessor :_unit, default: -> { ScopeId::DOCUMENT_UNIT }
    # The row path this instance passes on to the components it renders: the
    # one it received when it took its host's scope, else empty.
    bf_accessor :_row, default: -> { '' }
    # `bf-call`: the call site of an independent root, written by `hydration_attrs`.
    bf_accessor :_call_site

    # `manifest:` is the build manifest (`dist/templates/manifest.json`
    # parsed with `symbolize_names: true`, or a callable returning it) that
    # `island` resolves component names and `ssrDefaults` against.
    def initialize(backend = nil, manifest: nil)
      @backend = backend
      @manifest = manifest
    end

    # search_params(query = '') -- request-scoped reader for the reactive
    # searchParams() environment signal (router v0.5, #1922), built from a
    # raw query string. The compiled template reads it via
    # `v[:searchParams].get('key')`.
    def search_params(query = '')
      SearchParams.new(query)
    end

    # -----------------------------------------------------------------
    # Scope & Props
    # -----------------------------------------------------------------

    # bf-s is the addressable scope id only (#1249).
    def scope_attr
      _scope_id || ''
    end

    # Emits `bf-h="<host>" bf-m="<slot>" bf-r=""` conditionally. See
    # spec/compiler.md "Slot identity". A server component's template
    # passes a false `hydratable`: it is never a root (no `bf-r`), and it
    # names its host only below a `"use client"` component, at any depth.
    # Its scope id then starts with that component's id, and `bf-h` is what
    # keeps the hydration walk from resolving it as a second instance of
    # that component. With no client component above it, it has no host
    # (#4100).
    def hydration_attrs(hydratable = true)
      parts = []
      host, mount = host_link(hydratable)
      parts << %(bf-h="#{host.gsub('"', '&quot;')}") if host && !host.empty?
      parts << %(bf-m="#{mount.gsub('"', '&quot;')}") if mount && !mount.empty?
      call_site = _call_site
      parts << %(bf-call="#{call_site.gsub('"', '&quot;')}") if hydratable && call_site && !call_site.empty?
      parts << 'bf-r=""' if hydratable && !_is_child
      parts.join(' ')
    end

    # The `[host, slot]` this render names. None for a server component (a
    # false `hydratable`) with no `"use client"` component above it: its
    # scope id does not start with a client component's.
    def host_link(hydratable)
      call = BarefootJS.current_child_call
      return [nil, nil] if !hydratable && call && !call.linked

      [_bf_parent, _bf_mount]
    end
    private :host_link

    # Emits ` data-key="<key>"` for a keyed loop item, else ''. See
    # BarefootJS.pm's docstring on the client reconciliation contract.
    def data_key_attr
      k = _data_key
      return '' if BarefootJS.nullish?(k)

      escaped = k.to_s.gsub('&', '&amp;').gsub('"', '&quot;')
      %( data-key="#{escaped}")
    end

    def props_attr
      props = _props
      return '' unless props && !props.empty?

      # Exclude the internal `scope_id` key from the client hydration
      # payload: it is a server-side render detail (already carried by
      # `_scope_id` for bf-s/bf-h/bf-m emission) with zero client runtime
      # consumers -- the only bf-p parser (packages/client/src/runtime/
      # hydrate.ts's parseProps -> runInit) never reads it back out.
      # Filtered here, the single marshal boundary for bf-p, so it's
      # excluded no matter how a `scope_id` key ends up in the props Hash
      # (found via the bf-p semantic-comparison audit against the Hono
      # reference adapter, which never emits it).
      # A root made by `client_root` holds the caller's props only, so a
      # prop the caller named `scope_id` is data there and stays.
      client_props = @island_root ? props : props.reject { |k, _| k.to_s == 'scope_id' }
      return '' if client_props.empty?

      # The JSON must be attribute-escaped: a raw `'` inside a string value
      # (e.g. a blog paragraph) terminates the single-quoted attribute and
      # truncates the hydration payload. The browser entity-decodes the
      # attribute value, so the client's JSON.parse sees the original text.
      json = html_escape(backend.encode_json(json_ready(client_props)))
      %( bf-p='#{json}')
    end

    # -----------------------------------------------------------------
    # Context (SSR mirror of the client `provideContext` / `useContext`)
    # -----------------------------------------------------------------
    #
    # A `<Ctx.Provider value>` seeds a value that descendant
    # `useContext(Ctx)` consumers read during the same render. The stacks
    # live at module scope (like the Perl `my %CONTEXT_STACKS`), not on
    # `self`, because a parent template and the child templates it renders
    # via `render_child` are separate `Context` instances. SSR rendering is
    # synchronous, and push/pop are perfectly balanced, so each provider
    # subtree's stack always unwinds to empty by the time its render
    # finishes -- keeping concurrent root renders isolated.
    CONTEXT_STACKS = Hash.new { |h, k| h[k] = [] }
    private_constant :CONTEXT_STACKS

    def provide_context(name, value)
      CONTEXT_STACKS[name].push(value)
      ''
    end

    def revoke_context(name)
      stack = CONTEXT_STACKS[name]
      stack.pop unless stack.empty?
      ''
    end

    def use_context(name, default = UNDEF)
      stack = CONTEXT_STACKS[name]
      stack.empty? ? default : stack.last
    end

    # -----------------------------------------------------------------
    # Comment Markers
    # -----------------------------------------------------------------

    def comment(text)
      "<!--bf-#{text}-->"
    end

    # Neutralize a value for splicing into `comment`'s HTML comment content
    # (#2795 follow-up). `comment` itself does no escaping -- fine for every
    # other caller (marker IDs like "cond-start:s0", "loop:l0", ...), which
    # are entirely compiler-generated, but the whole-item-conditional loop's
    # "loop-i:<key>" anchor carries a user-controlled key. Standard HTML
    # escaping doesn't help inside a comment -- only the literal sequence
    # "-->" terminates it early, and &/</>/"/' are not special there. The
    # key's exact text doesn't need to round-trip (the client's
    # mapArrayAnchored matches items positionally and by its own
    # JS-computed key, never by re-parsing the anchor Comment.nodeValue), so
    # replacing every "-" with the visually-similar U+2010 is sufficient and
    # needs no decoding.
    def escape_comment_key(value)
      string(value).gsub('-', '‐')
    end

    # Map a JS-boolean-shaped value to the JS `String(bool)` form. See
    # BarefootJS.pm's `bool_str` docstring for the boolean-only contract --
    # callers must have already classified the expression as boolean-
    # result; non-boolean attribute bindings never reach this helper.
    def bool_str(value)
      value && !BarefootJS.undefined?(value) ? 'true' : 'false'
    end

    # A JSX text child's value: JSX renders nothing for a boolean (#3824
    # step 5). Any other value passes through to the text sink.
    def display(value)
      value == true || value == false ? '' : value
    end

    # The text of a JSX child whose value is or may be an array: its items one
    # after another, nested arrays flattened, each printed as a child on its
    # own (nothing for `nil`, `undefined`, a boolean or an object). Any other
    # value passes through `display`. A `SafeString` among the items (a
    # captured slot) keeps the result one, for `h`; `raw` escapes nothing, for
    # `raw_text`, which encodes the text of a `<style>` / `<script>` itself.
    def child_text(value, raw: false)
      return display(value) unless value.is_a?(Array)

      items = value.flatten.grep(->(item) { item.is_a?(String) || item.is_a?(Symbol) || item.is_a?(Numeric) })
      return items.map { |item| string(item) }.join if raw || items.none?(SafeString)

      SafeString.new(items.map { |item| h(item) }.join)
    end

    def text_start(slot_id)
      "<!--bf:#{slot_id}-->"
    end

    def text_end
      '<!--/-->'
    end

    # See spec/compiler.md "Slot identity" for the comment-scope wire format.
    # A server component's template passes a false `hydratable`: its comment
    # never carries props, and it names its host only below a `"use client"`
    # component (see `hydration_attrs`, #4100).
    # `<` and `>` in the JSON are written as `\u003c` / `\u003e`: nothing is
    # decoded inside an HTML comment, and a value holding `-->` would end it.
    def scope_comment(hydratable = true)
      scope_id = _scope_id || ''
      host_segment = ''
      host, mount = host_link(hydratable)
      host_segment = "|h=#{host}|m=#{mount || ''}" if host && !host.empty?
      props_json = ''
      if hydratable && _props && !_props.empty?
        json = backend.encode_json(json_ready(_props)).gsub('<', '\\u003c').gsub('>', '\\u003e')
        props_json = "|#{json}"
      end
      "<!--bf-scope:#{scope_id}#{host_segment}#{props_json}-->"
    end

    # Paired end marker for `scope_comment`, emitted after the fragment's
    # last top-level node. No host/props segments -- the client only needs
    # the scope id to close the boundary (#2289).
    def scope_comment_end
      scope_id = _scope_id || ''
      "<!--bf-/scope:#{scope_id}-->"
    end

    # -----------------------------------------------------------------
    # Script Registration
    # -----------------------------------------------------------------

    def register_script(path)
      return if _script_seen.key?(path)

      _script_seen[path] = true
      _scripts.push(path)
    end

    # Register a `<link rel="modulepreload">` hint (mirrors `register_script`
    # exactly: same dedup-by-path set, same insertion-order array, same
    # lifetime/reset semantics, same no-output-string return so the compiled
    # ERB template's `<% bf.register_preload(...) %>` produces no bytes
    # where it sits). The `<link>` itself is only ever emitted by `scripts`
    # below, never here -- a preload registration must never inject a node
    # into a component's own template output (see the previous attempt's
    # regression this guards against).
    def register_preload(path)
      return if _preload_seen.key?(path)

      _preload_seen[path] = true
      _preloads.push(path)
    end

    # Emits preload hints BEFORE script tags -- a hint that arrives after
    # the script it describes is useless. Same escaping (none; paths are
    # caller-trusted resolved URLs) as the script tags below.
    def scripts
      preload_tags = _preloads.map { |path| %(<link rel="modulepreload" crossorigin href="#{path}">) }
      script_tags = _scripts.map { |path| %(<script type="module" src="#{path}"></script>) }
      (preload_tags + script_tags).join("\n")
    end

    # -----------------------------------------------------------------
    # SSR Portal Element Registration (#3119)
    # -----------------------------------------------------------------
    #
    # Collects an `ssrPortalOwnerScope`-flagged element's already-rendered,
    # fully-evaluated markup (`erb-adapter.ts`'s `wrapSsrPortalElement`
    # captures it via an output-buffer slice before calling here) so it can
    # be emitted at the `portals` outlet near `</body>` instead of at its
    # source position — the `ref`-callback SSR-portal pattern the
    # dialog-style primitives use (`DialogOverlay`/`DialogContent`,
    # `DropdownMenuContent`, `PopoverContent`, the explicit `<Portal>`
    # component). `content` already carries its own `bf-po` attribute
    # (stamped directly on its own tag by the compiler, matching exactly
    # what the client `createPortal(el, document.body, { ownerScope })`
    # stamps onto the SAME element at hydrate time), so unlike a hypothetical
    # "wrap arbitrary children" collector this emits `content` UNWRAPPED —
    # no extra `bf-pi`/`bf-po` container div, which would diverge from what
    # the client stamps directly onto the element itself.
    def register_portal_element(content)
      _portal_elements.push(content)
      nil
    end

    # Emits every collected SSR-portal element, in registration order. Place
    # `<%= bf.portals %>` once near `</body>` in the app's own layout —
    # mirrors `scripts` above (same "collect during render, emit at a single
    # outlet" shape) and the Hono reference adapter's `<BfPortals />`.
    def portals
      _portal_elements.join("\n")
    end

    # -----------------------------------------------------------------
    # Child Component Rendering
    # -----------------------------------------------------------------

    # Register a renderer for `render_child(name, ...)`. `renderer` is
    # called as `renderer.call(props_hash, invoking_bf)` -- the invoking
    # `Context` matters because a renderer registered on the root may be
    # called from a nested child render, and the grandchild's scope / slot
    # identity must chain off the CALLER's scope id, not the registrant's
    # (#1897).
    def register_child_renderer(name, renderer)
      _child_renderers[name] = renderer
    end

    def render_child(name, *args)
      render_child_as(name, false, args)
    end

    # `render_child` as the template of a component without `"use client"`
    # calls it (#4100). Such a component never runs in the browser, so
    # nothing will hydrate the child on its behalf: a `"use client"` child
    # becomes a hydration root of its own, carrying the props of this call
    # (see `client_root`). A child that is itself a server component renders
    # as with `render_child`.
    def render_from_server(name, *args)
      render_child_as(name, true, args)
    end

    # -----------------------------------------------------------------
    # Naming an instance (spec/scope-ids.md)
    # -----------------------------------------------------------------
    #
    # The compiled template of every component starts by naming its instance
    # here: `client_root` for a `"use client"` component, `server_scope` for
    # one without. The caller of a component only states where the call sits
    # (`Placement`, from `render_child` / `render_from_server`); the callee
    # decides, as it knows what the caller cannot: whether it initializes on its
    # own, and which unit its own root element opens (`own`, a unit or nil;
    # `unit_region` / `unit_permanent`).
    #
    # - A component a compiled parent renders takes the slot scope the parent
    #   passes (`<host>_<slot>`) while it is hosted in the same unit, or mints a
    #   child id (`c`, unit tag, slot scope, row path, name) when it is the root
    #   of a loop row, has no slot, or renders in another unit than its host.
    # - A component nothing compiled placed (a page root, `island`) mints a root
    #   id (`r`, unit tag, call path, name). A template runtime tracks no call
    #   path, so the path is empty and the occurrence number tells two roots of
    #   one name apart: it follows render order, which is source order because a
    #   template renders synchronously.
    # - A `"use client"` component that renders in another unit than the one
    #   that rendered it, or is rendered by a server component, is an
    #   independent root: no host link, `bf-r`, a `bf-p` of its own, and
    #   `bf-call`, the call site the host's template derives the same way.
    #
    # Every id is minted from the used-set of the render; nothing here reads a
    # random source or the time. Returns ''.
    def client_root(name, own = nil)
      enter_scope(name.to_s, true, own)
    end

    # `client_root` for the template of a component without `"use client"`: it
    # takes its host's slot scope and is never a root.
    def server_scope(name, own = nil)
      enter_scope(name.to_s, false, own)
    end

    # The unit a `<Region id>` opens.
    def unit_region(id)
      { kind: :region, id: id.to_s }.freeze
    end

    # The unit a `data-bf-permanent` node opens, or nil when it names no key
    # (the router reads such a node as ordinary content). The key is the
    # attribute's value, else the node's `id`, as the router reads it.
    def unit_permanent(marker, id = nil)
      key = permanent_key_text(marker)
      key = permanent_key_text(id) if key.empty?
      key.empty? ? nil : { kind: :permanent, key: key }.freeze
    end

    # The same instance minted in `own` instead, for a component whose root
    # branches open different units (`IRMetadata.scopeUnits.rootVaries`): the
    # branch that renders names it. The id minted for the context's unit stays
    # reserved in the used-set and is not emitted. A nil `own` (a key that came
    # out empty) keeps the instance as it is.
    def root_unit(own)
      return '' if own.nil? || @scope_entry.nil? || ScopeId.unit_tag(own) == ScopeId.unit_tag(_unit)

      _scope_id(nil) if @mint
      enter_scope(*@scope_entry, own)
    end

    # `path` with the key of one more loop row, for the call below it. A block
    # keeps the extended path for the row alone: the key is evaluated in the
    # row's own scope, and an inner loop extends the row it is in.
    def row_scope(path, key)
      yield ScopeId.row_path(path, key)
    end

    # A new Context for another root of the same page (a host that renders
    # several islands of one response): it shares this one's collectors, child
    # renderers, manifest and used-set, so the ids of the page stay unique.
    def new_root
      root = self.class.new(backend, manifest: @manifest)
      share_page_state(root)
      root._scope_used(_scope_used)
      root
    end

    # A Context for one child render, sharing the page's collectors and child
    # renderers. A host's own renderer (`register_child_renderer`) builds its
    # child with this and renders the template; the child names itself
    # (`client_root`), so a renderer states no scope id.
    def child_context
      child = self.class.new(backend, manifest: @manifest)
      share_page_state(child)
      child
    end

    def enter_scope(name, interactive, own)
      place = BarefootJS.current_child_call&.place
      unit = own || (place ? (place.unit_in || place.caller_unit) : ScopeId::DOCUMENT_UNIT)
      @unit = unit
      @mint = nil
      @scope_entry = [name, interactive]
      if place.nil?
        # A page root, or an island: placed by the host, not by a compiled parent.
        if _scope_id.nil? || _scope_id.empty?
          @mint = { name: name, position: { kind: :root, unit: unit, path: '', async: [] } }
          _scope_id(mint_scope(@mint))
        end
        @row = ''
        return ''
      end

      enter_child_scope(name, interactive, place, unit)
      ''
    end
    private :enter_scope

    def enter_child_scope(name, interactive, place, unit)
      _scope_used(place.used)
      crossed = ScopeId.unit_tag(place.caller_unit) != ScopeId.unit_tag(unit)
      # A call with a slot is mounted there: a `"use client"` host initializes
      # it (`initChild`), so it is hosted unless it crosses a unit, is the root of
      # a loop row of its own, or its host is a server component, which runs no
      # init (`render_from_server`).
      adopts = !crossed && place.slot && (!interactive || (!place.row_root && !place.from_server))
      independent = interactive && (crossed || place.from_server)
      if adopts
        _scope_id(place.scope)
        @row = place.row
      else
        @mint = { name: name, position: { kind: :child, unit: unit, parent: place.scope.to_s, row: place.row, async: [] } }
        _scope_id(mint_scope(@mint))
        @row = ''
      end
      _is_child(!independent)
      linked = !crossed && place.slot && !independent
      _bf_parent(linked ? place.host : nil)
      _bf_mount(linked ? place.slot : nil)
      return unless independent

      @island_root = true
      _props(BarefootJS.current_child_call.island_props)
      return unless crossed

      _call_site(place.scope.to_s)
      refuse_unsendable(name, unit, place)
    end
    private :enter_child_scope

    def mint_scope(mint)
      ScopeId.mint_scope_id(_scope_used, mint[:name], mint[:position])
    end
    private :mint_scope

    def permanent_key_text(value)
      BarefootJS.nullish?(value) ? '' : value.to_s
    end
    private :permanent_key_text

    # The collectors every Context of one page shares by reference.
    def share_page_state(other)
      other._child_renderers(_child_renderers)
      %i[_scripts _script_seen _preloads _preload_seen _portal_elements].each do |c|
        other.public_send(c, public_send(c))
      end
    end
    private :share_page_state

    # An independent root takes props that can be serialized only: a signal, a
    # memo or a value read from one belongs to the host it would have been linked
    # to, and so does a function. A template receives data, never a function: the
    # adapter drops callback props from the call, so a marked `function` is
    # refused only for a prop the caller wrote as a function (`place.fn`); the
    # marks of any other kind are refused as marked, since the value that arrives
    # looks like plain data. The compiler reports the crossings it can prove
    # (BF121); this is for what only a render can see, so it raises.
    def refuse_unsendable(name, unit, place)
      marks = place.unsendable || {}
      props = marks.select { |prop, why| why != 'function' || (place.fn || []).include?(prop) }
      return if props.empty?

      host = place.scope.to_s[/\A[^_]+/]
      raise TypeError, "[barefootjs] #{BarefootJS.unsendable_crossing_message(name, describe_unit(unit), host, props)}"
    end
    private :refuse_unsendable

    def describe_unit(unit)
      case unit[:kind].to_sym
      when :document then 'the document'
      when :region then %(the region "#{unit[:id]}")
      when :permanent then %(the permanent node "#{unit[:key]}")
      else %(the fragment "#{unit[:namespace]}")
      end
    end
    private :describe_unit

    def render_child_as(name, from_server, args)
      renderer = _child_renderers[name]
      raise "No renderer registered for child component '#{name}'" unless renderer

      # Accept both `render_child(name, k: v, ...)` (kwargs collapse into a
      # trailing Hash under Ruby's argument-splat rules) and the explicit
      # single-Hash form `render_child(name, { k: v })`.
      props = (args.length == 1 && args[0].is_a?(Hash)) ? args[0].dup : Hash[*args]
      # Where the call sits goes to the child's template, not to the child's
      # props: no renderer and no template sees these keys.
      place = placement_of(props, from_server)
      CALL_KEYS.each { |key| props.delete(key) }
      # JSX children come in via the ERB backend's content-capture buffer
      # slice; materialize it through the backend so the child renderer sees
      # `props[:children]` as already-rendered HTML. Guard on `key?` so a
      # childless invocation doesn't gain a spurious `children: nil` key.
      props[:children] = BarefootJS.children_value(backend.materialize(props[:children])) if props.key?(:children)
      # Record the keys this call passes for the child's `passed?` while its
      # template renders. The renderer builds the child's own Context, so
      # the record rides on a per-thread stack rather than on that object;
      # rendering is synchronous, so its top is always the keys of the
      # component whose template is running.
      stack = (Thread.current[:barefoot_js_caller_keys] ||= [])
      stack.push(props.keys.map(&:to_s))
      # A client component's template (`render_child`) links what it
      # renders. A server component's (`render_from_server`) passes on the
      # link it has itself, and a page root has none. A plain `render_child`
      # records no props, so a client component's own child never takes the
      # props of the call that rendered its parent. The props are taken before
      # a renderer can change them: they are what an independent root carries
      # as its own `bf-p`.
      calls = (Thread.current[:barefoot_js_child_calls] ||= [])
      linked = !from_server || (calls.last&.linked ? true : false)
      calls.push(ChildCall.new(island_props_of(props), linked, place))
      begin
        renderer.call(props, self)
      ensure
        calls.pop
        stack.pop
      end
    end
    private :render_child_as

    # Where a call sits, from the keys the compiled template wrote
    # (`CALL_KEYS`) and what this instance knows.
    def placement_of(props, from_server)
      host = _scope_id
      slot = props[:_bf_slot]
      slot = nil if slot.respond_to?(:empty?) && slot.empty?
      Placement.new(
        host, slot, slot ? "#{host}_#{slot}" : host, props[:_bf_row_root] ? true : false,
        props.key?(:_bf_row) ? props[:_bf_row].to_s : _row,
        props[:_bf_in], _unit, from_server, _scope_used, props[:_bf_unsendable], props[:_bf_fn],
      )
    end
    private :placement_of

    # The props a server component passed a child, as the child's `bf-p`
    # carries them when it is a hydration root: the caller's values, without
    # the render-only keys (`_bf_slot`, `key`) and without captured JSX
    # (`children`, a JSX-valued prop: markup the engine already rendered),
    # which is in the page and is not data.
    def island_props_of(props)
      props.reject do |key, value|
        k = key.to_s
        k == 'key' || value.is_a?(Proc) || value.is_a?(SafeString) ||
          (value.is_a?(String) && value.respond_to?(:html_safe?) && value.html_safe?)
      end
    end
    private :island_props_of

    # Whether this component's caller passed the prop `name`, even as `nil`
    # (`null`) or `UNDEF`: JS's `name in props`, which a template can't ask of
    # its vars (every declared prop is seeded, so an omitted one reads as its
    # default or `UNDEF`, as a present `undefined` one does). A `{...props}`
    # spread onto a child carries a param only when this is true. The keys
    # are those `render_child` recorded for a child and `_props` for the
    # root; with neither recorded (a root rendered without `_props`),
    # `fallback`, the template's own "not undefined" test, decides.
    def passed?(name, fallback)
      stack = Thread.current[:barefoot_js_caller_keys]
      keys = stack && !stack.empty? ? stack.last : _props&.keys&.map(&:to_s)
      keys ? keys.include?(name.to_s) : fallback
    end

    # -----------------------------------------------------------------
    # Bulk registration from build manifest
    # -----------------------------------------------------------------
    #
    # `vite build` (via `@barefootjs/erb/vite`'s `barefoot()` plugin) emits
    # dist/templates/manifest.json describing every component the page
    # might invoke. This walks that manifest and
    # registers one child renderer per UI registry entry (`ui/<name>/index`
    # -> slot key `<name>`) and one per export its `components` map lists
    # (under the snake_case key the compiled templates call), seeding each child's template vars from the
    # manifest's statically-derived `ssrDefaults` (prop destructure
    # defaults + signal/memo initial values). `signal_init[slot_key]` is an
    # opt-in override for defaults the static extractor can't see through.
    def register_components_from_manifest(manifest, signal_init: {})
      @manifest_children_registered = true
      # A key registered before this call keeps its renderer, in both
      # passes: the first `island` call runs this registration on a host
      # that may already hold one, or that already ran it.
      held = _child_renderers.keys
      exports = []

      manifest.each do |entry_name, entry|
        next if entry_name.to_s == '__barefoot__'

        m = entry_name.to_s.match(%r{\Aui/([^/]+)/index\z})
        next unless m

        slot_key = m[1]
        marked = entry[:markedTemplate] || ''
        next if marked.empty?

        template_name = BarefootJS.template_name_from_marked(marked)
        sig_init = signal_init[slot_key]
        manifest_defaults = entry[:ssrDefaults]

        unless held.include?(slot_key)
          register_child_renderer(slot_key, manifest_child_renderer(
            template_name, sig_init, manifest_defaults, BarefootJS.primary_component_name(entry),
          ))
        end

        components = entry[:components]
        exports.concat(components.to_a) if components.is_a?(Hash)
      end

      # Each export of a module under the snake_case key the compiled
      # templates call (`bf.render_child('toggle_group', ...)` for
      # `ui/toggle-group/index`), with its own template, defaults and scope
      # name. Registered after every directory key and winning over them, as
      # the Perl runtime does: for `ui/toast/index` the key `toast` is Toast's
      # own row, not the module's first template, and an export `Header` of
      # `ui/cards/index` is not shadowed by `ui/header/index`.
      exports.sort_by { |component, _| component.to_s }.each do |component, row|
        row_marked = row.is_a?(Hash) ? row[:markedTemplate] : nil
        next if row_marked.nil? || row_marked.empty?

        key = BarefootJS.snake_case(component)
        next if held.include?(key)

        register_child_renderer(key, manifest_child_renderer(
          BarefootJS.template_name_from_marked(row_marked), signal_init[key], row[:ssrDefaults], component.to_s,
        ))
      end
    end

    # Register every component the build manifest lists as a child renderer,
    # under the snake_case key the compiled templates call, once per request,
    # so an island's `render_child` calls resolve: a component imported from
    # another source file (`Parent.tsx` -> `Child.tsx`) as well as one
    # exported from the island's own file (`ToggleItem` in `Toggle.tsx`).
    # Each export's own `components` row supplies its template and
    # `ssrDefaults`; a file built without that map registers its single row.
    # `register_components_from_manifest` covers only the `ui/<name>/index`
    # registry. A renderer already held under a key is kept.
    def register_manifest_components_once(manifest)
      return if @manifest_components_registered

      @manifest_components_registered = true
      manifest.keys.map(&:to_s).sort.each do |entry_name|
        next if entry_name == '__barefoot__'

        entry = BarefootJS.manifest_key(manifest, entry_name)
        next unless entry.is_a?(Hash)

        components = BarefootJS.manifest_key(entry, :components)
        rows = if components.is_a?(Hash) then components
               elsif entry_name.include?('/') then {}
               else { entry_name => entry }
               end
        rows.keys.map(&:to_s).sort.each do |component|
          row = BarefootJS.manifest_key(rows, component)
          marked = row.is_a?(Hash) ? BarefootJS.manifest_key(row, :markedTemplate) : nil
          next if marked.nil? || marked.empty?

          key = BarefootJS.snake_case(component)
          next if _child_renderers.key?(key)

          register_child_renderer(key, manifest_child_renderer(
            BarefootJS.template_name_from_marked(marked), nil, BarefootJS.manifest_key(row, :ssrDefaults),
            component.to_s,
          ))
        end
      end
    end
    private :register_manifest_components_once

    # A child renderer for `render_child` that renders `template_name` with
    # `manifest_defaults` (or `sig_init`) seeding the template vars, sharing
    # this instance's registry and collectors.
    # The child names its own instance (`client_root` / `server_scope`, which the
    # compiled template calls first), so the renderer states no scope id.
    def manifest_child_renderer(template_name, sig_init, manifest_defaults, _scope_name = nil)
      parent = self
      lambda do |props, caller|
        host = caller || parent
        child_bf = host.child_context
        data_key = props.delete(:key)
        child_bf._data_key(data_key) unless BarefootJS.nullish?(data_key)
        extra =
          if sig_init
            init = sig_init.call(props)
            init.key?(:children) ? init.merge(children: BarefootJS.children_value(init[:children])) : init
          elsif manifest_defaults
            self.class.send(:derive_vars_from_defaults, manifest_defaults, props)
          else
            {}
          end

        html = parent.backend.render_named(template_name, child_bf, props.merge(extra))
        html.chomp
      end
    end
    private :manifest_child_renderer

    # -----------------------------------------------------------------
    # Islands: a component rendered inside a host template the app owns
    # -----------------------------------------------------------------
    #
    # `bf.island(name, props)` renders the compiled component `name` as a
    # self-contained hydration root and returns the HTML as a `SafeString`
    # (`html_safe?`), so a host template drops any number of components
    # into markup it renders itself:
    #
    #   <%= bf.island('LikeButton', id: 1, initial: 12) %>
    #
    # Each call
    #   1. names the island: a root id (`<Name>_<suffix>`) minted from where it
    #      sits (spec/scope-ids.md). A host places the island, so it has no call
    #      path: the path is empty and the occurrence number tells two islands of
    #      one component apart, in render order. Template rendering is
    #      synchronous, so render order is source order and the same page renders
    #      the same ids on every request. Instances of one component never share
    #      a `bf-s`;
    #   2. records `props` for `bf-p`, so the client hydrates with the values
    #      the server rendered, including props no DOM attribute carries;
    #   3. seeds the component's `ssrDefaults` from the build manifest for
    #      every template variable the caller did not pass (the resolution
    #      `render_child` uses), and registers the manifest's child renderers;
    #   4. shares this instance's script / preload / portal collectors, so one
    #      `scripts` / `portals` at the end of the layout emits each asset once.
    #
    # Without a manifest the component's template is rendered under its own
    # name with no seeded defaults; with one, a name the manifest does not
    # list raises rather than rendering a silently empty island.
    def island(name, *args)
      props = (args.length == 1 && args[0].is_a?(Hash)) ? args[0].dup : Hash[*args]
      props = props.transform_keys(&:to_sym)
      props.each_key { |k| props[k] = backend.materialize(props[k]) }
      props[:children] = BarefootJS.children_value(props[:children]) if props.key?(:children)

      template = name.to_s
      defaults = nil
      manifest = resolved_manifest
      if manifest
        found = BarefootJS.island_entry(manifest, name.to_s)
        raise ArgumentError, %(BarefootJS: island "#{name}" is not a component in the build manifest) unless found

        marked = BarefootJS.template_name_from_marked(BarefootJS.manifest_key(found, :markedTemplate))
        template = marked unless marked.empty?
        defaults = BarefootJS.manifest_key(found, :ssrDefaults)
        register_components_from_manifest(manifest) unless @manifest_children_registered
        register_manifest_components_once(manifest)
      end

      island = new_root
      island._props(props)

      vars = props.merge(defaults.is_a?(Hash) ? self.class.derive_vars_from_defaults(defaults, props) : {})
      unless vars.key?(:searchParams)
        query = backend.respond_to?(:request_query) ? backend.request_query : ''
        vars[:searchParams] = search_params(query)
      end

      # The island is a root: `passed?` answers from its own props, not from
      # an enclosing `render_child` call that happens to be on the stack.
      stack = (Thread.current[:barefoot_js_caller_keys] ||= [])
      stack.push(props.keys.map(&:to_s))
      # For the same reason it takes no props from an enclosing
      # `render_from_server` call, and it starts unlinked: a server
      # component it renders names a host only once a client component's
      # template has rendered something (`render_child`).
      calls = (Thread.current[:barefoot_js_child_calls] ||= [])
      calls.push(ChildCall.new(nil, false))
      begin
        html = backend.render_named(template, island, vars).to_s.chomp
      ensure
        calls.pop
        stack.pop
      end
      backend.mark_raw(html)
    end

    # The manifest with symbol keys throughout, whether the host parsed it
    # with `symbolize_names: true` or not: `ssrDefaults` rows are read by
    # symbol (`d[:propName]`) and their keys become template vars (`v[:on]`).
    # Converted once per manifest object, so a callable that returns a fresh
    # manifest after a rebuild is picked up.
    def resolved_manifest
      m = @manifest
      m = m.call if m.respond_to?(:call)
      return nil unless m.is_a?(Hash)
      return @symbolized_manifest[1] if @symbolized_manifest && @symbolized_manifest[0].equal?(m)

      @symbolized_manifest = [m, BarefootJS.symbolize_keys(m)]
      @symbolized_manifest[1]
    end
    private :resolved_manifest

    # Derive template-var kvs from a manifest entry's `ssrDefaults` section.
    # Each entry shape: `{ value:, propName:, isRestProps: }`. For
    # `isRestProps`, the rest bag passes through unchanged (or the static
    # `{}` if the caller didn't supply one). For ordinary entries the
    # caller's `props[propName]` wins when present -- `nil` (JS `null`)
    # included -- and an absent or `UNDEF` prop takes the static `value`, or
    # `UNDEF` when the entry has none (the manifest writes `value` only for a
    # prop with a default; spec/js-undefined-value.md, decision 6).
    # `propName`-less entries (signal / memo locals) always use the static
    # value.
    #
    # Public (not `private_class_method`): `register_components_from_manifest`
    # above uses it for the `ui/*` registry path, but a page that composes
    # *flat* (non-`ui/*`) components by hand -- e.g. the blog islands in the
    # Sinatra/xslate/Mojolicious integrations -- needs the exact same
    # ssrDefaults-seeding logic for its own manual `register_child_renderer`
    # calls. Mirrors the Perl runtime's `BarefootJS::_derive_stash_from_defaults`,
    # which is likewise callable from integration code (Perl has no enforced
    # privacy; the leading underscore is convention only) -- see
    # integrations/xslate/app.psgi's `_register_blog_child` and
    # integrations/mojolicious/app.pl's equivalent.
    def self.derive_vars_from_defaults(defaults, props)
      extra = {}
      defaults.each do |name, d|
        unless d.is_a?(Hash)
          extra[name] = BarefootJS.decode_undefined(d)
          next
        end
        if d[:isRestProps]
          extra[name] = props.key?(name) ? props[name] : static_fallback(d)
          next
        end
        # `propName` rides in from the JSON manifest as a String -- JSON has
        # no symbol type, and the manifest's `symbolize_names: true` parse
        # only symbolizes hash KEYS, never string values. Runtime prop
        # hashes, meanwhile, are symbol-keyed because compiled ERB templates
        # pass `{ children: ... }` literals, so `props.key?(prop_name)` with
        # the String would always miss, silently falling back to the static
        # default for every manifest-registered child (e.g. `children`
        # rendering empty) (#2157).
        prop_name = d[:propName]&.to_sym
        extra[name] =
          if !prop_name.nil? && props.key?(prop_name) && !BarefootJS.undefined?(props[prop_name])
            prop_name == :children ? BarefootJS.children_value(props[prop_name]) : props[prop_name]
          else
            static_fallback(d)
          end
      end
      extra
    end

    # An `ssrDefaults` entry's seed when the caller's prop is absent or
    # `UNDEF`: its `value` (a `{"$undef": true}` sentinel in it is `UNDEF`),
    # or `UNDEF` when it has none.
    def self.static_fallback(entry)
      entry.key?(:value) ? BarefootJS.decode_undefined(entry[:value]) : UNDEF
    end
    private_class_method :static_fallback

    # -----------------------------------------------------------------
    # Streaming SSR (Out-of-Order)
    # -----------------------------------------------------------------

    def streaming_bootstrap
      %{<script>(function(){function s(id){var a=document.querySelector('[bf-async="'+id+'"]');var t=document.querySelector('template[bf-async-resolve="'+id+'"]');if(!a||!t)return;a.replaceChildren(t.content.cloneNode(true));a.removeAttribute('bf-async');t.remove();requestAnimationFrame(function(){if(window.__bf_hydrate)window.__bf_hydrate()})};window.__bf_swap=s})()</script>}
    end

    def async_boundary(id, fallback_html)
      fallback_html = backend.materialize(fallback_html)
      %(<div bf-async="#{id}">#{fallback_html}</div>)
    end

    def async_resolve(id, content_html)
      %(<template bf-async-resolve="#{id}">#{content_html}</template><script>__bf_swap("#{id}")</script>)
    end

    # -----------------------------------------------------------------
    # JS-compat callees -- invoked from generated ERB templates as
    # `bf.json(val)`, `bf.floor(val)`, etc. Numeric coercion follows JS
    # semantics (NaN propagates; non-numeric input yields NaN rather than
    # silently 0). `json` bubbles backend/marshalling errors loudly rather
    # than producing an empty payload.
    # -----------------------------------------------------------------

    NUMERIC_STRING_RE = /\A\s*[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?\s*\z/.freeze

    # JS `JSON.stringify`. A number is written as JS writes it
    # (`Evaluator.number_to_string`): an integral Float has no `.0`, -0 is
    # `0`, an exponent is unpadded (`-4e-8`, `-4e+21`), and NaN / Infinity
    # are `null`, at any depth (#3787). Ruby's encoder would write `-2.0` /
    # `-4.0e-08` and raise on a non-finite Float. Arrays and Hashes are
    # walked here in insertion order, as `JSON.generate` does; strings and
    # other leaves go through the backend's encoder. `undefined` follows
    # `JSON.stringify` too: a member holding it is skipped, an element is
    # written as `null`, and at the top level the result is `UNDEF` itself
    # (no string), which prints nothing and omits an attribute.
    def json(value)
      case value
      when Undefined then value
      when Integer, Float
        value.to_f.finite? ? Evaluator.number_to_string(value) : 'null'
      when Array then "[#{value.map { |el| BarefootJS.undefined?(el) ? 'null' : json(el) }.join(',')}]"
      when Hash
        members = value.reject { |_, v| BarefootJS.undefined?(v) }.map { |k, v| "#{backend.encode_json(k.to_s)}:#{json(v)}" }
        "{#{members.join(',')}}"
      else backend.encode_json(value)
      end
    end

    # JS `undefined` as a template spells it (`bf.undefined`): the
    # `undefined` identifier, an omitted method argument's default, the
    # result of a `?.` over a nullish receiver.
    def undefined
      UNDEF
    end

    # The nil tests (spec/js-undefined-value.md, decisions 3 and 7): JS
    # `x === undefined`, `x === null` and the loose `x == null`. A template
    # spells a nil-test plan through them.
    def is_undefined(value)
      BarefootJS.undefined?(value)
    end

    def is_null(value)
      BarefootJS.null?(value)
    end

    def is_nullish(value)
      BarefootJS.nullish?(value)
    end

    # JS `String(v)` mirror, EXCEPT `nil` renders as '' (not the literal
    # "null") so an unset prop doesn't surface as literal text in
    # user-facing HTML -- the same divergence the Go/Perl adapters document
    # for their `string` helper; `undefined` renders as '' too, as a JSX
    # text child does. This is the canonical display stringifier used
    # throughout this file (join, spread_attrs, `h`, reduce's string fold,
    # ...); JS ToString itself is `to_string`.
    def string(value)
      return '' if BarefootJS.nullish?(value)
      return value ? 'true' : 'false' if value.is_a?(TrueClass) || value.is_a?(FalseClass)
      return Evaluator.number_to_string(value) if value.is_a?(Numeric)
      # JS `Array.prototype.toString` is `this.join(',')`, applied
      # recursively -- Ruby's `Array#to_s` (inspect-style, e.g. "[[1], [2]]")
      # would otherwise leak through here instead of the JS comma-join
      # (e.g. reached via `.flat(0)`'s shallow copy joined afterwards,
      # #2262).
      return value.map { |el| string(el) }.join(',') if value.is_a?(Array)

      value.to_s
    end

    # JS `l - r` / `l * r` over operands the compiler could not prove numbers:
    # ToNumber of both (`undefined` is NaN, `null` 0).
    def sub(left, right)
      Evaluator.binary('-', left, right)
    end

    def mul(left, right)
      Evaluator.binary('*', left, right)
    end

    # JS `o?.k`: `undefined` over a nullish receiver, the read of `k`
    # (`get`) otherwise. Ruby's `nil&.[](:k)` gives `nil`, JS's `null?.k`
    # `undefined`; and `&.` calls through on `UNDEF`.
    def get_opt(collection, key)
      BarefootJS.nullish?(collection) ? UNDEF : get(collection, key)
    end

    # HTML-escaping helper for text interpolation (`<%= bf.h(expr) %>` --
    # stdlib ERB does not auto-escape). JS-style stringification via
    # `string` (numbers per JS Number#toString, nil -> "", booleans ->
    # "true"/"false"), then HTML-escaped. A `SafeString` (already-finished
    # HTML forwarded from a parent's capture -- see that class's docstring)
    # passes through unescaped, matching Twig/Blade/Kolon's safe-string
    # bypass on their own auto-escaping `{{ }}`/`<: :>` output tags.
    def h(value)
      return value if value.is_a?(SafeString)

      html_escape(string(value))
    end

    # HTML-escaping helper for a dynamic attribute value
    # (`title="<%= bf.h_attr(expr) %>"`). Unlike `h`, a `SafeString` is
    # escaped too: captured children or a named-slot capture is markup in
    # element content, but bound into an attribute it is that markup's text,
    # and its own quotes would otherwise end the attribute value. Hono
    # renders a JSX node in an attribute as its escaped HTML the same way.
    def h_attr(value)
      html_escape(string(value))
    end

    # A `<` the HTML tokenizer could take as the start of markup (one
    # followed by an ASCII letter, `/`, `!` or `?`), or an `&` it could take
    # as the start of a character reference (one followed by an ASCII letter
    # or `#`).
    # The run of backslashes directly before it is captured too: an odd run
    # means the last backslash already escapes the character.
    RAW_TEXT_MARKUP_OPEN = %r{(?<!\\)(\\*+)(<(?=[A-Za-z/!?])|&(?=[A-Za-z#]))}
    RAW_TEXT_STYLE_ESCAPE = { '<' => '\\3c ', '&' => '\\26 ' }.freeze
    RAW_TEXT_SCRIPT_ESCAPE = { '<' => '\\u003c', '&' => '\\u0026' }.freeze
    private_constant :RAW_TEXT_MARKUP_OPEN, :RAW_TEXT_STYLE_ESCAPE, :RAW_TEXT_SCRIPT_ESCAPE

    # The text of a `<style>` / `<script>` element (`tag`). The HTML parser
    # decodes no character reference there, so the value is NOT HTML-escaped
    # (`a[href="x"]` must reach the CSS parser as written). Each `<` that
    # could begin markup and each `&` that could begin a character reference
    # is rewritten instead, in a form CSS / JS reads back as the same
    # character: `\3c ` / `\26 ` in a `<style>`, `\u003c` / `\u0026` in a
    # `<script>`. That leaves no end tag, no `<!--` / `<script`, no tag and
    # no reference at all, so the text is the same both as raw text and
    # where the element lands in foreign content (inside an `<svg>`).
    # Mirrors `escapeRawText` in `@barefootjs/shared`.
    #
    # `parts` is the element's WHOLE text as the list of its pieces (static
    # text and each expression's value): they are joined first and encoded
    # once, because markup can be spelled across pieces (`['<', '/style>']`).
    def raw_text(tag, parts)
      text = parts.is_a?(Array) ? parts.map { |part| string(part) }.join : string(parts)
      escapes = tag == 'style' ? RAW_TEXT_STYLE_ESCAPE : RAW_TEXT_SCRIPT_ESCAPE
      # An odd backslash run already escapes the character (`"\<b"` is `<b`):
      # the escape replaces that pair instead of following the backslash.
      text.gsub(RAW_TEXT_MARKUP_OPEN) do
        run = Regexp.last_match(1)
        (run.length.odd? ? run[1..] : run) + escapes[Regexp.last_match(2)]
      end
    end

    # JS `/`: always a Number quotient. Ruby's `/` on two Integers is
    # integer division (`1234567890 / 4` -> `308641972`, `-7 / 4` -> `-2`),
    # so template-emitted division goes through the shared evaluator's JS
    # division instead -- JS operand coercion, fractional quotient kept,
    # division by zero yielding Infinity / -Infinity / NaN (#3328).
    def div(left, right)
      Evaluator.divide(left, right)
    end

    # JS `%`: the truncated remainder, which takes the dividend's sign
    # (`-7 % 2` -> -1). Ruby's `%` floors (`-7 % 2` -> 1), so
    # template-emitted remainders go through the shared evaluator's JS
    # remainder instead: a fraction is kept, and a zero divisor gives NaN
    # rather than raising (#3474).
    def mod(left, right)
      Evaluator.remainder(left, right)
    end

    # JS truthiness (falsy: false, nil, 0, NaN, ""). Delegates to the
    # shared evaluator so template-emitted conditionals
    # (`if bf.truthy?(x)`) and callback-body evaluation agree byte-for-byte.
    def truthy?(value)
      Evaluator.truthy?(value)
    end

    # Boxes for a value-position JS `l || r` / `l && r` (#3824): the adapter
    # spells `l || r` as `(bf.keep_truthy(l) || [r])[0]` and `l && r` as
    # `(bf.keep_falsy(l) || [r])[0]`. `keep_truthy` is the one-element array
    # `[value]` when `value` is JS-truthy and nil otherwise (`keep_falsy` the
    # reverse), so Ruby's `||` stops at the box exactly when JS returns
    # `value` itself and builds `[r]` only otherwise (the short circuit);
    # `[0]` unboxes the operand. Each operand appears once, so a chain grows
    # linearly.
    def keep_truthy(value)
      Evaluator.truthy?(value) ? [value] : nil
    end

    def keep_falsy(value)
      Evaluator.truthy?(value) ? nil : [value]
    end

    # The box for a value-position JS `l ?? r` (#3839): the adapter spells it
    # as `(bf.keep_nonnil(l) || [r])[0]`, so each operand appears once and a
    # chain grows linearly (`l.nil? ? r : l` rendered `l` twice). Only the
    # two nils (`null`, `undefined`) are absent; `0`, `''` and `false` are
    # kept, as in JS.
    def keep_nonnil(value)
      BarefootJS.nullish?(value) ? nil : [value]
    end

    # JS primitive helpers (spec/js-primitive-semantics.md, "Operation
    # table"): ToNumber, ToString, `===`, the relational operators, binary
    # `+` and unary `-`. Each delegates to the shared evaluator's primitive
    # of the same operation, so a template helper call and a callback body
    # share one implementation. Unlike `number` and `string` (display
    # helpers: nil -> NaN / ""), nil reads as JS null here (0 / "null") and
    # `UNDEF` as JS undefined (NaN / "undefined").
    def to_number(value)
      Evaluator.to_number(value)
    end

    def to_string(value)
      Evaluator.to_string(value)
    end

    # The evaluator refuses a non-primitive `===` operand (its subset
    # contract). A template reaches this helper only with operands the
    # compiler could not type, since it refuses a proven object or array
    # (BF101, #3824 step 8), so an object or array that still arrives here
    # compares by reference, as JS `===` does.
    def strict_eq(left, right)
      Evaluator.strict_eq(left, right)
    rescue Evaluator::EvalUnsupported
      left.equal?(right)
    end

    def lt(left, right)
      Evaluator.relational('<', left, right)
    end

    def le(left, right)
      Evaluator.relational('<=', left, right)
    end

    def gt(left, right)
      Evaluator.relational('>', left, right)
    end

    def ge(left, right)
      Evaluator.relational('>=', left, right)
    end

    def plus(left, right)
      Evaluator.binary('+', left, right)
    end

    def neg(value)
      Evaluator.unary('-', value)
    end

    # JS `Number(v)` mirror: numeric / boolean inputs convert as expected;
    # non-numeric / nil yield real numeric NaN so downstream arithmetic
    # propagates correctly (`Math.floor(NaN) === NaN`).
    def number(value)
      return Float::NAN if BarefootJS.nullish?(value)
      return value ? 1 : 0 if value.is_a?(TrueClass) || value.is_a?(FalseClass)
      return value if value.is_a?(Numeric)
      return Float(value.strip) if value.is_a?(String) && value.strip =~ NUMERIC_STRING_RE

      Float::NAN
    end

    # The `Math` helpers coerce through JS ToNumber (`null` is 0, `undefined`
    # NaN), as `Math.floor(null)` is 0.
    def floor(value)
      n = js_number(value)
      finite_number?(n) ? n.floor : n
    end

    def ceil(value)
      n = js_number(value)
      finite_number?(n) ? n.ceil : n
    end

    # JS `Math.round`, evaluated by the `Evaluator` so both share one
    # implementation.
    ROUND_CALL = {
      kind: 'call',
      callee: { kind: 'member', object: { kind: 'identifier', name: 'Math' }, property: 'round' },
      args: [{ kind: 'identifier', name: 'n' }],
    }.freeze
    private_constant :ROUND_CALL

    def round(value)
      Evaluator.evaluate(ROUND_CALL, { n: js_number(value) })
    end

    # `Math.min(a, b)` / `Math.max(a, b)` -- two-arg forms only (#2168
    # math-methods). JS returns NaN if either operand is NaN. `number()`
    # may return a plain Integer (no `#nan?`), so guard like
    # `finite_number?` above rather than calling `#nan?` unconditionally.
    def min(a, b)
      x = js_number(a)
      y = js_number(b)
      return x if nan_number?(x)
      return y if nan_number?(y)

      x < y ? x : y
    end

    def max(a, b)
      x = js_number(a)
      y = js_number(b)
      return x if nan_number?(x)
      return y if nan_number?(y)

      x > y ? x : y
    end

    # `Math.abs()` (#2168 math-methods).
    def abs(value)
      n = js_number(value)
      nan_number?(n) ? n : n.abs
    end

    # `date(recv, op)` -- zero-arg `Date.prototype` method lowering (#2274,
    # spec entry "date"). `recv` arrives as either this runtime's own `Time`
    # or an ISO-8601 String (a template prop may carry either depending on
    # how the host populated it), so both normalize through `Time.iso8601`
    # / `#utc` to the same instant before dispatch. `#mon` is 1-based in
    # Ruby; only `getUTCMonth` subtracts 1 to match JS's 0-based month.
    # `getTime` sums whole milliseconds from `tv_sec`/`tv_nsec` rather than
    # rounding a Float ms value -- `tv_nsec` is always the non-negative
    # sub-second remainder (Ruby normalizes `Time`'s internal rational),
    # even for a pre-epoch instant, so integer division here stays exact.
    def date(recv, op)
      # A nil or unparseable receiver degrades to the zero value the
      # Go / Rust / Perl helpers document (empty string for toISOString,
      # 0 otherwise), rather than raising mid-render.
      t =
        if recv.is_a?(Time)
          recv
        else
          begin
            Time.iso8601(recv.to_s)
          rescue ArgumentError
            nil
          end
        end
      return (op == 'toISOString' ? '' : 0) if t.nil?
      t = t.utc
      case op
      when 'getUTCFullYear' then t.year
      when 'getUTCMonth' then t.mon - 1
      when 'getUTCDate' then t.day
      when 'getUTCHours' then t.hour
      when 'getUTCMinutes' then t.min
      when 'getUTCSeconds' then t.sec
      when 'getTime' then (t.tv_sec * 1000) + (t.tv_nsec / 1_000_000)
      when 'toISOString' then t.strftime('%Y-%m-%dT%H:%M:%S.%LZ')
      else 0
      end
    end

    # `tz` shapes FORMAT_DATE_OFFSET_RE matches: a fixed UTC offset `±HH:MM`
    # within ECMA-402's valid range -- hours 00-23, minutes 00-59
    # (`'+09:00'`, `'-05:30'`) -- one of the three `tz` shapes `format_date`
    # accepts (mirrors OFFSET_RE in packages/client/src/format-date.ts). An
    # out-of-range shape (`'+25:00'`) falls through to the tzdata lookup,
    # fails it, and raises -- matching the JS reference's RangeError (#2344).
    FORMAT_DATE_OFFSET_RE = /\A([+-])([01]\d|2[0-3]):([0-5]\d)\z/

    # Longest-match pattern-token alternation (mirrors TOKEN_RE in
    # packages/client/src/format-date.ts). Order matters: Onigmo, like JS's
    # regex engine, resolves alternation leftmost-first (not POSIX
    # leftmost-longest), so every multi-char token must be listed before any
    # shorter alternative it prefixes -- YYYY before (nothing shorter
    # shares its prefix), MMMM before MMM before MM before M, DD before D,
    # dddd before ddd. (#2334)
    FORMAT_DATE_TOKEN_RE = /YYYY|MMMM|MMM|MM|DD|dddd|ddd|M|D/

    # `names`-table section offsets (spec/template-helpers.md "format_date",
    # #2334) -- mirrors MONTHS_WIDE/MONTHS_ABBR/WEEKDAYS_WIDE/WEEKDAYS_ABBR in
    # packages/client/src/format-date.ts.
    FORMAT_DATE_MONTHS_WIDE = 0
    FORMAT_DATE_MONTHS_ABBR = 12
    FORMAT_DATE_WEEKDAYS_WIDE = 24
    FORMAT_DATE_WEEKDAYS_ABBR = 31

    # `format_date(recv, pattern, tz, names)` (#2324/#2334, spec entry
    # "format_date" in spec/template-helpers.md) -- the lowering target for
    # `formatDate(date, pattern, timeZone, names)`
    # (packages/client/src/format-date.ts, the JS-normative reference this
    # must match byte-for-byte). Total and deterministic: no locale, no host
    # timezone, no `Time.now`.
    #
    # recv: the same receiver contract as `date` above -- a native `Time` or
    # an ISO-8601 string, normalized identically. A nil / unparseable
    # receiver renders '' (never raises mid-render).
    #
    # tz (#2344): 'UTC', a range-valid fixed offset `±HH:MM` (shifts the
    # instant by sign*(HH*60+MM) minutes), or a canonical IANA zone name
    # ('Asia/Tokyo') resolved through tzdata via the tzinfo gem -- the
    # zone's UTC offset AT THE INSTANT being formatted (DST-aware,
    # historical-transition-aware, seconds precision: pre-standard LMT
    # offsets like Tokyo's +09:18:59 count). ANY other value -- an unknown
    # zone, a non-canonical spelling, a malformed or out-of-range offset
    # ('+9:00', '+25:00') -- raises ArgumentError, aborting the render
    # loudly: the JS reference throws a RangeError there, and a silently
    # substituted timezone is the one failure mode this helper must not
    # have (the pre-#2344 normalize-to-UTC total function is gone). The
    # shifted instant's UTC calendar fields (not the original instant's)
    # are what pattern tokens read -- the shifted UTC clock face IS the
    # local clock face in that zone. `Time`
    # arithmetic here is exact (Ruby represents the instant as a Rational,
    # not a floor-divided epoch-millis integer), so there's no pre-1970
    # negative-epoch floor-division trap to dodge the way a naive
    # epoch-millis-div-86400000 implementation would hit; the shifted
    # `Time#wday` (0 = Sunday) is likewise exact across the epoch boundary,
    # so it doubles directly as the weekday-name table index.
    #
    # names: the flat table (#2334) -- `[0..11]` wide months, `[12..23]`
    # abbreviated months, `[24..30]` wide weekdays (Sunday-first, matching
    # the shifted `Time#wday`), `[31..37]` abbreviated weekdays. The caller
    # owns the values (locale selection is never this method's job). An
    # index past a missing/short table renders '' rather than raising.
    #
    # pattern: longest-match token substitution
    # (`YYYY|MMMM|MMM|MM|DD|dddd|ddd|M|D`); every other character --
    # including multi-byte ones like 年/月/日 -- passes through literally.
    # `YYYY` is `abs(year)` zero-padded to 4 digits, `-`-prefixed for a
    # negative year; `MM`/`DD` zero-pad to 2; `M`/`D` are bare; `MMMM`/`MMM`
    # read the month's wide/abbreviated name; `dddd`/`ddd` read the shifted
    # weekday's wide/abbreviated name.
    def format_date(recv, pattern, tz, names = [])
      t =
        if recv.is_a?(Time)
          recv
        else
          begin
            Time.iso8601(recv.to_s)
          rescue ArgumentError
            nil
          end
        end
      return '' if t.nil?

      tz_s = tz.to_s
      offset_seconds = 0
      if tz_s != 'UTC'
        m = FORMAT_DATE_OFFSET_RE.match(tz_s)
        offset_seconds =
          if m
            (m[1] == '-' ? -1 : 1) * ((m[2].to_i * 60) + m[3].to_i) * 60
          else
            format_date_zone_offset(tz_s, t)
          end
      end

      shifted = (t.utc + offset_seconds).utc
      year = shifted.year
      month = shifted.mon
      day = shifted.mday
      weekday = shifted.wday # 0 = Sunday, matching the table's Sunday-first layout
      yyyy = (year.negative? ? '-' : '') + year.abs.to_s.rjust(4, '0')
      name_at = ->(index) { (names[index] || '').to_s }

      pattern.gsub(FORMAT_DATE_TOKEN_RE) do |token|
        case token
        when 'YYYY' then yyyy
        when 'MMMM' then name_at.call(FORMAT_DATE_MONTHS_WIDE + month - 1)
        when 'MMM' then name_at.call(FORMAT_DATE_MONTHS_ABBR + month - 1)
        when 'MM' then format('%02d', month)
        when 'M' then month.to_s
        when 'DD' then format('%02d', day)
        when 'D' then day.to_s
        when 'dddd' then name_at.call(FORMAT_DATE_WEEKDAYS_WIDE + weekday)
        when 'ddd' then name_at.call(FORMAT_DATE_WEEKDAYS_ABBR + weekday)
        end
      end
    end

    # Resolve a canonical IANA zone ID's UTC offset (whole seconds) at
    # instant `t` through the tzinfo gem (#2344) -- TZInfo resolves the
    # exact-case canonical ID set every backend shares, with full
    # historical transitions (LMT seconds included). The gem is required
    # lazily so the fixed-offset/'UTC' paths -- and every other helper --
    # keep working on a gem-less stdlib install; reaching a named zone
    # without the gem raises the same loud ArgumentError as an unknown
    # zone (never a silent UTC fallback).
    def format_date_zone_offset(tz, t)
      begin
        require 'tzinfo'
      rescue LoadError
        raise ArgumentError,
              "format_date: IANA timeZone #{tz.inspect} requires the tzinfo gem (~> 2.0)"
      end
      begin
        zone = TZInfo::Timezone.get(tz)
      rescue TZInfo::InvalidTimezoneIdentifier
        raise ArgumentError, "format_date: unresolvable timeZone #{tz.inspect}"
      end
      zone.period_for_utc(t.utc).observed_utc_offset
    end

    # -----------------------------------------------------------------
    # Array / String method helpers
    # -----------------------------------------------------------------

    # `Array.prototype.includes(x)` / `String.prototype.includes(sub)`
    # share a method name in JS; dispatch on Ruby class the way BarefootJS.pm
    # dispatches on `ref()`. The Array arm scans with
    # `Evaluator.same_value_zero?` (SameValueZero: no cross-type coercion,
    # e.g. `[2].includes("2")` is false; `NaN` matches `NaN`) -- the same
    # algorithm the evaluator's serialized-callback `array-method` path uses
    # for `.includes`, so both positions agree.
    def includes(recv, elem)
      return recv.any? { |item| Evaluator.same_value_zero?(item, elem) } if recv.is_a?(Array)
      return false if recv.is_a?(Hash)

      # The needle is JS ToString'd (`"anullb".includes(null)` is true).
      string(recv).include?(js_string(elem))
    end

    # `.filter(fn)` / `.every(fn)` / `.some(fn)` / `.find(fn)` /
    # `.findIndex(fn)` / `.findLast(fn)` / `.findLastIndex(fn)` -- legacy
    # block-predicate path for shapes the compiler lowers to a native
    # callable (e.g. a Kolon-style lambda literal). `pred` is anything
    # responding to `#call(item)`. The `_eval` family below is the
    # evaluator-driven generalisation used for arbitrary pure bodies.
    def filter(recv, pred)
      return [] unless recv.is_a?(Array)

      recv.select { |item| pred.call(item) }
    end

    def every(recv, pred)
      return true unless recv.is_a?(Array)

      recv.all? { |item| pred.call(item) }
    end

    def some(recv, pred)
      return false unless recv.is_a?(Array)

      recv.any? { |item| pred.call(item) }
    end

    # A miss is `undefined`, as JS `.find()` gives.
    def find(recv, pred)
      return UNDEF unless recv.is_a?(Array)

      recv.each { |item| return item if pred.call(item) }
      UNDEF
    end

    def find_index(recv, pred)
      return -1 unless recv.is_a?(Array)

      recv.each_index { |i| return i if pred.call(recv[i]) }
      -1
    end

    def find_last(recv, pred)
      return UNDEF unless recv.is_a?(Array)

      recv.reverse_each { |item| return item if pred.call(item) }
      UNDEF
    end

    def find_last_index(recv, pred)
      return -1 unless recv.is_a?(Array)

      (recv.length - 1).downto(0) { |i| return i if pred.call(recv[i]) }
      -1
    end

    # `String.prototype.toLowerCase()` / `.toUpperCase()`.
    def lc(s)
      string(s).downcase
    end

    def uc(s)
      string(s).upcase
    end

    # `Array.prototype.join(sep)` with JS semantics: an omitted or
    # `undefined` separator is ",", any other one is ToString'd (`null` joins
    # with "null"); undefined/null elements render as empty.
    def join(recv, sep = OMITTED)
      return '' unless recv.is_a?(Array)

      sep_s = omitted?(sep) ? ',' : js_string(sep)
      recv.map { |el| string(el) }.join(sep_s)
    end

    # `.length` works on both arrays (element count) and strings. The
    # string branch counts UTF-16 CODE UNITS, matching JS
    # `String.prototype.length` (#2255) -- NOT Ruby's native `String#length`
    # (Unicode codepoints). A codepoint outside the Basic Multilingual
    # Plane (astral, U+10000-U+10FFFF -- e.g. '👍') is a surrogate PAIR in
    # UTF-16, so it counts as 2, not 1; '日本語' is 3 either way (BMP-only).
    # An object's `.length` is its own `length` property (`{ length: 3 }`),
    # `undefined` when it has none (#3449).
    def length(recv)
      return recv.length if recv.is_a?(Array)
      return Evaluator.index_value(recv, :length) if recv.is_a?(Hash)
      return 0 if BarefootJS.nullish?(recv)

      string(recv).each_char.sum { |c| c.ord > 0xFFFF ? 2 : 1 }
    end

    # Runtime-polymorphic element/key access for `arr[index]` /
    # `hash[key]` (`emitIndexAccessRuby`, expr/operand.ts). A dynamic key's
    # shape is only known at run time (#2491), so this dispatches on the
    # receiver's runtime class. It is the shared evaluator's `index_value`,
    # so a template read and a callback read share one JS ToPropertyKey
    # implementation (spec/js-primitive-semantics.md, "ToPropertyKey and
    # index read").
    def get(collection, key)
      Evaluator.index_value(collection, key)
    end

    # `isValidElement(x)` -- the framework "is this a renderable element (not
    # plain text)?" predicate `Slot`'s `asChild` pattern uses (#2266, #3012).
    # Mirrors JS's `'tag' in x && 'props' in x`: true only for a Hash
    # carrying both keys (case-insensitively, matching the case-tolerant key
    # lookups elsewhere in this module -- `get`'s Hash branch above, the Go
    # adapter's `IsValidElement` (bf.go), and the Perl runtime's
    # `is_element` this ports). A passed-through JSX child is represented as
    # pre-rendered markup (a plain String) on this SSR model, so a
    # non-empty STRING child is NOT a valid element -- routing
    # `isValidElement` through bare truthiness here would wrongly take the
    # element-merge branch.
    def is_element(v)
      return false unless v.is_a?(Hash)

      has_tag = false
      has_props = false
      v.each_key do |k|
        key = k.to_s.downcase
        has_tag = true if key == 'tag'
        has_props = true if key == 'props'
      end
      has_tag && has_props
    end

    # Mirrors Hono's own CSS-injection guard (`hono/jsx/utils.ts`'s
    # `hasUnsafeStyleValue` -- the ORACLE a dynamic `style={{...}}` value
    # must match, #2261): a hand-rolled structural scan for characters that
    # could break out of a CSS declaration, NOT real CSSOM property
    # validation. Ported byte-for-byte -- every character this scan tests
    # is ASCII, so scanning by byte agrees with Hono's UTF-16-code-unit
    # scan for every input; a multibyte UTF-8 sequence has no byte in the
    # ASCII range, so it can never spuriously match one of these
    # single-byte comparisons. Skips the reference implementation's regex
    # fast-path (a pure optimization -- the scan below already returns
    # `false` promptly for a clean value).
    def has_unsafe_style_value?(value)
      bytes = value.b
      quote = 0
      block_stack = []
      i = 0
      len = bytes.bytesize
      while i < len
        c = bytes.getbyte(i)
        if c == 92 # \
          return true if i == len - 1
          i += 1
        elsif quote != 0
          return true if c == 10 || c == 12 || c == 13
          quote = 0 if c == quote
        elsif c == 47 && i + 1 < len && bytes.getbyte(i + 1) == 42 # "/*"
          endi = bytes.index('*/', i + 2)
          return true if endi.nil?
          i = endi + 1
        elsif c == 34 || c == 39 # " or '
          quote = c
        elsif c == 40 # (
          block_stack.push(41)
        elsif c == 91 # [
          block_stack.push(93)
        elsif c == 123 || c == 125 # { or }
          return true
        elsif c == 41 || c == 93 # ) or ]
          return true if block_stack.empty? || block_stack.last != c
          block_stack.pop
        elsif c == 59 && block_stack.empty? # ;
          return true
        end
        i += 1
      end
      quote != 0 || !block_stack.empty?
    end

    # The style-value rule, a port of packages/shared/src/style-value.ts, held
    # to it by adapter-tests/vectors/style-values.json: a number gets `px` as
    # Hono writes it, unless the property is a custom property, matches Hono's
    # unitless pattern, or is one React treats as unitless (vendor-prefixed
    # spellings included).
    HONO_UNITLESS_STYLE = %r{\A(?:a|border-im|column(?:-c|s)|flex(?:\z|-[^b])|grid-(?!.*gap)(?:ar|[^a])|font-w|li|or|sca|st|ta|wido|z)|ty\z}
    STYLE_VENDOR_PREFIX = /\A-?(?:webkit|web-kit|moz|ms|o)-/
    REACT_UNITLESS_STYLE = %w[
      animation-iteration-count aspect-ratio border-image-outset border-image-slice
      border-image-width box-flex box-flex-group box-ordinal-group column-count columns flex
      flex-grow flex-positive flex-shrink flex-negative flex-order grid-area grid-row
      grid-row-end grid-row-span grid-row-start grid-column grid-column-end grid-column-span
      grid-column-start font-weight line-clamp line-height opacity order orphans scale tab-size
      widows z-index zoom fill-opacity flood-opacity stop-opacity stroke-dasharray
      stroke-dashoffset stroke-miterlimit stroke-opacity stroke-width
    ].freeze
    private_constant :HONO_UNITLESS_STYLE, :STYLE_VENDOR_PREFIX, :REACT_UNITLESS_STYLE

    # The CSS text of the style value `value` on the property `name`. Only a
    # number gets a unit; a string is never changed.
    def style_value_text(name, value)
      text = string(value)
      return text unless value.is_a?(Numeric)
      return text if name.start_with?('--') || HONO_UNITLESS_STYLE.match?(name) ||
                     REACT_UNITLESS_STYLE.include?(name.sub(STYLE_VENDOR_PREFIX, ''))

      "#{text}px"
    end
    private :style_value_text

    # Builds the CSS string for a `style={{...}}` JSX object-literal
    # attribute (#2261) -- `pairs` alternates CSS key (always a
    # compile-time-known literal), then value. A value that fails
    # `has_unsafe_style_value?` (after JS-`String()`-style stringification)
    # is DROPPED -- the whole `key:value` pair is omitted -- matching
    # Hono's oracle behavior exactly. The final joined string is STILL
    # HTML-escaped (mirroring Hono's own `escapeToBuffer` call on its
    # accumulated style string) -- a "safe" value can still carry a
    # literal `"`/`'`/`&` (e.g. a BALANCED-quote CSS string value like
    # `"hello"` passes the structural scan) that would otherwise break out
    # of the double-quoted `style="..."` attribute. Returns a `SafeString`
    # so `bf.h` (which the emitter still wraps every dynamic value with)
    # passes the already-escaped result through unchanged.
    def style_object(*pairs)
      parts = []
      pairs.each_slice(2) do |key, value|
        v = style_value_text(key.to_s, value)
        next if has_unsafe_style_value?(v)

        parts << "#{html_escape(key)}:#{html_escape(v)}"
      end
      SafeString.new(parts.join(';'))
    end

    # `Array.prototype.indexOf(x)` / `.lastIndexOf(x)` -- value-equality
    # search. A String receiver is `String.prototype.indexOf`, counted in
    # UTF-16 code units like JS (#3613). Other receivers return -1.
    def index_of(recv, elem)
      return utf16_index_of(recv, elem, false) if recv.is_a?(String)

      array_index_of(recv, elem, false)
    end

    def last_index_of(recv, elem)
      return utf16_index_of(recv, elem, true) if recv.is_a?(String)

      array_index_of(recv, elem, true)
    end

    # `Array.prototype.at(i)` -- negative indices count from the end; the
    # index is ToIntegerOrInfinity'd, so an omitted, `undefined` or `null`
    # one reads element 0; out-of-bounds -> `undefined`. A String receiver
    # is indexed in UTF-16 code units (#3613). Half of a surrogate pair, a
    # lone surrogate in JS, comes back as U+FFFD: a UTF-8 Ruby String can't
    # hold one, so the halves compare equal and don't rejoin (limitation
    # `string-at-lone-surrogate`).
    def at(recv, i = OMITTED)
      return utf16_at(recv, i) if recv.is_a?(String)
      return UNDEF unless recv.is_a?(Array)

      idx = relative_index(i, recv.length)
      idx.nil? ? UNDEF : recv[idx]
    end

    # `Array.prototype.concat(other)` -- merges two arrays in order into a
    # new Array. Non-array operands collapse to empty.
    def concat(a, b)
      out = []
      out.concat(a) if a.is_a?(Array)
      out.concat(b) if b.is_a?(Array)
      out
    end

    # `Array.prototype.slice(start, end?)` AND `String.prototype.slice`
    # (the `string-slice` divergence) -- the adapter emits the same
    # `bf_slice` call for both receiver shapes (it can't disambiguate
    # string vs. array at compile time), so this dispatches on Ruby
    # class, mirroring `includes` above. Mirrors the Go/Perl `bf_slice`
    # / `slice` arithmetic so adapter output stays symmetric.
    # `String#length` / `#[]` already index by character (not byte) for
    # a UTF-8-encoded string, matching JS except for astral-plane input
    # (the same divergence boundary every other adapter's pad/trim
    # helpers already accept).
    # Both bounds are ToIntegerOrInfinity'd (`null` is 0); an omitted or
    # `undefined` end is the length.
    def slice(recv, start = OMITTED, end_ = OMITTED)
      return [] unless recv.is_a?(Array) || recv.is_a?(String)

      empty = recv.is_a?(String) ? '' : []
      len = recv.length
      return empty if len.zero?

      s = clamp_relative(to_integer_or_infinity(start), len)
      e = omitted?(end_) ? len : clamp_relative(to_integer_or_infinity(end_), len)

      return empty if s >= e

      recv[s...e]
    end

    # `Array.prototype.reverse()` / `.toReversed()` -- always returns a new
    # Array (SSR renders a snapshot; the mutate-vs-copy JS distinction is
    # moot here).
    def reverse(recv)
      recv.is_a?(Array) ? recv.reverse : []
    end

    # `Array.prototype.flat(depth?)` -- flatten nested arrays `depth` levels
    # deep. `depth` of -1 is the `Infinity` sentinel (flatten fully); 0
    # returns a shallow copy.
    def flat(recv, depth = 1)
      return [] unless recv.is_a?(Array)

      out = []
      recv.each do |el|
        if !depth.zero? && el.is_a?(Array)
          out.concat(flat(el, depth.positive? ? depth - 1 : depth))
        else
          out << el
        end
      end
      out
    end

    # `Array.prototype.flat(depth)` where `depth` is a DYNAMIC value (#2094)
    # -- e.g. `items.flat(props.depth)` -- rather than a compile-time
    # literal. Coerces `depth` via JS `ToIntegerOrInfinity` (truncate toward
    # zero; NaN/non-numeric -> 0; negative -> 0; +Infinity or a huge finite
    # value -> flatten fully) and delegates to `flat`.
    #
    # This is a SEPARATE method from `flat`, not a smarter overload of it:
    # `flat`'s `depth` parameter treats `-1` as a compile-time SENTINEL
    # meaning "the source literally wrote `Infinity`" (the parser's own
    # normalisation, baked into the emitted template). A genuinely dynamic
    # depth value that happens to be `-1` at render time means the
    # JS-correct OPPOSITE: `.flat(-1)` never recurses (same as `.flat(0)`,
    # a shallow copy), because real JS only recurses when depth > 0.
    # Reusing `flat`'s int contract for a raw dynamic value would silently
    # invert that case, so this coerces FIRST -- mapping a real `+Infinity`
    # / huge finite value to `flat`'s own `-1` sentinel, and a real negative
    # value to `0` -- and only then delegates to `flat`'s recursion. Mirrors
    # Go's `FlatDynamicDepth`/`coerceFlatDepth` (adapter-go-template/runtime/bf.go).
    def flat_dynamic(recv, depth)
      # An `undefined` depth is the default, 1; `null` coerces to 0.
      return flat(recv, 1) if omitted?(depth)

      flat(recv, coerce_flat_depth(depth))
    end

    # `Array.prototype.flatMap(fn)` value-returning field projection: map
    # each element through a self/field projection, then flatten one level.
    def flat_map(recv, key_kind, key)
      return [] unless recv.is_a?(Array)

      projected = recv.map { |el| key_kind == 'field' ? field_value(el, key) : el }
      flat(projected, 1)
    end

    # `Array.prototype.flatMap(i => [i.a, i.b])` -- array-literal tuple
    # projection. Each spec is `[kind, key]` (`['self', '']` or
    # `['field', 'a']`).
    def flat_map_tuple(recv, *specs)
      return [] unless recv.is_a?(Array)

      out = []
      recv.each do |el|
        specs.each do |kind, key|
          out << (kind == 'field' ? field_value(el, key) : el)
        end
      end
      out
    end

    # `String.prototype.trim()`.
    def trim(recv)
      return '' if BarefootJS.nullish?(recv) || recv.is_a?(Array) || recv.is_a?(Hash)

      string(recv).gsub(/\A\p{Space}+|\p{Space}+\z/, '')
    end

    # `String.prototype.trimStart()` / `.trimEnd()` -- the one-sided
    # siblings of `trim` above (#2183 follow-up), same `\p{Space}` regex
    # restricted to one side.
    def trim_start(recv)
      return '' if BarefootJS.nullish?(recv) || recv.is_a?(Array) || recv.is_a?(Hash)

      string(recv).sub(/\A\p{Space}+/, '')
    end

    def trim_end(recv)
      return '' if BarefootJS.nullish?(recv) || recv.is_a?(Array) || recv.is_a?(Hash)

      string(recv).sub(/\p{Space}+\z/, '')
    end

    # `Number.prototype.toFixed(digits)` -- fixed-decimal string with
    # zero-padding, rounding half toward +Infinity (matching `round`).
    # An omitted or `undefined` digit count is 0, as ToIntegerOrInfinity
    # makes `null` too.
    def to_fixed(value, digits = OMITTED)
      n = number(value)
      return 'NaN' if n.respond_to?(:nan?) && n.nan?
      return n.negative? ? '-Infinity' : 'Infinity' if n.respond_to?(:infinite?) && n.infinite?

      digits = [to_integer_or_infinity(digits), 0].max
      # JS rounds the exact binary value, a midpoint away from zero. Scaling a
      # Float by 10**digits is not exact, and `format` misrounds some values
      # (`format('%.2f', 0.015)` is "0.02"), so round as a Rational.
      # A BigDecimal keeps its own exact decimal value.
      # An Integer is the double JS would hold, so it goes through Float.
      exact = n.is_a?(Integer) ? n.to_f : n
      scaled = (exact.abs.to_r * (10**digits) + Rational(1, 2)).floor
      out = scaled.to_s.rjust(digits + 1, '0')
      out = "#{out[0...-digits]}.#{out[-digits..]}" if digits.positive?
      n.negative? ? "-#{out}" : out
    end

    # `String.prototype.split(sep)` -- string -> Array. An empty separator
    # splits into individual characters; a nil separator returns the whole
    # string in a single-element Array; trailing empty fields are kept
    # (JS parity -- Ruby's `String#split(str, -1)` already matches this,
    # and (unlike a Regexp) a String separator is matched literally).
    # An omitted or `undefined` separator yields `[s]`; any other one is
    # ToString'd (`null` splits on "null"). An omitted or `undefined` limit
    # is unbounded; any other one is ToUint32'd (`null` is 0).
    def split(recv, sep = OMITTED, limit = OMITTED)
      s = (recv.is_a?(Array) || recv.is_a?(Hash)) ? '' : string(recv)
      parts =
        if omitted?(sep)
          [s]
        else
          sep_s = js_string(sep)
          if sep_s.empty?
            s.chars
          elsif s.empty?
            ['']
          else
            s.split(sep_s, -1)
          end
        end
      parts = parts[0, to_uint32(limit)] unless omitted?(limit)
      parts
    end

    # `String.prototype.startsWith(prefix, position?)`.
    # An omitted or `undefined` position is 0; `null` is 0 too.
    def starts_with(recv, prefix, position = OMITTED)
      s = string(recv)
      p = js_string(prefix)
      # `position` counts UTF-16 code units, like JS (#3613).
      unless omitted?(position)
        units = utf16_units(s)
        return utf16_has_at?(units, utf16_units(p), clamp_index(to_integer_or_infinity(position), units.length))
      end
      s.start_with?(p)
    end

    # `String.prototype.endsWith(suffix, endPosition?)`.
    # An omitted or `undefined` endPosition is the length; `null` is 0.
    def ends_with(recv, suffix, end_position = OMITTED)
      s = string(recv)
      x = js_string(suffix)
      # `endPosition` counts UTF-16 code units, like JS (#3613).
      unless omitted?(end_position)
        units = utf16_units(s)
        needle = utf16_units(x)
        return utf16_has_at?(units, needle, clamp_index(to_integer_or_infinity(end_position), units.length) - needle.length)
      end
      s.end_with?(x)
    end

    # `String.prototype.replace(pattern, replacement)` -- string-pattern
    # form only, replacing the FIRST occurrence. The pattern is literal (no
    # regex metacharacters); the replacement expands the `$` patterns JS does.
    def replace(recv, pattern, replacement)
      s = string(recv)
      o = js_string(pattern)
      n = js_string(replacement)
      idx = s.index(o)
      return s if idx.nil?

      stop = idx + o.length
      s[0...idx] + expand_replacement(s, idx, stop, n) + s[stop..]
    end

    # `String.prototype.replaceAll(pattern, replacement)` -- string-pattern
    # form only (#2182), replacing EVERY occurrence (the all-occurrences
    # sibling of `replace` above). Deliberately NOT `String#gsub` on the
    # receiver: Ruby reads `\1` / `\&` in a replacement string even for a
    # literal pattern, which JS does not. An empty pattern matches at every
    # boundary, including before the first and after the last character
    # (`"abc".replaceAll("", "X")` -> "XaXbXcX"), matching JS.
    def replace_all(recv, pattern, replacement)
      s = string(recv)
      o = js_string(pattern)
      n = js_string(replacement)

      # `+''` (not the frozen `''` literal under frozen_string_literal)
      # so `<<` can append in place instead of `+=` reallocating a new
      # string each iteration (quadratic for long inputs / many matches).
      out = +''
      copied = 0
      from = 0
      while from <= s.length
        idx = s.index(o, from)
        break if idx.nil?

        stop = idx + o.length
        out << s[copied...idx] << expand_replacement(s, idx, stop, n)
        copied = stop
        from = o.empty? ? stop + 1 : stop
      end
      out << s[copied..]
    end

    # JS GetSubstitution for a string pattern that matched `s[start...stop]`:
    # `$$`, `$&`, `` $` `` and `$'` expand. A string pattern has no captures,
    # so `$1` and `$<name>` stay literal. The block form of `gsub` inserts its
    # result as is.
    def expand_replacement(s, start, stop, replacement)
      replacement.gsub(/\$([$&`'])/) do
        case Regexp.last_match(1)
        when '$' then '$'
        when '&' then s[start...stop]
        when '`' then s[0...start]
        else s[stop..]
        end
      end
    end
    private :expand_replacement

    # `queryHref(base, { ... })` (#2042) -- build "base?k=v&..." from a flat
    # list of (guard, key, value) triples. A pair is included iff its guard
    # is truthy AND its value is a non-empty string. A value may instead be
    # an Array, which APPENDS one pair per non-empty member. Repeating a key
    # overwrites the value at its first position (`URLSearchParams.set`
    # semantics); array members always append (`.append` semantics).
    def query(base, *triples)
      b = base.nil? ? '' : string(base)
      pairs = []
      pos = {}
      i = 0
      while i + 2 < triples.length
        guard, key, val = triples[i], triples[i + 1], triples[i + 2]
        i += 3
        next unless truthy?(guard)

        k = key.nil? ? '' : string(key)
        if val.is_a?(Array)
          val.each do |m|
            sm = string(m)
            pairs << [k, sm] unless sm.empty?
          end
          next
        end
        v = val.nil? ? '' : string(val)
        next if v.empty?

        if pos.key?(k)
          pairs[pos[k]][1] = v
        else
          pos[k] = pairs.length
          pairs << [k, v]
        end
      end
      return b if pairs.empty?

      "#{b}?#{pairs.map { |pk, pv| "#{form_escape(pk)}=#{form_escape(pv)}" }.join('&')}"
    end

    # `String.prototype.repeat(n)` -- a count <= 0 degrades to '' rather
    # than raising (JS throws RangeError for negative counts; SSR
    # templates degrade instead of dying mid-render).
    def repeat(recv, count = OMITTED)
      s = string(recv)
      n = to_integer_or_infinity(count)
      n.positive? ? s * n : ''
    end

    # `String.prototype.padStart` / `padEnd`. An omitted or `undefined` pad
    # string is a space; any other one is ToString'd (`null` pads with
    # "null").
    def pad_start(recv, target = OMITTED, pad_str = OMITTED)
      pad_string(string(recv), target, pad_str, true)
    end

    def pad_end(recv, target = OMITTED, pad_str = OMITTED)
      pad_string(string(recv), target, pad_str, false)
    end

    # `Array.prototype.sort(cmp)` / `.toSorted(cmp)` -- fixed comparator
    # catalogue (legacy, pre-#2018 path; `sort_eval` below handles arbitrary
    # comparator bodies). `opts[:keys]` is a priority-ordered list of
    # `{ key_kind:, key:, compare_type:, direction: }`. Stable (ties break
    # on original index) and non-mutating.
    def sort(recv, opts = {})
      return [] unless recv.is_a?(Array)

      spec = (opts[:keys] || []).map do |k|
        {
          key_kind: k[:key_kind] || 'self',
          key: k[:key] || '',
          compare_type: k[:compare_type] || 'numeric',
          direction: k[:direction] || 'asc',
        }
      end
      return recv.dup if spec.empty?

      # JS moves every `undefined` element to the end without handing it to
      # the comparator.
      defined, tail = recv.partition { |item| !BarefootJS.undefined?(item) }
      decorated = defined.each_with_index.map do |item, idx|
        keys = spec.map { |sp| sp[:key_kind] == 'field' ? field_value(item, sp[:key]) : item }
        [keys, item, idx]
      end

      sorted = decorated.sort do |x, y|
        result = 0
        spec.each_index do |i|
          c = compare_sort_key(x[0][i], y[0][i], spec[i][:compare_type])
          next if c.zero?

          result = spec[i][:direction] == 'desc' ? -c : c
          break
        end
        result.zero? ? (x[2] <=> y[2]) : result
      end

      sorted.map { |pair| pair[1] } + tail
    end

    # Fold an array into a scalar via the arithmetic-fold catalogue
    # (legacy, pre-#2018 path; `reduce_eval` below handles arbitrary
    # reducer bodies). `opts`: `{ op: '+'|'*', key_kind:, key:,
    # type: 'numeric'|'string', init:, direction: 'left'|'right' }`.
    def reduce(recv, opts = {})
      op = opts[:op] || '+'
      key_kind = opts[:key_kind] || 'self'
      key = opts[:key] || ''
      type = opts[:type] || 'numeric'
      direction = opts[:direction] || 'left'

      items = recv.is_a?(Array) ? recv.dup : []
      items.reverse! if direction == 'right'
      project = lambda { |item| key_kind == 'field' ? field_value(item, key) : item }

      if type == 'string'
        acc = opts[:init].nil? ? '' : string(opts[:init])
        items.each { |item| acc += string(project.call(item)) }
        return acc
      end

      # `init` rides through the adapter as whatever literal the template
      # emits -- often a numeric-looking String (JSON-decoded, not a Ruby
      # numeric literal) -- so route it through the same numeric coercion
      # as every per-element projection rather than trusting its Ruby class.
      acc = opts[:init].nil? ? 0 : numeric_or_zero(opts[:init])
      items.each do |item|
        n = numeric_or_zero(project.call(item))
        acc = op == '*' ? acc * n : acc + n
      end
      acc
    end

    # -----------------------------------------------------------------
    # Evaluator-driven sort / reduce / higher-order predicates (#2018):
    # the comparator / reducer / predicate body rides as a serialized-
    # ParsedExpr JSON string and is evaluated per element, delegating to
    # the shared BarefootJS::Evaluator. `find_eval` / `find_index_eval`
    # take a `forward` flag (false -> findLast / findLastIndex).
    # -----------------------------------------------------------------

    def sort_eval(recv, cmp_json, param_a, param_b, base_env = {})
      Evaluator.sort_by_json(recv, cmp_json, param_a, param_b, base_env)
    end

    def reduce_eval(recv, body_json, acc_name, item_name, init, direction = 'left', base_env = {})
      Evaluator.fold_json(recv, body_json, acc_name, item_name, init, direction, base_env)
    end

    def filter_eval(recv, pred_json, param, base_env = {})
      Evaluator.filter_json(recv, pred_json, param, base_env)
    end

    def every_eval(recv, pred_json, param, base_env = {})
      Evaluator.every_json(recv, pred_json, param, base_env)
    end

    def some_eval(recv, pred_json, param, base_env = {})
      Evaluator.some_json(recv, pred_json, param, base_env)
    end

    def find_eval(recv, pred_json, param, forward = true, base_env = {})
      Evaluator.find_json(recv, pred_json, param, forward, base_env)
    end

    def find_index_eval(recv, pred_json, param, forward = true, base_env = {})
      Evaluator.find_index_json(recv, pred_json, param, forward, base_env)
    end

    def flat_map_eval(recv, proj_json, param, base_env = {})
      Evaluator.flat_map_json(recv, proj_json, param, base_env)
    end

    def map_eval(recv, proj_json, param, base_env = {})
      Evaluator.map_json(recv, proj_json, param, base_env)
    end

    # -----------------------------------------------------------------
    # JSX intrinsic-element spread (#1407)
    # -----------------------------------------------------------------
    #
    # Mirrors the JS `spreadAttrs` runtime and the Go/Perl adapters'
    # spread helpers so SSR output stays byte-equal across adapters.
    # Generated ERB templates invoke this as `<%= bf.spread_attrs(bag) %>`.
    #
    # Skip rules: nil/false values, event handlers (`on[A-Z]...`), and
    # `children`. `ref` is intentionally NOT filtered (matches the JS
    # reference). Key remap: className -> class, htmlFor -> for; SVG
    # camelCase attrs preserved; other camelCase keys lowered to
    # kebab-case. `style` routes through `style_to_css`. Output is
    # deterministic: keys are sorted alphabetically before emission.
    #
    # Unlike the Perl/Go ports, no boolean-sentinel detection is needed --
    # Ruby's `true`/`false` are real booleans, distinct from `0`/`1`, so a
    # bag value's Ruby class alone tells JS-boolean from JS-number.
    def spread_attrs(bag)
      return '' unless bag.is_a?(Hash)

      parts = []
      bag.keys.sort_by(&:to_s).each do |key|
        key_s = key.to_s
        if key_s.length > 2 && key_s.start_with?('on')
          c = key_s[2]
          next if c.upcase == c
        end
        next if key_s == 'children'

        # Caller keys must form one attribute name: one that could end the
        # attribute or start another is dropped.
        name = to_attr_name(key_s)
        next unless safe_attr_name?(name)

        val = bag[key]
        next if BarefootJS.nullish?(val)

        if val.is_a?(TrueClass) || val.is_a?(FalseClass)
          next unless val

          parts << name
          next
        end

        if key_s == 'style'
          css = style_to_css(val)
          next if css.nil? || css.empty?

          parts << %(style="#{html_escape(css)}")
          next
        end

        parts << %(#{name}="#{html_escape(string(val))}")
      end
      return '' if parts.empty?

      # Mark the result raw so the calling template's plain `<%=` doesn't
      # need a second escape pass (the backend decides how "raw" is
      # represented for its engine; ERB's own emit has no auto-escape, so
      # BarefootJS::Backend::Erb's `mark_raw` is the identity function).
      backend.mark_raw(parts.join(' '))
    end

    private

    # JS ToNumber for a helper argument: `Evaluator.to_number`, with a value
    # outside its subset (an array or object) reading NaN instead of raising
    # mid-render.
    def js_number(value)
      Evaluator.to_number(value)
    rescue Evaluator::EvalUnsupported
      Float::NAN
    end

    # JS ToString for a helper argument (a needle, a separator, a pattern):
    # `Evaluator.to_string`, which spells `null` / `undefined` as JS does.
    def js_string(value)
      Evaluator.to_string(value)
    rescue Evaluator::EvalUnsupported
      string(value)
    end

    # Whether an optional argument takes its JS default: omitted or
    # `undefined`, never `null` (JS coerces an explicit `null` like any
    # other value: `[1, 2].slice(0, null)` is `[]`).
    def omitted?(value)
      OMITTED.equal?(value) || BarefootJS.undefined?(value)
    end

    # `value` as `JSON.stringify` sees it: a member holding `undefined` is
    # dropped, an `undefined` element is `null`, and a non-finite number
    # (`NaN`, `Infinity`, `-Infinity`) is `null`, at any depth. A host's
    # `encode_json` never receives `UNDEF` or a float JSON cannot spell
    # (Ruby's `JSON.generate` raises on one, which would abort the render).
    def json_ready(value)
      case value
      when Hash then value.each_with_object({}) { |(k, v), out| out[k] = json_ready(v) unless BarefootJS.undefined?(v) }
      when Array then value.map { |v| BarefootJS.undefined?(v) ? nil : json_ready(v) }
      when Float then value.finite? ? value : nil
      else value
      end
    end

    def finite_number?(n)
      !(n.respond_to?(:nan?) && n.nan?) && !(n.respond_to?(:infinite?) && n.infinite?)
    end

    def nan_number?(n)
      n.respond_to?(:nan?) && n.nan?
    end

    def html_escape(s)
      s.gsub('&', '&amp;').gsub('<', '&lt;').gsub('>', '&gt;').gsub('"', '&#34;').gsub("'", '&#39;')
    end

    SVG_CAMEL_CASE_ATTRS = Set.new(%w[
                                      allowReorder attributeName attributeType autoReverse
                                      baseFrequency baseProfile calcMode clipPathUnits
                                      contentScriptType contentStyleType diffuseConstant edgeMode
                                      externalResourcesRequired filterRes filterUnits glyphRef
                                      gradientTransform gradientUnits kernelMatrix kernelUnitLength
                                      keyPoints keySplines keyTimes lengthAdjust limitingConeAngle
                                      markerHeight markerUnits markerWidth maskContentUnits
                                      maskUnits numOctaves pathLength patternContentUnits
                                      patternTransform patternUnits pointsAtX pointsAtY pointsAtZ
                                      preserveAlpha preserveAspectRatio primitiveUnits refX refY
                                      repeatCount repeatDur requiredExtensions requiredFeatures
                                      specularConstant specularExponent spreadMethod startOffset
                                      stdDeviation stitchTiles surfaceScale systemLanguage
                                      tableValues targetX targetY textLength viewBox viewTarget
                                      xChannelSelector yChannelSelector zoomAndPan
                                    ]).freeze
    private_constant :SVG_CAMEL_CASE_ATTRS

    # JS whitespace (`\s`, U+0085 excluded) and the delimiters that end or
    # split an attribute name.
    UNSAFE_ATTR_NAME_CHARS = /[\x09-\x0D\x20\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF"'<>\/=]/
    private_constant :UNSAFE_ATTR_NAME_CHARS

    # The regexp is UTF-8, so a name in another encoding is matched as a UTF-8
    # copy; a name that has no UTF-8 form is not one safe attribute name.
    def safe_attr_name?(name)
      utf8 = name.encode(Encoding::UTF_8)
      !utf8.empty? && !UNSAFE_ATTR_NAME_CHARS.match?(utf8)
    rescue EncodingError
      false
    end

    def to_attr_name(key)
      return 'class' if key == 'className'
      return 'for' if key == 'htmlFor'
      return key if SVG_CAMEL_CASE_ATTRS.include?(key)

      # camelCase -> kebab-case, with a leading '-' for an initial uppercase
      # letter (JS-reference parity, even though that case produces an
      # HTML-invalid attribute name -- same documented behaviour as the
      # Go/Perl adapters' `toAttrName`).
      key.gsub(/([A-Z])/) { "-#{Regexp.last_match(1).downcase}" }
    end

    # A character Hono's `isValidStylePropertyName` rejects.
    UNSAFE_STYLE_NAME_CHARS = %r{[\x00-\x20"'():;\\/\[\]{}\u007F-\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF]}
    private_constant :UNSAFE_STYLE_NAME_CHARS

    # A name with no UTF-8 form is not a property name.
    def valid_style_name?(name)
      utf8 = name.encode(Encoding::UTF_8)
      !utf8.empty? && !UNSAFE_STYLE_NAME_CHARS.match?(utf8)
    rescue EncodingError
      false
    end
    private :valid_style_name?

    def style_to_css(value)
      return nil if BarefootJS.nullish?(value)
      unless value.is_a?(Hash)
        s = string(value)
        return s.empty? ? nil : s
      end
      parts = value.keys.sort_by(&:to_s).filter_map do |key|
        v = value[key]
        next if BarefootJS.nullish?(v)

        prop = key.to_s.gsub(/([A-Z])/) { "-#{Regexp.last_match(1).downcase}" }
        text = style_value_text(prop, v)
        # A Hash is data: a declaration Hono would leave out is left out.
        "#{prop}:#{text}" if valid_style_name?(prop) && !has_unsafe_style_value?(text)
      end
      parts.empty? ? nil : parts.join(';')
    end

    # application/x-www-form-urlencoded serialisation, matching the
    # browser's URLSearchParams (which the SSR query render must equal):
    # keep ASCII alphanumerics and `* - . _`; encode every other byte as
    # `%XX` (upper hex); space -> `+`. Non-ASCII is encoded byte-wise over
    # its UTF-8 bytes.
    def form_escape(s)
      bytes = (s || '').to_s.encode('UTF-8').b
      escaped = bytes.gsub(/[^A-Za-z0-9*\-._ ]/n) { |c| format('%%%02X', c.ord) }
      escaped.tr(' ', '+')
    end

    # A row field's value: JS `item.key`, `undefined` when the row has no
    # such field (or is no object).
    def field_value(item, key)
      return UNDEF unless item.is_a?(Hash)

      k = field_key(key)
      item.key?(k) ? item[k] : UNDEF
    end

    def field_key(key)
      key.is_a?(Symbol) ? key : key.to_s.to_sym
    end

    def numeric_like?(v)
      return true if v.is_a?(Numeric)

      v.is_a?(String) && v.strip =~ NUMERIC_STRING_RE
    end

    def numeric_value(v)
      return 0 if BarefootJS.nullish?(v)
      return v if v.is_a?(Numeric)
      return Float(v.strip) if v.is_a?(String) && v.strip =~ NUMERIC_STRING_RE

      0
    end

    def numeric_or_zero(v)
      numeric_like?(v) ? numeric_value(v) : 0
    end

    # ToIntegerOrInfinity-ish coercion for a dynamic `.flat(depth)` argument
    # (#2094), returning an int in `flat`'s own contract (`-1` = unbounded,
    # `>= 0` = that many levels). Mirrors Go's `coerceFlatDepth`.
    def coerce_flat_depth(depth)
      f = flat_depth_to_float(depth)
      return 0 if f.nil? || f.nan?
      return -1 if f.infinite? == 1
      return 0 if f.infinite? == -1

      trunc = f.truncate
      return 0 if trunc.negative?
      # A huge finite depth behaves identically to "flatten fully" in
      # practice -- capping it here avoids an absurd countdown without
      # needing a second sentinel (mirrors Go's `coerceFlatDepth`).
      return -1 if trunc > 1_000_000

      trunc
    end

    # ToNumber-ish coercion feeding `coerce_flat_depth`, mirroring JS across
    # the value shapes a dynamic `.flat(depth)` argument can carry: nil ->
    # not coercible (signalled as `nil`, treated as NaN by the caller);
    # Numeric -> its float value; bool -> 1/0; a numeric string -> its
    # value, INCLUDING the "Infinity"/"-Infinity" spellings (unlike Go's
    # `strconv.ParseFloat`, Ruby's own `Float()` does not parse those, so
    # they are special-cased here first); any other string -> not coercible.
    def flat_depth_to_float(v)
      return nil if v.nil?
      return v.to_f if v.is_a?(Numeric)
      return v ? 1.0 : 0.0 if v.is_a?(TrueClass) || v.is_a?(FalseClass)
      return nil unless v.is_a?(String)

      s = v.strip
      return 0.0 if s.empty?
      return Float::INFINITY if s == 'Infinity' || s == '+Infinity'
      return -Float::INFINITY if s == '-Infinity'
      return Float(s) if s =~ NUMERIC_STRING_RE

      nil
    end

    # Compare two projected sort keys, ascending orientation (-1/0/1); the
    # caller negates for 'desc'. 'auto' compares numerically when both keys
    # look like numbers, else lexically.
    def compare_sort_key(av, bv, compare_type)
      case compare_type
      when 'string'
        string(av) <=> string(bv)
      when 'auto'
        if numeric_like?(av) && numeric_like?(bv)
          numeric_value(av) <=> numeric_value(bv)
        else
          string(av) <=> string(bv)
        end
      else
        # `a - b` over an `undefined` key is NaN, which the sort reads as
        # "equal".
        return 0 if BarefootJS.undefined?(av) || BarefootJS.undefined?(bv)

        numeric_value(av) <=> numeric_value(bv)
      end
    end

    def array_index_of(recv, elem, reverse)
      return -1 unless recv.is_a?(Array)

      indices = reverse ? (recv.length - 1).downto(0).to_a : (0...recv.length).to_a
      indices.each do |i|
        item = recv[i]
        # Strict equality tells the nils apart: `null` matches only `null`,
        # `undefined` only `undefined`.
        if BarefootJS.nullish?(item) || BarefootJS.nullish?(elem)
          return i if item.equal?(elem)

          next
        end
        return i if item == elem
      end
      -1
    end

    # `s` as JS sees it: an Array of UTF-16 code units. JS string positions
    # (`indexOf`, `at`, `startsWith`'s position, ...) count these, so an
    # astral character such as '😀' is two units (#3613).
    def utf16_units(s)
      s.to_s.encode('UTF-16LE', invalid: :replace, undef: :replace).unpack('v*')
    end

    MAX_SAFE_INDEX = 2**53

    # JS `ToIntegerOrInfinity` for a string position or index (#3613): NaN
    # -> 0, truncation toward zero, and +/-Infinity clamped to +/-2**53 so
    # the caller's range check treats it as out of range instead of
    # `Float#to_i` raising FloatDomainError.
    def to_integer_or_infinity(value)
      n = js_number(value)
      return 0 if n.respond_to?(:nan?) && n.nan?
      return MAX_SAFE_INDEX if n >= MAX_SAFE_INDEX
      return -MAX_SAFE_INDEX if n <= -MAX_SAFE_INDEX

      n.to_i
    end

    def utf16_has_at?(hay, needle, at)
      return false if at.negative? || at + needle.length > hay.length

      hay[at, needle.length] == needle
    end

    def utf16_index_of(recv, elem, reverse)
      hay = utf16_units(recv)
      needle = utf16_units(js_string(elem))
      last = hay.length - needle.length
      indices = reverse ? last.downto(0) : 0.upto(last)
      indices.each { |i| return i if utf16_has_at?(hay, needle, i) }
      -1
    end

    def utf16_at(recv, i)
      units = utf16_units(recv)
      idx = relative_index(i, units.length)
      return UNDEF if idx.nil?

      u = units[idx]
      (0xD800..0xDFFF).cover?(u) ? "\uFFFD" : [u].pack('U')
    end

    # `Array.prototype.at`'s index: ToIntegerOrInfinity, counted from the
    # end when negative; nil when it falls outside `[0, length)`.
    def relative_index(value, length)
      idx = to_integer_or_infinity(value)
      idx += length if idx.negative?
      idx >= 0 && idx < length ? idx : nil
    end

    # A `slice` bound: counted from the end when negative, clamped to
    # `[0, length]`.
    def clamp_relative(idx, length)
      idx += length if idx.negative?
      clamp_index(idx, length)
    end

    # JS `ToUint32` (`split`'s limit): NaN and the infinities are 0.
    def to_uint32(value)
      n = js_number(value).to_f
      return 0 if n.nan? || n.infinite?

      n.truncate % (2**32)
    end

    def clamp_index(n, len)
      n = 0 if n.negative?
      n = len if n > len
      n
    end

    def pad_string(s, target, pad_str, at_start)
      pad_str = omitted?(pad_str) ? ' ' : js_string(pad_str)
      return s if pad_str.empty?

      len = s.length
      t = to_integer_or_infinity(target)
      return s if len >= t

      need = t - len
      fill = (pad_str * ((need / pad_str.length) + 1))[0, need]
      at_start ? fill + s : s + fill
    end
  end
end
