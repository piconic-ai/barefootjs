package bf

// Assigning scope ids to a render's component tree (spec/scope-ids.md).
//
// A generated constructor (New<Name>Props) builds the component tree a render
// will walk: the Props of every child a template renders, as struct fields and
// slices. It mints no id. Ids depend on the render (the set of ids already
// used, the order instances render in), so they are assigned when a render
// begins: Renderer.Render, RenderFragment, Island and FromServer call
// assignScopes once on the root, and a harness that executes a template itself
// calls AssignScopes, as it calls PropagatePortals.
//
// What a constructor records on each Props, as `json:"-"` fields:
//
//   - BfMount: the slot of the host the instance is mounted at;
//   - BfSlot: the instance takes the slot scope its host derives
//     (`<host>_<slot>`), instead of minting one of its own. A loop row, or a
//     component a host builds by hand, leaves it false and mints;
//   - BfDataKey: the row's loop key (`data-key`), the row path's text;
//   - BfUnit: the unit tag the instance renders in when it is not its host's
//     unit (a region or a permanent node the call is written in, or the one the
//     component's own root element opens). Empty: the host's unit;
//   - BfUnsendable: the message a call that may cross a unit refuses with when
//     it does cross and takes a signal, a memo or a value read from one.
//
// and the walk settles ScopeID, BfParent, BfCall, the root and child flags and
// Scopes (the render's ScopeSet, which the template-time helpers mint from).
//
// An instance in another unit than its host is an independent root (spec
// "Ownership across units"): no host link (`bf-h`, `bf-m`), a root marker and a
// payload of its own, and `bf-call`, the slot scope its host would have given
// it. The walk decides that where both units are known: the unit the call
// records (BfUnit) against the unit of the instance that holds it.

import (
	"fmt"
	"reflect"
	"strconv"
	"strings"
)

// ScopeToken stands for the scope id of the instance whose constructor is
// running, inside a string the constructor bakes (the markup of children whose
// root takes their host's scope). The walk replaces it with the instance's id
// in the fields of each child it assigns. It holds a NUL, which no markup does.
const ScopeToken = "\x00bf-scope\x00"

// UnitToken stands for the phrase that names a unit in a refusal a constructor
// bakes (BfUnsendable): the generated parent knows the words but, for a callee
// that opens its own unit, not which unit. refuseUnsendable puts the phrase in.
const UnitToken = "\x00bf-unit\x00"

// AssignScopes assigns every scope id below props, which must be a pointer to
// a generated Props struct, and mints props' own as a root: nothing compiled
// placed it, so its call path is empty and the occurrence number in scopes
// tells two roots of one name apart in render order. A harness that executes a
// template directly calls it, as it calls PropagatePortals.
func AssignScopes(props interface{}, scopes *ScopeSet) error {
	return assignScopes(props, scopes, "")
}

// AssignScopesAs is AssignScopes with a fixed id for the root, for a test
// harness that has to name it. The Renderer never takes an id from a host.
func AssignScopesAs(props interface{}, scopes *ScopeSet, rootID string) error {
	return assignScopes(props, scopes, rootID)
}

// assignScopes assigns the tree below props; the root gets rootID, else a
// minted one.
func assignScopes(props interface{}, scopes *ScopeSet, rootID string) error {
	v, ok := addressableStruct(props)
	if !ok {
		return nil
	}
	w := &scopeWalk{set: scopes, scripts: scriptsOf(v)}
	if rootID == "" {
		rootID = scopes.Root(componentNameOf(v), stringFieldOf(v, "BfUnit"), "")
	}
	setStringField(v, "ScopeID", rootID)
	setStringField(v, "BfRow", "")
	return w.settle(v, scopeFrame{id: rootID, unit: stringFieldOf(v, "BfUnit")})
}

