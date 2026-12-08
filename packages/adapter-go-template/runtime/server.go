package bf

import (
	"html/template"
	"reflect"
	"strings"
)

// Server components (#4100): a component without "use client" is rendered on
// the server and never runs in the browser. Its template writes no `bf-r` and
// no props, and a "use client" component it renders is a hydration root of its
// own, carrying its own props.
//
// The generated Props struct of a server component declares
// `BfNoHost bool` (tagged `json:"-"`). Its presence is what marks the type as
// a server component; its value says whether the instance names a host.
//
// The host link rule, as on the reference adapter: a server component names
// its host (`bf-h` / `bf-m`, the scope comment's `|h=…|m=…`) only below a
// "use client" component, at any depth. Its scope id then starts with that
// component's id, and without the link the hydration walk would resolve the
// scope as a second instance of it. With no client component above, nothing
// in the browser owns the slot and the scope carries its id alone.

const serverMarkerField = "BfNoHost"

// propsStruct unwraps props (a struct or pointers to one) to the struct.
func propsStruct(props interface{}) (reflect.Value, bool) {
	v := reflect.ValueOf(props)
	for v.Kind() == reflect.Ptr {
		if v.IsNil() {
			return reflect.Value{}, false
		}
		v = v.Elem()
	}
	return v, v.Kind() == reflect.Struct
}

// isServerProps reports whether v is the Props struct of a server component.
func isServerProps(v reflect.Value) bool {
	f := v.FieldByName(serverMarkerField)
	return f.IsValid() && f.Kind() == reflect.Bool
}

// serverLinked reports whether the server component instance v names a host.
func serverLinked(v reflect.Value) bool {
	return stringFieldOf(v, "BfParent") != "" && !v.FieldByName(serverMarkerField).Bool()
}

func stringFieldOf(v reflect.Value, name string) string {
	f := v.FieldByName(name)
	if !f.IsValid() || f.Kind() != reflect.String {
		return ""
	}
	return f.String()
}

// isComponentProps reports whether v is a generated component Props struct
// (or a loop row wrapper embedding one): it has ScopeID and Scripts.
func isComponentProps(v reflect.Value) bool {
	return v.Kind() == reflect.Struct && v.FieldByName("ScopeID").IsValid() && v.FieldByName("Scripts").IsValid()
}

// eachChildComponent calls fn with every component instance v holds in a
// field: a Props struct, a pointer to one, or the elements of a slice of
// either. An embedded Props (a loop row wrapper's own component) is v itself,
// not a child: its fields are walked as v's own, so the slots the row
// component's template renders are reached with the row's state.
func eachChildComponent(v reflect.Value, fn func(child reflect.Value)) {
	for i := 0; i < v.NumField(); i++ {
		f := v.Field(i)
		if v.Type().Field(i).Anonymous {
			if f.Kind() == reflect.Struct {
				eachChildComponent(f, fn)
			}
			continue
		}
		visitChildComponent(f, fn)
	}
}

func visitChildComponent(f reflect.Value, fn func(child reflect.Value)) {
	switch f.Kind() {
	case reflect.Ptr:
		if !f.IsNil() {
			visitChildComponent(f.Elem(), fn)
		}
	case reflect.Slice:
		for i := 0; i < f.Len(); i++ {
			visitChildComponent(f.Index(i), fn)
		}
	case reflect.Struct:
		if isComponentProps(f) {
			fn(f)
		}
	}
}

func setScripts(v reflect.Value, scripts *ScriptCollector) {
	if f := v.FieldByName("Scripts"); f.IsValid() && f.CanSet() {
		f.Set(reflect.ValueOf(scripts))
	}
}

// PropagateServer settles, below props, what a server component's template
// reads at render time:
//
//   - `BfNoHost` on every server component, by the host link rule above;
//   - the script collector on every server component and on every component
//     a server component renders. A server component registers no script,
//     but a "use client" component it renders is a root that registers its
//     own, and it takes the collector from its Props.
//
// Renderer.Render / RenderFragment / Island call it. It is exported for a
// harness that executes a template directly, as PropagatePortals is. props
// must be a pointer, so the writes reach the value the template is given.
func PropagateServer(props interface{}, scripts *ScriptCollector) {
	v, ok := propsStruct(props)
	if !ok {
		return
	}
	if scripts != nil && isServerProps(v) {
		setScripts(v, scripts)
	}
	propagateServer(v, scripts)
}

