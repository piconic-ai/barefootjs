# frozen_string_literal: true

require 'json'
require 'barefoot_js/undefined'

module BarefootJS
  # Lightweight evaluator for the pure `ParsedExpr` subset, scoped to
  # higher-order callback bodies (reduce / sort / map / filter / find
  # `(...) => expr`) -- issue #2018. Templates cannot carry a lambda in
  # expression position, which is why the adapters historically special-cased
  # these callbacks into fixed shapes (bf.sort's comparator catalogue,
  # bf.reduce's +/* fold). Instead, the callback BODY rides as a pure
  # `ParsedExpr` subtree (the structured IR the compiler already produces) and
  # is evaluated here against an environment (`{acc, item, ...captured free
  # vars}`).
  #
  # Ruby port of BarefootJS::Evaluator (Perl), sharing the same contract as
  # the Go evaluator (bf.go). The accepted subset and its semantics are
  # documented in spec/compiler.md ("ParsedExpr Evaluator Semantics") and
  # pinned isomorphically by the cross-language golden vectors
  # (packages/adapter-tests/vectors/eval-vectors.json). The literal
  # JS reference implementation is eval-reference.ts -- this port follows it
  # node-for-node, including its refusal behaviour (EvalUnsupported), which
  # is a closer contract match than the Perl port's silent-nil shortcuts
  # (Perl blurs strings/numbers and can't cheaply enforce every refusal;
  # Ruby's real type distinctions make strict refusal free).
  #
  # Value domain: JSON-shaped Ruby data with SYMBOL hash keys throughout
  # (object literals, environments, member/index results). AST nodes
  # (ParsedExpr, decoded from JSON) also use symbol keys -- `node[:kind]`,
  # `node[:left]`, etc. String KEYS from the AST that name environment
  # bindings or object fields (identifier names, `member.property`,
  # `object-literal` property keys) are plain Ruby Strings coming out of the
  # parser; they are converted to Symbols at the point they touch a
  # SYMBOL-keyed Hash (env or object value).
  #
  # JS `undefined` is `BarefootJS::UNDEF` (barefoot_js/undefined.rb); host
  # `nil` is JS `null`. A missing field, an out-of-range or non-canonical
  # index, the unbound `undefined` identifier, an omitted builtin argument
  # and a `find` with no result read as `UNDEF` (spec/js-undefined-value.md,
  # section 2).
  module Evaluator
    # Thrown when a node/operator/builtin/identifier is outside the subset.
    class EvalUnsupported < StandardError; end

    module_function

    # evaluate(node, env) -> a Ruby value (Integer/Float, String, true/false,
    # nil, Array, Hash-with-symbol-keys) per the ParsedExpr AST node kind.
    def evaluate(node, env)
      return nil unless node.is_a?(Hash)
      kind = node[:kind]

      case kind
      when 'literal'
        node[:value]
      when 'identifier'
        name = node[:name]
        key = name.to_sym
        unless env.key?(key)
          # The unshadowed `undefined` identifier is the constant.
          return UNDEF if name == 'undefined'

          raise EvalUnsupported, "unbound identifier '#{name}'"
        end
        env[key]
      when 'binary'
        binary(node[:op], evaluate(node[:left], env), evaluate(node[:right], env))
      when 'unary'
        unary(node[:op], evaluate(node[:argument], env))
      when 'logical'
        op = node[:op]
        left = evaluate(node[:left], env)
        case op
        when '&&' then truthy?(left) ? evaluate(node[:right], env) : left
        when '||' then truthy?(left) ? left : evaluate(node[:right], env)
        else BarefootJS.nullish?(left) ? evaluate(node[:right], env) : left # '??' coalesces both nils
        end
      when 'conditional'
        truthy?(evaluate(node[:test], env)) ? evaluate(node[:consequent], env) : evaluate(node[:alternate], env)
      when 'member'
        read_property(evaluate(node[:object], env), node[:property])
      when 'index-access'
        read_index(evaluate(node[:object], env), evaluate(node[:index], env))
      when 'call'
        # A nested `.map(cb)` / `.filter(cb)` callback call (#2094):
        # syntactically a `call` whose callee is `<recv>.map`/`<recv>.filter`
        # and whose first argument is an `arrow` node -- the same shape
        # `asCallbackMethodCall` recognizes at compile time, and the shape
        # the `eval-vectors.json` golden corpus itself carries. Checked
        # BEFORE the builtin-name check below, since `<recv>.map` would
        # otherwise resolve to a non-builtin member callee and raise.
        method, object_node, arrow_node = array_callback_call(node)
        if method
          array_callback(method, object_node, arrow_node, env)
        else
          name = builtin_name(node[:callee])
          raise EvalUnsupported, 'only built-in calls (Math.*, String/Number/Boolean) are in the subset' if name.nil?
          args = (node[:args] || []).map { |a| evaluate(a, env) }
          call_builtin(name, args)
        end
      when 'template-literal'
        out = +''
        (node[:parts] || []).each do |p|
          out << if p[:type] == 'string'
                   (p[:value] || '')
                 else
                   to_string(evaluate(p[:expr], env))
                 end
        end
        out
      when 'array-literal'
        (node[:elements] || []).map { |e| evaluate(e, env) }
      when 'object-literal'
        # Each entry carries its own `kind` ('prop' | 'spread', #2696 Step
        # 2) -- the same encoding the Go/Perl/Python evaluators and the raw
        # ParsedExpr shape the eval-vectors.json golden corpus carry. A
        # 'spread' evaluates its `expr` and shallow-merges the result's own
        # keys (a non-Hash result -- including a null/undefined JS spread
        # source -- is a no-op). Every hash this evaluator builds uses
        # SYMBOL keys (`read_property` below always looks up `key.to_sym`),
        # so a spread's keys are symbolized on merge for the same reason a
        # `prop` key already is, regardless of whether the spread source's
        # own keys started out as symbols or strings. Later entries win on
        # a shared key, in source order, matching JS object-spread exactly.
        out = {}
        (node[:properties] || []).each do |prop|
          if (prop[:kind] || '') == 'spread'
            spread = evaluate(prop[:expr], env)
            spread.each { |k, v| out[k.to_sym] = v } if spread.is_a?(Hash)
            next
          end
          out[prop[:key].to_sym] = evaluate(prop[:value], env)
        end
        out
      when 'array-method'
        args = node[:args] || []
        if node[:method] == 'includes' && args.length == 1
          # `.includes(x)` (#2075) -- the one `array-method` in the
          # evaluator subset, shared between `Array.prototype.includes`
          # (SameValueZero membership) and `String.prototype.includes`
          # (substring search), matching the receiver-type dispatch the SSR
          # template lowering does at runtime (`bf.includes`). Mirrors the
          # JS reference's `includes()` (eval-reference.ts).
          includes_value(evaluate(node[:object], env), evaluate(args[0], env))
        elsif node[:method] == 'join' && args.length <= 1
          # `.join(sep?)` (#2094) -- a nested `.flatMap(p => p.tags.map(...))
          # .join(...)` projection composes a `.join` on top of a nested
          # `.map`, so it must be executable in the same evaluator subset as
          # `.includes`. An omitted or `undefined` separator is "," (JS), a
          # `null` one is ToString'd ("null"); a nil element joins as "" (not
          # the string "null" / "undefined"). Mirrors Go's `evalJoin`.
          sep_value = args.empty? ? UNDEF : evaluate(args[0], env)
          sep = BarefootJS.undefined?(sep_value) ? ',' : to_string(sep_value)
          array_join(evaluate(node[:object], env), sep)
        else
          # Every other array/string method (`slice`, `flat`, ...) is
          # outside the subset; a callback body containing one is refused
          # upstream (BF101) and should never reach here, but the evaluator
          # refuses explicitly rather than falling through silently,
          # matching the JS reference.
          raise EvalUnsupported, "array-method '#{node[:method]}' is not in the evaluator subset"
        end
      else
        raise EvalUnsupported, "node kind '#{kind}' is not in the evaluator subset"
      end
    end

    # eval_json(json, env): decode a ParsedExpr JSON string and evaluate it.
    # `env` is a plain Ruby Hash with symbol keys (caller's responsibility,
    # matching the SYMBOL-keys-throughout value convention).
    def eval_json(json, env)
      evaluate(JSON.parse(json, symbolize_names: true), env)
    end

    # ---------------------------------------------------------------------
    # JS coercion primitives (ToNumber / ToString / ToBoolean).
    # ---------------------------------------------------------------------

    def to_number(v)
      return 0 if BarefootJS.null?(v)
      return Float::NAN if BarefootJS.undefined?(v)
      return v ? 1 : 0 if v.is_a?(TrueClass) || v.is_a?(FalseClass)
      return v if v.is_a?(Numeric)
      if v.is_a?(String)
        t = v.strip
        return 0 if t.empty?
        return parse_numeric_string(t)
      end
      raise EvalUnsupported, "cannot coerce #{v.class} to number"
    end

    def to_string(v)
      return v if v.is_a?(String)
      return number_to_string(v) if v.is_a?(Numeric)
      return v ? 'true' : 'false' if v.is_a?(TrueClass) || v.is_a?(FalseClass)
      return 'null' if BarefootJS.null?(v)
      return 'undefined' if BarefootJS.undefined?(v)
      # Array.prototype.toString is join(","): a nil element (`null` or
      # `undefined`) prints as "", and a nested array flattens through its
      # own join. A plain object prints as "[object Object]".
      return v.map { |el| BarefootJS.nullish?(el) ? '' : to_string(el) }.join(',') if v.is_a?(Array)
      return '[object Object]' if v.is_a?(Hash)

      raise EvalUnsupported, "cannot coerce #{v.class} to string"
    end

    def truthy?(v)
      # `UNDEF` is truthy under Ruby's own `if`: this is the JS test.
      return false if BarefootJS.nullish?(v) || v.is_a?(FalseClass)
      return true if v.is_a?(TrueClass)
      if v.is_a?(Numeric)
        f = v.to_f
        return false if f.nan? || f.zero?
        return true
      end
      return v != '' if v.is_a?(String)
      true # arrays / objects are always truthy in JS
    end

    # ---------------------------------------------------------------------
    # Number <-> String helpers
    # ---------------------------------------------------------------------

    # JS's NonDecimalIntegerLiteral: an unsigned `0x` / `0o` / `0b` integer.
    RADIX_STRING_RES = { 16 => /\A0[xX][0-9a-fA-F]+\z/, 8 => /\A0[oO][0-7]+\z/, 2 => /\A0[bB][01]+\z/ }.freeze
    NUMERIC_STRING_RE = /\A[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?\z/

    def parse_numeric_string(t)
      return Float::INFINITY if t == 'Infinity' || t == '+Infinity'
      return -Float::INFINITY if t == '-Infinity'
      # JS rounds the mathematical value once to the nearest double, ties to
      # even (#3824 step 3); Ruby's exact Integer#to_f does the same, and a
      # value past the largest double is Infinity.
      RADIX_STRING_RES.each { |base, re| return Integer(t, base).to_f if t =~ re }

      if t =~ NUMERIC_STRING_RE
        # Ruby's Float() rejects a trailing decimal point ("5.", "5.e3"),
        # while JS's Number() accepts it (treating the fractional part as
        # empty). Strip a "." that isn't followed by a digit before
        # converting, so the accepted grammar stays identical to JS but the
        # conversion itself never raises.
        normalized = t.sub(/\.(?=\z|[eE])/, '')
        begin
          return Float(normalized)
        rescue ArgumentError, TypeError
          return Float::NAN
        end
      end

      Float::NAN
    end
    private_class_method :parse_numeric_string

    # JS Number#toString. Integral finite values below 2**53 (however they
    # arrived -- Integer or an integral Float) render exactly, without a
    # decimal point ("1.0" -> "1"); non-finite values use the JS spellings
    # ("NaN" / "Infinity" / "-Infinity"), which Ruby's own Float#to_s does
    # not use. Everything else takes Ruby's shortest-round-trip Float#to_s
    # digits (the same digits V8 picks) re-spelled with ECMA-262's notation
    # rules: decimal within [1e-6, 1e21), otherwise an unpadded lower-case
    # exponent (`1.23456789e-7`, `1.23456789e+21`) -- Ruby switches to an
    # exponent below 1e-4 and pads it (`1.23456789e-06`) (#3380).
    def number_to_string(n)
      f = n.to_f
      return 'NaN' if f.nan?
      return f.negative? ? '-Infinity' : 'Infinity' if f.infinite?
      return '0' if f.zero?
      return n.to_i.to_s if f == f.to_i && f.abs < 2**53

      js_notation(f.to_s)
    end

    # Re-spell a shortest round-trip decimal (`[-]d[.ddd][e[+-]x]`) with the
    # ECMA-262 Number::toString notation rules: `digits` holds the
    # significant digits, `point` where the decimal point falls in them.
    def js_notation(shortest)
      sign = shortest.start_with?('-') ? '-' : ''
      mantissa, exp = shortest.delete_prefix('-').downcase.split('e', 2)
      int_part, frac_part = mantissa.split('.', 2)
      raw = int_part + (frac_part || '')
      point = int_part.length + (exp ? exp.to_i : 0)
      digits = raw.sub(/\A0+/, '')
      point -= raw.length - digits.length
      digits = digits.sub(/0+\z/, '')
      digits = '0' if digits.empty?
      k = digits.length
      out =
        if k <= point && point <= 21
          digits + ('0' * (point - k))
        elsif point.positive? && point <= 21
          "#{digits[0, point]}.#{digits[point..]}"
        elsif point > -6 && point <= 0
          "0.#{'0' * -point}#{digits}"
        else
          e = point - 1
          "#{digits[0]}#{k > 1 ? ".#{digits[1..]}" : ''}e#{e >= 0 ? '+' : '-'}#{e.abs}"
        end
      sign + out
    end
    private_class_method :js_notation

    # ---------------------------------------------------------------------
    # Operators
    # ---------------------------------------------------------------------

    # JS `/`: both operands through `to_number` (JS `Number()`), then IEEE
    # Float division, which already gives JS's division-by-zero results
    # (`1 / 0` -> Infinity, `1 / -0` -> -Infinity, `0 / 0` -> NaN). Shared by
    # callback-body evaluation (`binary`) and template-emitted division
    # (`Context#div`), so both coerce and divide identically (#3328).
    def divide(l, r)
      to_number(l).to_f / to_number(r).to_f
    end

    # JS `%`: the truncated remainder, which takes the dividend's sign
    # (`-7 % 2` -> -1) and keeps a fraction (`7.5 % 2` -> 1.5); Ruby's `%`
    # floors instead (`-7 % 2` -> 1). A zero divisor, or a NaN / infinite
    # dividend, gives NaN. Two Integer operands keep an Integer result, as
    # Ruby's own `%` did, except for a zero remainder of a negative dividend:
    # JS gives -0 there (`-4 % 2`), which only shows through later
    # arithmetic (`1 / (-4 % 2)` is -Infinity), so it is the Float -0.0. An
    # Array still takes it as index 0 and `number_to_string` spells it "0".
    # Shared by callback-body evaluation (`binary`) and the template-emitted
    # remainder (`Context#mod`, #3474).
    def remainder(l, r)
      ln = to_number(l)
      rn = to_number(r)
      return Float::NAN if rn.zero?
      return ln.to_f.remainder(rn.to_f) unless ln.is_a?(Integer) && rn.is_a?(Integer)

      m = ln.remainder(rn)
      m.zero? && ln.negative? ? -0.0 : m
    end

    def binary(op, l, r)
      case op
      when '+'
        # JS `+`: string concatenation once either operand is a string after
        # ToPrimitive (an array or object converts to its ToString), numeric
        # addition otherwise.
        return to_string(l) + to_string(r) if concatenates?(l) || concatenates?(r)

        add(to_number(l), to_number(r))
      when '-' then to_number(l) - to_number(r)
      when '*' then to_number(l) * to_number(r)
      when '/' then divide(l, r)
      when '%' then remainder(l, r)
      when '<', '<=', '>', '>=' then relational(op, l, r)
      when '===' then strict_eq(l, r)
      when '!==' then !strict_eq(l, r)
      else
        raise EvalUnsupported, "binary operator '#{op}' is not in the evaluator subset"
      end
    end

    # JS string order, by UTF-16 code unit. Ruby's String#<=> compares UTF-8
    # bytes, which is code point order: the two differ where an astral
    # character (whose leading surrogate is 0xD800-0xDBFF) meets a BMP
    # character above the surrogates ("😀" < "｡" is true in JS). Big-endian
    # UTF-16 bytes compare in code-unit order.
    def compare_utf16(l, r)
      return l <=> r if l.ascii_only? && r.ascii_only?

      utf16_be(l) <=> utf16_be(r)
    end

    def utf16_be(s)
      s = s.dup.force_encoding(Encoding::UTF_8) if s.encoding == Encoding::BINARY
      s.encode(Encoding::UTF_16BE, invalid: :replace, undef: :replace).b
    end

    private_class_method :compare_utf16, :utf16_be

    def relational(op, l, r)
      # JS Abstract Relational Comparison: both strings -> compare by code
      # unit; otherwise coerce both to numbers (a NaN operand is false).
      c =
        if l.is_a?(String) && r.is_a?(String)
          compare_utf16(l, r)
        else
          ln = to_number(l).to_f
          rn = to_number(r).to_f
          return false if ln.nan? || rn.nan?

          ln < rn ? -1 : (ln > rn ? 1 : 0)
        end
      case op
      when '<' then c < 0
      when '<=' then c <= 0
      when '>' then c > 0
      when '>=' then c >= 0
      else false
      end
    end

    def strict_eq(l, r)
      if non_primitive?(l) || non_primitive?(r)
        raise EvalUnsupported, '=== on a non-primitive is not in the evaluator subset'
      end
      # `null` is only itself and `undefined` only itself.
      return BarefootJS.null?(r) if BarefootJS.null?(l)
      return BarefootJS.undefined?(r) if BarefootJS.undefined?(l)
      return false if BarefootJS.nullish?(r)
      return l == r if l.is_a?(Numeric) && r.is_a?(Numeric)
      return l == r if boolean?(l) && boolean?(r)
      return l == r if l.is_a?(String) && r.is_a?(String)

      false
    end

    def non_primitive?(v)
      v.is_a?(Array) || v.is_a?(Hash)
    end
    private_class_method :non_primitive?

    # same_value_zero?(l, r): `Array.prototype.includes` membership test --
    # `===` except `NaN` equals itself (and +0/-0 are not distinguished,
    # which the JSON-decoded values here can't represent anyway). Reuses
    # `strict_eq`'s type/value rules for the primitive cases and only
    # special-cases the two-NaN case that `strict_eq` (deliberately, for
    # `===`) reports as unequal. Unlike `strict_eq`, never raises for a
    # non-primitive operand -- the JS reference's `sameValueZero` uses
    # native `===` directly (reference equality for objects/arrays, never a
    # throw), not the subset's throwing `strictEquals`; two freshly
    # JSON-decoded structures are never the same object, so this degrades to
    # `false` rather than raising. Public (unlike `strict_eq`) because
    # `BarefootJS::Context#includes` (barefoot_js.rb) calls it directly,
    # matching the Perl port's cross-module `_same_value_zero` use.
    def same_value_zero?(l, r)
      return true if l.is_a?(Numeric) && r.is_a?(Numeric) && l.to_f.nan? && r.to_f.nan?

      strict_eq(l, r)
    rescue EvalUnsupported
      false
    end

    # includes_value(obj, needle): the receiver-dispatch behind the
    # `array-method` `includes` node above, factored out so
    # `BarefootJS::Context#includes` (the runtime helper compiled templates
    # call directly, outside any evaluator subtree) can share it too --
    # mirrors `BarefootJS.pm::includes` delegating to
    # `BarefootJS::Evaluator::_same_value_zero`.
    def includes_value(obj, needle)
      return obj.any? { |el| same_value_zero?(el, needle) } if obj.is_a?(Array)
      return obj.include?(to_string(needle)) if obj.is_a?(String)

      # Any other receiver is not a JS `.includes` target -- degrade to
      # false rather than raising, mirroring the reference.
      false
    end

    # array_join(obj, sep): `.join(sep)` (#2094) -- elements ToString'd and
    # joined; a `nil` element ToStrings to the empty string (matching JS
    # `Array.prototype.join`, which skips null/undefined rather than
    # rendering the literal string "null"/"undefined"). A non-array receiver
    # degrades to the empty string (unreachable for a validated body).
    # Mirrors Go's `evalJoin`. Private -- unlike `includes_value`, no
    # runtime helper outside the evaluator needs this JS-strict variant
    # (`Context#join` in barefoot_js.rb has its own SSR-oriented coercion).
    def array_join(obj, sep)
      return '' unless obj.is_a?(Array)

      obj.map { |el| BarefootJS.nullish?(el) ? '' : to_string(el) }.join(sep)
    end
    private_class_method :array_join

    def boolean?(v)
      v.is_a?(TrueClass) || v.is_a?(FalseClass)
    end
    private_class_method :boolean?

    def unary(op, v)
      case op
      when '!' then !truthy?(v)
      when '-' then negate(to_number(v))
      when '+' then to_number(v)
      else raise EvalUnsupported, "unary operator '#{op}' is not in the evaluator subset"
      end
    end

    def concatenates?(v)
      v.is_a?(String) || v.is_a?(Array) || v.is_a?(Hash)
    end
    private_class_method :concatenates?

    # add(a, b) -- JS numeric `+`, an IEEE double sum. Two Integers add
    # exactly in Ruby; past 2^53 the exact sum is rounded once to the nearest
    # double, which is what IEEE addition of the two (exactly held) operands
    # gives (`2**53 + 1` is `2**53`).
    def add(a, b)
      sum = a + b
      sum.is_a?(Integer) && sum.abs > 2**53 ? sum.to_f : sum
    end
    private_class_method :add

    # negate(n) -- JS unary `-` over a number: an Integer zero has no sign, so
    # a zero negates as a Float (`-0.0` from `0`, `0.0` from `-0.0`).
    def negate(n)
      n.zero? ? -n.to_f : -n
    end
    private_class_method :negate

    # ---------------------------------------------------------------------
    # Nested `.map`/`.filter` callback calls (#2094) -- the evaluator
    # widening that lets a callback body itself contain a `.map`/`.filter`
    # over another array (e.g. `.flatMap(p => p.tags.map(...))`).
    # ---------------------------------------------------------------------

    # array_callback_call(node) -- reports whether the decoded `call` node
    # is a nested `.map(cb)` / `.filter(cb)` callback call (#2094): its
    # callee is a non-computed member `<recv>.map`/`<recv>.filter` and its
    # first argument is an `arrow` node. Returns
    # `[method, object_node, arrow_node]` (the still-encoded receiver and
    # arrow), or `[nil, nil, nil]` when the node doesn't match the shape.
    # Mirrors Go's `evalArrayCallbackCall`.
    def array_callback_call(node)
      callee = node[:callee]
      return [nil, nil, nil] unless callee.is_a?(Hash) && callee[:kind] == 'member'
      return [nil, nil, nil] if callee[:computed]

      prop = callee[:property]
      return [nil, nil, nil] unless %w[map filter].include?(prop)

      raw_args = node[:args] || []
      return [nil, nil, nil] if raw_args.empty?

      arrow_node = raw_args[0]
      return [nil, nil, nil] unless arrow_node.is_a?(Hash) && arrow_node[:kind] == 'arrow'

      [prop, callee[:object], arrow_node]
    end
    private_class_method :array_callback_call

    # array_callback(method, object_node, arrow_node, env) -- executes a
    # nested `.map`/`.filter` callback call: evaluates the receiver, then
    # evaluates the arrow body per element in a CHILD env (a COPY of the
    # parent, never mutated in place across iterations) that binds the
    # arrow's first param to the element and, when the arrow declares a
    # second param, the second to the integer index. `map` keeps one result
    # per element (order-preserving); `filter` keeps the elements whose body
    # evaluates truthy. A non-array receiver degrades to `nil` (unreachable
    # for a body the compiler validated). Mirrors Go's `evalArrayCallback`.
    def array_callback(method, object_node, arrow_node, env)
      arr = evaluate(object_node, env)
      return nil unless arr.is_a?(Array)

      params = arrow_node[:params] || []
      body = arrow_node[:body]
      call_cb = lambda do |item, index|
        inner = env.dup
        inner[params[0].to_sym] = item if params[0]
        inner[params[1].to_sym] = index if params[1]
        evaluate(body, inner)
      end

      if method == 'map'
        arr.each_with_index.map { |item, i| call_cb.call(item, i) }
      else
        arr.each_with_index.select { |item, i| truthy?(call_cb.call(item, i)) }.map { |item, _| item }
      end
    end
    private_class_method :array_callback

    # ---------------------------------------------------------------------
    # Built-in calls (the deterministic allowlist). Locale-sensitive
    # builtins (localeCompare) are deliberately excluded to keep the
    # backends isomorphic.
    # ---------------------------------------------------------------------

    def builtin_name(callee)
      return nil unless callee.is_a?(Hash)
      kind = callee[:kind]
      return callee[:name] if kind == 'identifier'
      if kind == 'member' && !callee[:computed]
        obj = callee[:object]
        return nil unless obj.is_a?(Hash) && obj[:kind] == 'identifier'

        return "#{obj[:name]}.#{callee[:property]}"
      end
      nil
    end
    private_class_method :builtin_name

    # JS Math.round (the template `round` helper evaluates it too): a half goes
    # toward +Infinity (-2.5 -> -2) and a zero result keeps the operand's
    # sign (-0.4 -> -0.0). Not `(n + 0.5).floor`: the addition itself rounds,
    # turning 0.49999999999999994 into 1 and moving odd integers above 2^52.
    def math_round(n)
      return n if n.to_f.nan? || n.to_f.infinite?

      floor = n.floor
      rounded = n - floor >= 0.5 ? floor + 1 : floor
      return rounded unless rounded.zero?

      (1.0 / n).negative? ? -0.0 : 0
    end
    private_class_method :math_round

    def call_builtin(name, args)
      # An omitted argument is JS `undefined`.
      arg = ->(i) { i < args.length ? args[i] : UNDEF }
      case name
      when 'Math.max'
        return -Float::INFINITY if args.empty?

        nums = args.map { |a| to_number(a).to_f }
        return Float::NAN if nums.any?(&:nan?)

        nums.max
      when 'Math.min'
        return Float::INFINITY if args.empty?

        nums = args.map { |a| to_number(a).to_f }
        return Float::NAN if nums.any?(&:nan?)

        nums.min
      when 'Math.abs' then to_number(arg.call(0)).abs
      when 'Math.floor'
        n = to_number(arg.call(0)).to_f
        n.finite? ? n.floor : n
      when 'Math.ceil'
        n = to_number(arg.call(0)).to_f
        n.finite? ? n.ceil : n
      when 'Math.round' then math_round(to_number(arg.call(0)).to_f)
      # `String()` / `Number()` with no argument are "" / 0; `String(undefined)`
      # is "undefined" and `Number(undefined)` NaN.
      when 'String' then args.empty? ? '' : to_string(args[0])
      when 'Number' then args.empty? ? 0 : to_number(args[0])
      when 'Boolean' then truthy?(arg.call(0))
      else
        raise EvalUnsupported, "builtin '#{name}' is not in the evaluator subset"
      end
    end
    private_class_method :call_builtin

    # ---------------------------------------------------------------------
    # Member / index access
    # ---------------------------------------------------------------------

    def read_property(obj, key)
      if obj.is_a?(String)
        return obj.length if key == 'length'

        raise EvalUnsupported, "property '#{key}' on a string is not in the evaluator subset"
      end
      if obj.is_a?(Array)
        return obj.length if key == 'length'

        raise EvalUnsupported, "property '#{key}' on an array is not in the evaluator subset"
      end
      if obj.is_a?(Hash)
        sym = key.to_sym
        return obj.key?(sym) ? obj[sym] : UNDEF
      end
      raise EvalUnsupported, "cannot read property '#{key}' of #{js_type_name(obj)}"
    end
    private_class_method :read_property

    # JS `obj[index]` in a callback body: `index_value` over a receiver that
    # can be indexed. Reading through null / undefined throws in JS, so it
    # is outside the subset here.
    def read_index(obj, index)
      unless obj.is_a?(Array) || obj.is_a?(Hash) || obj.is_a?(String)
        raise EvalUnsupported, "cannot index #{js_type_name(obj)}"
      end

      index_value(obj, index)
    end
    private_class_method :read_index

    # The name a refusal message gives a receiver: JS's for the two nils.
    def js_type_name(obj)
      return 'null' if BarefootJS.null?(obj)
      return 'undefined' if BarefootJS.undefined?(obj)

      obj.class
    end
    private_class_method :js_type_name

    # index_value(obj, index) -> JS `obj[index]`, shared with the template
    # helper `bf.get` (which delegates here, so a template read and a
    # callback read cannot disagree on a key). The key goes through
    # ToPropertyKey (`to_string`: nil is "null", `-0` is "0", `1.0` is
    # "1"). A Hash reads its own key (Symbol first: rows deserialize with
    # `symbolize_names: true`). An Array, and a String (by UTF-16 code
    # unit), are read only through a canonical array index: "1" reads
    # element 1, while "01", "1e0", "-0", "1.1" and "-1" are ordinary
    # property names (spec/js-primitive-semantics.md, "ToPropertyKey and
    # index read"). A key the receiver does not have, and any read of a
    # receiver with no properties, is `undefined`.
    def index_value(obj, index)
      key = property_key(index)
      return UNDEF if key.nil?

      case obj
      when Hash
        sym = key.to_sym
        return obj[sym] if obj.key?(sym)

        obj.key?(key) ? obj[key] : UNDEF
      when Array, String
        return UNDEF unless key.match?(/\A(?:0|[1-9][0-9]*)\z/)

        i = key.to_i
        return utf16_unit_at(obj, i) if obj.is_a?(String)

        # An index past the end reads `undefined`. Checking before
        # `Array#[]` also keeps an oversized key ("9223372036854775808",
        # 1e20) from raising RangeError: a Bignum cannot be converted to a C
        # long.
        i < obj.length ? obj[i] : UNDEF
      else
        UNDEF
      end
    end

    # JS ToPropertyKey of a primitive key (a Symbol a Ruby caller passes is
    # its name); nil for a key outside the subset (an array or object key),
    # which reads nothing.
    def property_key(index)
      return index.to_s if index.is_a?(Symbol)

      to_string(index)
    rescue EvalUnsupported
      nil
    end
    private_class_method :property_key

    # The UTF-16 code unit of `str` at index `i` (JS `str[i]`), or
    # `undefined` past the end. One half of a surrogate pair reads as U+FFFD: a lone
    # surrogate cannot be written out as UTF-8
    # (spec/js-primitive-semantics.md, "Out of scope").
    def utf16_unit_at(str, i)
      pos = 0
      str.each_char do |c|
        width = c.ord > 0xFFFF ? 2 : 1
        return width == 1 ? c : "\uFFFD" if i < pos + width

        pos += width
      end
      UNDEF
    end
    private_class_method :utf16_unit_at

    # ---------------------------------------------------------------------
    # Evaluator-driven higher-order folds -- the runtime half `bf.rb` calls
    # into for sort_eval / reduce_eval / filter_eval / etc.
    # ---------------------------------------------------------------------

    # fold(items, body, acc_name, item_name, init, direction, base_env)
    #
    # Fold an array into a value via the evaluator. `body` is a pure
    # ParsedExpr node evaluated against `{acc_name => acc, item_name =>
    # item}` plus the captured free vars in `base_env`, per element.
    # `direction` is "left" (reduce) or "right" (reduceRight).
    def fold(items, body, acc_name, item_name, init, direction = 'left', base_env = nil)
      arr = items.is_a?(Array) ? items : []
      arr = arr.reverse if direction == 'right'
      env = base_env ? base_env.dup : {}
      acc = init
      acc_key = acc_name.to_sym
      item_key = item_name.to_sym
      arr.each do |item|
        env[acc_key] = acc
        env[item_key] = item
        acc = evaluate(body, env)
      end
      acc
    end

    def fold_json(items, body_json, acc_name, item_name, init, direction = 'left', base_env = nil)
      fold(items, JSON.parse(body_json, symbolize_names: true), acc_name, item_name, init, direction, base_env)
    end

    # sort_by(items, cmp, param_a, param_b, base_env)
    #
    # Return a new array ordered by a ParsedExpr comparator `cmp` evaluated
    # against `{param_a => a, param_b => b}` plus `base_env`. Stable
    # (ties break on original index) and non-mutating.
    def sort_by(items, cmp, param_a, param_b, base_env = nil)
      return [] unless items.is_a?(Array)

      env = base_env ? base_env.dup : {}
      a_key = param_a.to_sym
      b_key = param_b.to_sym
      # JS `Array.prototype.sort` moves every `undefined` element to the end
      # without handing it to the comparator.
      defined, tail = items.partition { |item| !BarefootJS.undefined?(item) }
      decorated = defined.each_with_index.map { |item, i| [i, item] }
      sorted = decorated.sort do |x, y|
        env[a_key] = x[1]
        env[b_key] = y[1]
        c = to_number(evaluate(cmp, env)).to_f
        sign = c.nan? ? 0 : (c <=> 0)
        sign.zero? ? (x[0] <=> y[0]) : sign
      end
      sorted.map { |pair| pair[1] } + tail
    end

    def sort_by_json(items, cmp_json, param_a, param_b, base_env = nil)
      sort_by(items, JSON.parse(cmp_json, symbolize_names: true), param_a, param_b, base_env)
    end

    # ---------------------------------------------------------------------
    # Higher-order predicates -- the generalization of filter / find /
    # find_index / every / some onto the evaluator. `pred` is a pure
    # ParsedExpr evaluated against `{param => item}` plus `base_env`.
    # ---------------------------------------------------------------------

    def filter(items, pred, param, base_env = nil)
      return [] unless items.is_a?(Array)

      env = base_env ? base_env.dup : {}
      key = param.to_sym
      items.select do |item|
        env[key] = item
        truthy?(evaluate(pred, env))
      end
    end

    def every(items, pred, param, base_env = nil)
      arr = items.is_a?(Array) ? items : []
      env = base_env ? base_env.dup : {}
      key = param.to_sym
      arr.all? do |item|
        env[key] = item
        truthy?(evaluate(pred, env))
      end
    end

    def some(items, pred, param, base_env = nil)
      arr = items.is_a?(Array) ? items : []
      env = base_env ? base_env.dup : {}
      key = param.to_sym
      arr.any? do |item|
        env[key] = item
        truthy?(evaluate(pred, env))
      end
    end

    # find -- first matching element, or `undefined`. `forward` false
    # searches from the end (findLast).
    def find(items, pred, param, forward = true, base_env = nil)
      arr = items.is_a?(Array) ? items : []
      arr = arr.reverse unless forward
      env = base_env ? base_env.dup : {}
      key = param.to_sym
      arr.each do |item|
        env[key] = item
        return item if truthy?(evaluate(pred, env))
      end
      UNDEF
    end

    # find_index -- index of the first matching element, or -1. `forward`
    # false -> findLastIndex (the index is into the original array either
    # way).
    def find_index(items, pred, param, forward = true, base_env = nil)
      arr = items.is_a?(Array) ? items : []
      env = base_env ? base_env.dup : {}
      key = param.to_sym
      idxs = forward ? (0...arr.length) : (0...arr.length).to_a.reverse
      idxs.each do |i|
        env[key] = arr[i]
        return i if truthy?(evaluate(pred, env))
      end
      -1
    end

    # flat_map -- project each element through `proj` and flatten one level.
    # A projection yielding an array contributes its elements; any other
    # value contributes itself.
    def flat_map(items, proj, param, base_env = nil)
      arr = items.is_a?(Array) ? items : []
      env = base_env ? base_env.dup : {}
      key = param.to_sym
      out = []
      arr.each do |item|
        env[key] = item
        v = evaluate(proj, env)
        v.is_a?(Array) ? out.concat(v) : out.push(v)
      end
      out
    end

    # map_items -- project each element through `proj`, keeping each result
    # as one element (no flatten): value-producing `.map(cb)`. Named
    # `map_items` (not `map`) to stay clear of Ruby's own Enumerable#map.
    def map_items(items, proj, param, base_env = nil)
      arr = items.is_a?(Array) ? items : []
      env = base_env ? base_env.dup : {}
      key = param.to_sym
      arr.map do |item|
        env[key] = item
        evaluate(proj, env)
      end
    end

    def filter_json(items, pred_json, param, base_env = nil)
      filter(items, JSON.parse(pred_json, symbolize_names: true), param, base_env)
    end

    def every_json(items, pred_json, param, base_env = nil)
      every(items, JSON.parse(pred_json, symbolize_names: true), param, base_env)
    end

    def some_json(items, pred_json, param, base_env = nil)
      some(items, JSON.parse(pred_json, symbolize_names: true), param, base_env)
    end

    def find_json(items, pred_json, param, forward = true, base_env = nil)
      find(items, JSON.parse(pred_json, symbolize_names: true), param, forward, base_env)
    end

    def find_index_json(items, pred_json, param, forward = true, base_env = nil)
      find_index(items, JSON.parse(pred_json, symbolize_names: true), param, forward, base_env)
    end

    def flat_map_json(items, proj_json, param, base_env = nil)
      flat_map(items, JSON.parse(proj_json, symbolize_names: true), param, base_env)
    end

    def map_json(items, proj_json, param, base_env = nil)
      map_items(items, JSON.parse(proj_json, symbolize_names: true), param, base_env)
    end
  end
end