// assignScopesBelow assigns the instances below props, whose own ScopeID is
// already settled: a Props rebuilt from a base (bf_reprops) or copied for
// another place (FromServer) keeps its id and re-derives what hangs off it.
func assignScopesBelow(props interface{}, scopes *ScopeSet) error {
	v, ok := addressableStruct(props)
	if !ok || scopes == nil {
		return nil
	}
	w := &scopeWalk{set: scopes, scripts: scriptsOf(v)}
	return w.settle(v, scopeFrame{id: stringFieldOf(v, "ScopeID"), unit: stringFieldOf(v, "BfUnit")})
}

// scopeFrame is what the instances below one instance need to know of it.
type scopeFrame struct {
	// id is the instance's settled scope id.
	id string
	// unit is the tag of the unit the instance renders in.
	unit string
	// row is the row path its children continue: the received one when the
	// instance took its host's scope (a server component), else empty.
	row string
}

type scopeWalk struct {
	set     *ScopeSet
	scripts *ScriptCollector
}

func addressableStruct(props interface{}) (reflect.Value, bool) {
	v, ok := propsStruct(props)
	if !ok || !v.CanSet() {
		return reflect.Value{}, false
	}
	return v, true
}

// settle gives the instance v its Scopes, then assigns each component it holds.
func (w *scopeWalk) settle(v reflect.Value, fr scopeFrame) error {
	if f := v.FieldByName("Scopes"); f.IsValid() && f.CanSet() {
		f.Set(reflect.ValueOf(w.set))
	}
	return w.eachChild(v, fr)
}

// The paths this walk descends (fields of a component, of a struct embedded in
// one, pointers, slices) are the paths cloneProps copies (bf.go), so the render
// never writes into the caller's value: change one, change the other.
//
// eachChild assigns every component v holds in a field: a Props struct, a
// pointer to one, or the elements of a slice of either. An embedded Props (a
// loop row wrapper's own component) is v itself: its fields are walked as v's
// own.
func (w *scopeWalk) eachChild(v reflect.Value, fr scopeFrame) error {
	return w.eachChildOf(v, fr, fr)
}

// eachChildOf is eachChild for an instance that may be a loop row wrapper: a
// struct that embeds the row component's Props and holds, beside it, the
// components the row's forwarded children render. Those belong to the host that
// wrote the loop, not to the row component (`host`: the frame of the instance
// that holds the wrapper), so they sit at the host's slots; the fields of the
// embedded Props are the row component's own (`own`).
func (w *scopeWalk) eachChildOf(v reflect.Value, own, host scopeFrame) error {
	t := v.Type()
	wrapper := false
	for i := 0; i < v.NumField(); i++ {
		if t.Field(i).Anonymous && v.Field(i).Kind() == reflect.Struct {
			wrapper = true
		}
	}
	for i := 0; i < v.NumField(); i++ {
		f, sf := v.Field(i), t.Field(i)
		if sf.Anonymous {
			if f.Kind() == reflect.Struct {
				if err := w.eachChildOf(f, own, own); err != nil {
					return err
				}
			}
			continue
		}
		if !sf.IsExported() {
			continue
		}
		fr := own
		if wrapper {
			fr = host
		}
		if err := w.field(f, fr, -1); err != nil {
			return err
		}
	}
	return nil
}

// field assigns the component(s) one field holds. row is the element's index
// in the slice it was found in, or -1.
func (w *scopeWalk) field(f reflect.Value, fr scopeFrame, row int) error {
	switch f.Kind() {
	case reflect.Ptr:
		if f.IsNil() {
			return nil
		}
		switch f.Interface().(type) {
		case *ScriptCollector, *PortalCollector, *ScopeSet:
			return nil
		}
		return w.field(f.Elem(), fr, row)
	case reflect.Slice:
		for j := 0; j < f.Len(); j++ {
			if err := w.field(f.Index(j), fr, j); err != nil {
				return err
			}
		}
	case reflect.Struct:
		if isComponentProps(f) {
			return w.instance(f, fr, row)
		}
	}
	return nil
}