func propagateServer(parent reflect.Value, scripts *ScriptCollector) {
	parentServer := isServerProps(parent)
	noHost := parentServer && !serverLinked(parent)
	eachChildComponent(parent, func(child reflect.Value) {
		childServer := isServerProps(child)
		if childServer {
			if f := child.FieldByName(serverMarkerField); f.CanSet() {
				f.SetBool(noHost)
			}
		}
		if scripts != nil && (parentServer || childServer) {
			setScripts(child, scripts)
		}
		propagateServer(child, scripts)
	})
}

// findScripts returns the first script collector in v or below it.
func findScripts(v reflect.Value) *ScriptCollector {
	if f := v.FieldByName("Scripts"); f.IsValid() {
		if sc, ok := f.Interface().(*ScriptCollector); ok && sc != nil {
			return sc
		}
	}
	var found *ScriptCollector
	eachChildComponent(v, func(child reflect.Value) {
		if found == nil {
			found = findScripts(child)
		}
	})
	return found
}

// adoptServerState gives a Props value rebuilt from base (bf_reprops re-runs
// the constructor) the state PropagateServer had settled on base: the
// constructor knows neither the host link nor the script collector. The
// hydration payload is carried too: the constructor resolves defaults and
// reports them as passed, so the payload stays the caller's, with the row's
// overrides (kv, as bf_reprops got them) applied.
func adoptServerState(rebuilt, base interface{}, kv []interface{}) (interface{}, error) {
	bv, ok := propsStruct(base)
	if !ok {
		return rebuilt, nil
	}
	rv, ok := propsStruct(rebuilt)
	if !ok {
		return rebuilt, nil
	}
	cp := reflect.New(rv.Type()).Elem()
	cp.Set(rv)
	carryScopeIdentity(cp, bv)
	if isServerProps(cp) && isServerProps(bv) {
		cp.FieldByName(serverMarkerField).SetBool(bv.FieldByName(serverMarkerField).Bool())
	}
	carryCallerProps(cp, bv, kv)
	propagateServer(cp, findScripts(bv))
	// What the constructor built below the instance derives from its id.
	if scopes := scopesOf(cp); scopes != nil {
		if err := assignScopesBelow(cp.Addr().Interface(), scopes); err != nil {
			return nil, err
		}
	}
	return cp.Interface(), nil
}

// carryCallerProps sets cp's hydration payload to base's, patched with the
// fields kv overrode.
func carryCallerProps(cp, base reflect.Value, kv []interface{}) {
	from, to := base.FieldByName("BfCallerProps"), cp.FieldByName("BfCallerProps")
	if !from.IsValid() || !to.IsValid() || !to.CanSet() || from.Type() != to.Type() {
		return
	}
	if payload, ok := from.Interface().(map[string]interface{}); !ok || payload == nil {
		return
	}
	to.Set(from)
	var overridden []string
	values := make(map[string]interface{}, len(kv)/2)
	for i := 0; i+1 < len(kv); i += 2 {
		if name, ok := kv[i].(string); ok {
			overridden = append(overridden, name)
			values[name] = kv[i+1]
		}
	}
	patchCallerProps(cp, overridden, values)
}

// ServerHostAttrs is what a server component's root element carries beside
// `bf-s`: `bf-h` / `bf-m` when the instance names a host, nothing otherwise.
// Never `bf-r`, never props.
func ServerHostAttrs(props interface{}) template.HTMLAttr {
	v, ok := propsStruct(props)
	if !ok || !serverLinked(v) {
		return ""
	}
	attrs := `bf-h="` + template.HTMLEscapeString(stringFieldOf(v, "BfParent")) + `"`
	if mount := stringFieldOf(v, "BfMount"); mount != "" {
		attrs += ` bf-m="` + template.HTMLEscapeString(mount) + `"`
	}
	return template.HTMLAttr(attrs)
}

// ServerScopeComment opens a fragment-rooted server component's scope: its
// id, and the host segment when the instance names a host. No props.
func ServerScopeComment(props interface{}) template.HTML {
	v, ok := propsStruct(props)
	if !ok {
		return ""
	}
	host := ""
	if serverLinked(v) {
		host = "|h=" + stringFieldOf(v, "BfParent") + "|m=" + stringFieldOf(v, "BfMount")
	}
	return template.HTML("<!--bf-scope:" + stringFieldOf(v, "ScopeID") + host + "-->")
}