// instance settles one component below the instance described by fr.
func (w *scopeWalk) instance(c reflect.Value, fr scopeFrame, row int) error {
	name := componentNameOf(c)
	mount := stringFieldOf(c, "BfMount")
	slotScope := fr.id
	if mount != "" {
		slotScope += "_" + mount
	}
	own := stringFieldOf(c, "BfUnit")
	unit := own
	if unit == "" {
		unit = fr.unit
	}
	crossed := own != "" && own != fr.unit
	server := isServerProps(c)
	// A rendered row's key is the last key of its path; a row with no key
	// is told apart by its index.
	path := fr.row
	if row >= 0 {
		key := fmt.Sprint(row)
		if text, ok := keyFieldOf(c); ok {
			key = text
		}
		path = RowPath(path, key)
	}

	id, next := "", scopeFrame{unit: unit}
	switch {
	case !crossed && (server || boolFieldOf(c, "BfSlot")):
		// Takes its host's scope. A component without an id of its own passes
		// the row path it received on to what it renders.
		id, next.row = slotScope, path
	default:
		id = w.set.Child(name, unit, slotScope, path)
	}
	next.id = id
	setStringField(c, "ScopeID", id)
	setStringField(c, "BfRow", next.row)
	setScopesField(c, w.set)
	replaceScopeToken(c, fr.id)

	if mount != "" && !crossed {
		// Hangs off its host: the host link, and no root marker.
		setStringField(c, "BfParent", fr.id)
		setBoolField(c.Addr().Interface(), "BfIsChild", true)
	}
	if crossed {
		if err := refuseUnsendable(c, unit); err != nil {
			return err
		}
		setStringField(c, "BfParent", "")
		if !server {
			setStringField(c, "BfCall", slotScope)
			setBoolField(c.Addr().Interface(), "BfIsChild", false)
			setBoolField(c.Addr().Interface(), "BfIsRoot", true)
			// An independent root registers its own client script, whatever
			// depth it is at.
			if w.scripts != nil {
				setScripts(c, w.scripts)
			}
		}
	}
	return w.eachChildOf(c, next, fr)
}

// refuseUnsendable is the render-time refusal of a call that may cross a unit
// and does (spec "Ownership across units"): an independent root takes props
// that can be serialized, so a signal, a memo or a value read from one, which
// the compiler named at the call, cannot reach it. The words are the
// compiler's (`unsendableCrossingMessage`), written into the constructor, so
// the compiler and the render say the same thing; only the unit's phrase is
// put in here. A function never reaches a Go Props: a handler has no Go field,
// and a Go func in a field has no JSON form, so a payload that holds one fails
// the render in BfPropsAttr instead.
//
// It is a render-time error because nothing earlier can see it for a call
// whose callee opens the unit (a component of another build): the compiler
// refuses the crossings it can prove (BF121), the rest is known only here.
func refuseUnsendable(c reflect.Value, unitTag string) error {
	f := c.FieldByName("BfUnsendable")
	if !f.IsValid() || f.Kind() != reflect.String || f.String() == "" {
		return nil
	}
	message := strings.ReplaceAll(f.String(), UnitToken, describeUnitTag(unitTag))
	return fmt.Errorf("[barefootjs] %s", message)
}

// describeUnitTag is the phrase `describeScopeUnit` writes for the unit a tag
// names (packages/shared/src/unit-ownership.ts).
func describeUnitTag(tag string) string {
	if tag == "" {
		return "the document"
	}
	name := unescapeUnitName(tag[1:])
	switch tag[:1] {
	case regionSigil:
		return fmt.Sprintf("the region %q", name)
	case permanentSigil:
		return fmt.Sprintf("the permanent node %q", name)
	case fragmentSigil:
		return fmt.Sprintf("the fragment %q", name)
	}
	return tag
}