// FromServer is how a server component's template passes a child's Props to
// that child's template (`bf_from_server`). A server child is passed as it
// is. A "use client" child becomes a hydration root of its own: a copy with no
// host or slot identity and the root flag, so its template writes `bf-r` and
// its own props as `bf-p`. Its scope id is the one the render's walk gave it
// at its position (scope_assign.go), the same id the reference gives it. The
// caller's value is left untouched.
func FromServer(name string, props interface{}) interface{} {
	v, ok := propsStruct(props)
	if !ok || !isComponentProps(v) || isServerProps(v) {
		return props
	}
	root := reflect.ValueOf(cloneProps(props)).Elem()
	for _, field := range []string{"BfParent", "BfMount"} {
		if f := root.FieldByName(field); f.IsValid() && f.CanSet() && f.Kind() == reflect.String {
			f.SetString("")
		}
	}
	wireChildren(root.Addr().Interface(), scriptsOf(root))
	setBoolField(root.Addr().Interface(), "BfIsChild", false)
	dropMarkupFromCallerProps(root)
	return root.Interface()
}

// dropMarkupFromCallerProps takes markup the server rendered (JSX passed as
// a prop: a template.HTML value) out of a root's hydration payload. It is in
// the document already, where the component placed it; it is not data for
// the browser to read back. The map is cloned first.
func dropMarkupFromCallerProps(root reflect.Value) {
	field := root.FieldByName("BfCallerProps")
	if !field.IsValid() || !field.CanSet() {
		return
	}
	payload, ok := field.Interface().(map[string]interface{})
	if !ok {
		return
	}
	var kept map[string]interface{}
	for key, val := range payload {
		if _, isMarkup := val.(template.HTML); !isMarkup {
			continue
		}
		if kept == nil {
			kept = make(map[string]interface{}, len(payload))
			for k, v := range payload {
				kept[k] = v
			}
		}
		delete(kept, key)
	}
	if kept != nil {
		field.Set(reflect.ValueOf(kept))
	}
}

func scriptsOf(v reflect.Value) *ScriptCollector {
	f := v.FieldByName("Scripts")
	if !f.IsValid() {
		return nil
	}
	sc, _ := f.Interface().(*ScriptCollector)
	return sc
}

// callerPropKey is the key a Props field has in the hydration payload: its
// JSON name, or "" for a field that is not serialized.
func callerPropKey(sf reflect.StructField) string {
	tag, _, _ := strings.Cut(sf.Tag.Get("json"), ",")
	if tag == "-" {
		return ""
	}
	return tag
}

// patchCallerProps records a field bf_with_props / bf_reprops overrode in the copy's
// caller-props payload, so a "use client" child a server component renders
// per row serializes the row's value, not the shared instance's. The map is
// cloned first: the base instance keeps its own.
func patchCallerProps(cp reflect.Value, overridden []string, values map[string]interface{}) {
	field := cp.FieldByName("BfCallerProps")
	if !field.IsValid() || !field.CanSet() {
		return
	}
	payload, ok := field.Interface().(map[string]interface{})
	if !ok || payload == nil {
		return
	}
	var patched map[string]interface{}
	for _, name := range overridden {
		sf, found := cp.Type().FieldByName(name)
		if !found {
			continue
		}
		key := callerPropKey(sf)
		if key == "" {
			continue
		}
		if patched == nil {
			patched = make(map[string]interface{}, len(payload)+len(overridden))
			for k, val := range payload {
				patched[k] = val
			}
		}
		// Markup delivered at render time (a JSX prop's companion define)
		// keeps its type in the payload, whatever the field's own type, so
		// a root drops it (dropMarkupFromCallerProps).
		if markup, isMarkup := values[name].(template.HTML); isMarkup {
			patched[key] = markup
			continue
		}
		// A row with no value for the prop (`initial={row.initial}` over a
		// row without the field) passes nothing, as a direct call passing
		// undefined does: the key is absent, whatever default the field
		// resolved to.
		if isUndefined(jsValue(values[name])) {
			delete(patched, key)
			continue
		}
		patched[key] = JSValue(cp.FieldByIndex(sf.Index).Interface())
	}
	if patched != nil {
		field.Set(reflect.ValueOf(patched))
	}
}

// scopeIdentityFields are what places an instance in a render and is carried
// from the base to a Props value rebuilt from it: the constructor knows none of
// them (the walk settles ScopeID, BfParent, BfCall and Scopes; the call site
// records the rest).
var scopeIdentityFields = []string{"ScopeID", "BfParent", "BfMount", "BfSlot", "BfUnit", "BfUnsendable", "BfCall", "Scopes"}

func carryScopeIdentity(cp, base reflect.Value) {
	for _, name := range scopeIdentityFields {
		from, to := base.FieldByName(name), cp.FieldByName(name)
		if from.IsValid() && to.IsValid() && to.CanSet() && from.Type() == to.Type() {
			to.Set(from)
		}
	}
}

func scopesOf(v reflect.Value) *ScopeSet {
	f := v.FieldByName("Scopes")
	if !f.IsValid() {
		return nil
	}
	set, _ := f.Interface().(*ScopeSet)
	return set
}