// unescapeUnitName reverses escapeUnitName.
func unescapeUnitName(text string) string {
	var b strings.Builder
	for i := 0; i < len(text); i++ {
		if text[i] == '-' && i+3 <= len(text) {
			if n, err := strconv.ParseUint(text[i+1:i+3], 16, 8); err == nil {
				b.WriteByte(byte(n))
				i += 2
				continue
			}
		}
		b.WriteByte(text[i])
	}
	return b.String()
}

// componentNameOf is the component a Props struct belongs to: `TodoItemProps`
// is `TodoItem`. A loop row wrapper embeds the row component's Props, whose
// name it takes.
func componentNameOf(v reflect.Value) string {
	t := v.Type()
	if strings.HasSuffix(t.Name(), "Props") {
		return strings.TrimSuffix(t.Name(), "Props")
	}
	for i := 0; i < t.NumField(); i++ {
		if sf := t.Field(i); sf.Anonymous && strings.HasSuffix(sf.Type.Name(), "Props") {
			return strings.TrimSuffix(sf.Type.Name(), "Props")
		}
	}
	return t.Name()
}

// keyFieldOf is the row key a constructor or a route handler stamped on c, and
// whether it stamped one (an empty key is still a key).
func keyFieldOf(v reflect.Value) (string, bool) {
	f := v.FieldByName("BfDataKey")
	if !f.IsValid() || f.Kind() != reflect.Ptr || f.IsNil() || f.Elem().Kind() != reflect.String {
		return "", false
	}
	return f.Elem().String(), true
}

func boolFieldOf(v reflect.Value, name string) bool {
	f := v.FieldByName(name)
	return f.IsValid() && f.Kind() == reflect.Bool && f.Bool()
}

func setStringField(v reflect.Value, name, value string) {
	if f := v.FieldByName(name); f.IsValid() && f.CanSet() && f.Kind() == reflect.String {
		f.SetString(value)
	}
}

func setScopesField(v reflect.Value, set *ScopeSet) {
	if f := v.FieldByName("Scopes"); f.IsValid() && f.CanSet() {
		f.Set(reflect.ValueOf(set))
	}
}

// replaceScopeToken puts the host's id where a constructor wrote ScopeToken in
// a string it baked into c: the markup of the children c was handed.
func replaceScopeToken(c reflect.Value, hostID string) {
	t := c.Type()
	for i := 0; i < c.NumField(); i++ {
		f := c.Field(i)
		if !f.CanSet() || t.Field(i).Anonymous {
			continue
		}
		replaceTokenIn(f, hostID)
	}
}

func replaceTokenIn(f reflect.Value, hostID string) {
	switch f.Kind() {
	case reflect.String:
		if s := f.String(); f.CanSet() && strings.Contains(s, ScopeToken) {
			f.SetString(strings.ReplaceAll(s, ScopeToken, hostID))
		}
	case reflect.Interface:
		if f.IsNil() {
			return
		}
		inner := f.Elem()
		switch inner.Kind() {
		case reflect.String:
			if s := inner.String(); strings.Contains(s, ScopeToken) && f.CanSet() {
				f.Set(reflect.ValueOf(strings.ReplaceAll(s, ScopeToken, hostID)).Convert(inner.Type()))
			}
		case reflect.Map, reflect.Slice:
			replaceTokenIn(inner, hostID)
		}
	case reflect.Map:
		for _, key := range f.MapKeys() {
			val := f.MapIndex(key)
			switch val.Kind() {
			case reflect.String:
				if s := val.String(); strings.Contains(s, ScopeToken) {
					f.SetMapIndex(key, reflect.ValueOf(strings.ReplaceAll(s, ScopeToken, hostID)).Convert(val.Type()))
				}
			case reflect.Interface:
				// A map element is not addressable: rebuild the entry.
				cp := reflect.New(val.Type()).Elem()
				cp.Set(val)
				replaceTokenIn(cp, hostID)
				f.SetMapIndex(key, cp)
			}
		}
	case reflect.Slice:
		for i := 0; i < f.Len(); i++ {
			replaceTokenIn(f.Index(i), hostID)
		}
	}
}
