import { describe, test, expect, beforeAll, beforeEach } from 'bun:test'
import { findScope, find, findCondTarget, $, $c, $t, qsa } from '../../src/runtime/query'
import { hydratedScopes } from '../../src/runtime/hydration-state'
import { commentScopeRegistry } from '../../src/runtime/scope'
import { GlobalRegistrator } from '@happy-dom/global-registrator'

beforeAll(() => {
  if (typeof window === 'undefined') {
    GlobalRegistrator.register()
  }
})

describe('findScope', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  test('finds scope by component name prefix', () => {
    document.body.innerHTML = `
      <div bf-s="Counter_abc123">content</div>
    `
    const scope = findScope('Counter', 0, null)
    expect(scope).not.toBeNull()
    expect(scope?.getAttribute('bf-s')).toBe('Counter_abc123')
    expect(hydratedScopes.has(scope!)).toBe(true)
  })

  test('returns parent if it is the scope element', () => {
    document.body.innerHTML = `
      <div bf-s="Counter_abc123">content</div>
    `
    const parent = document.querySelector('[bf-s]') as Element
    const scope = findScope('Counter', 0, parent)
    expect(scope).toBe(parent)
  })

  test('skips already initialized scopes', () => {
    document.body.innerHTML = `
      <div bf-s="Counter_1"></div>
      <div bf-s="Counter_2"></div>
    `
    // Mark first scope as already hydrated
    const first = document.querySelector('[bf-s="Counter_1"]')!
    hydratedScopes.add(first)

    const scope = findScope('Counter', 0, null)
    expect(scope?.getAttribute('bf-s')).toBe('Counter_2')
  })

  test('returns null if no matching scope found', () => {
    document.body.innerHTML = `
      <div bf-s="Other_1"></div>
    `
    const scope = findScope('Counter', 0, null)
    expect(scope).toBeNull()
  })

  test('finds scope at specific index', () => {
    document.body.innerHTML = `
      <div bf-s="Counter_1"></div>
      <div bf-s="Counter_2"></div>
      <div bf-s="Counter_3"></div>
    `
    const scope = findScope('Counter', 1, null)
    expect(scope?.getAttribute('bf-s')).toBe('Counter_2')
  })

  test('searches within parent element', () => {
    document.body.innerHTML = `
      <div id="parent">
        <div bf-s="Counter_inside"></div>
      </div>
      <div bf-s="Counter_outside"></div>
    `
    const parent = document.getElementById('parent')!
    const scope = findScope('Counter', 0, parent)
    expect(scope?.getAttribute('bf-s')).toBe('Counter_inside')
  })

  test('trusts a slot-derived child scope id passed by initChild', () => {
    document.body.innerHTML = `
      <div bf-s="TodoApp_xyz123">
        <form bf-s="TodoApp_xyz123_s5"></form>
        <div bf-s="TodoApp_xyz123_s5_s2"></div>
      </div>
    `
    const slot = document.querySelector('[bf-s="TodoApp_xyz123_s5"]')!
    expect(findScope('AddTodoForm', 0, slot)).toBe(slot)
    const nested = document.querySelector('[bf-s="TodoApp_xyz123_s5_s2"]')!
    expect(findScope('Field', 0, nested)).toBe(nested)
  })

  test('does not trust a root scope id whose random suffix starts with s<digit>', () => {
    // `Counter_s1x9ab` is a root id (6-char base36 suffix that happens to
    // begin with `s1`), not a parent id plus a `_sN` slot segment, so it is
    // not the scope of another component named `Other`.
    document.body.innerHTML = `
      <div bf-s="Counter_s1x9ab">
        <div bf-s="Other_abc123"></div>
      </div>
    `
    const parent = document.querySelector('[bf-s="Counter_s1x9ab"]')!
    const scope = findScope('Other', 0, parent)
    expect(scope?.getAttribute('bf-s')).toBe('Other_abc123')
  })

  test('does not trust a root scope id whose random suffix is s + digits', () => {
    document.body.innerHTML = `
      <div bf-s="Counter_s12345">
        <div bf-s="Other_abc123"></div>
      </div>
    `
    const parent = document.querySelector('[bf-s="Counter_s12345"]')!
    const scope = findScope('Other', 0, parent)
    expect(scope?.getAttribute('bf-s')).toBe('Other_abc123')
  })

  test('without comment flag returns null when no attribute scope exists', () => {
    document.body.innerHTML = `
      <!--bf-scope:FragComp_abc-->
      <div>child 1</div>
      <div>child 2</div>
    `
    // Without comment flag, should NOT fall back to comment-based search
    const scope = findScope('FragComp', 0, null)
    expect(scope).toBeNull()
  })

  test('with comment=true finds comment-based scope', () => {
    document.body.innerHTML = `
      <!--bf-scope:FragComp_abc-->
      <div>child 1</div>
      <div>child 2</div>
    `
    // With comment flag, should find via comment scope marker
    const scope = findScope('FragComp', 0, null, true)
    expect(scope).not.toBeNull()
  })
})

describe('find', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  test('finds element within scope', () => {
    document.body.innerHTML = `
      <div bf-s="Counter_1">
        <button bf="btn1">Click</button>
      </div>
    `
    const scope = document.querySelector('[bf-s]')
    const btn = find(scope, '[bf="btn1"]')
    expect(btn).not.toBeNull()
    expect(btn?.textContent).toBe('Click')
  })

  test('returns scope if it matches selector', () => {
    document.body.innerHTML = `
      <button bf-s="Button_1" bf="root">Click</button>
    `
    const scope = document.querySelector('[bf-s]')
    const el = find(scope, '[bf="root"]')
    expect(el).toBe(scope)
  })

  test('excludes elements in nested scopes', () => {
    document.body.innerHTML = `
      <div bf-s="Parent_1">
        <div bf-s="Child_1">
          <button bf="btn1">Nested</button>
        </div>
      </div>
    `
    const parentScope = document.querySelector('[bf-s="Parent_1"]')
    const btn = find(parentScope, '[bf="btn1"]')
    expect(btn).toBeNull()
  })

  test('returns null for null scope', () => {
    const el = find(null, '[bf="btn1"]')
    expect(el).toBeNull()
  })

  test('returns null if element not found', () => {
    document.body.innerHTML = `
      <div bf-s="Counter_1"></div>
    `
    const scope = document.querySelector('[bf-s]')
    const el = find(scope, '[bf="nonexistent"]')
    expect(el).toBeNull()
  })

  // Note: child scope searches (bf-s selectors) are handled by $c/findChildScope,
  // not by find(). See the $c test suite for scope-selector tests.

  describe('with portals', () => {
    test('finds element in portal owned by scope', () => {
      document.body.innerHTML = `
        <div bf-s="Dialog_abc123">
          <button bf="trigger">Open</button>
        </div>
        <div bf-po="Dialog_abc123">
          <input bf="input" />
        </div>
      `
      const scope = document.querySelector('[bf-s]')
      const input = find(scope, '[bf="input"]')
      expect(input).not.toBeNull()
      expect(input?.tagName.toLowerCase()).toBe('input')
    })

    test('prioritizes scope over portal for same selector', () => {
      document.body.innerHTML = `
        <div bf-s="Test_1">
          <span bf="item">Scope</span>
        </div>
        <div bf-po="Test_1">
          <span bf="item">Portal</span>
        </div>
      `
      const scope = document.querySelector('[bf-s]')
      const item = find(scope, '[bf="item"]')
      expect(item?.textContent).toBe('Scope')
    })

    test('finds element in portal when not in scope', () => {
      document.body.innerHTML = `
        <div bf-s="Dialog_xyz">
          <button bf="trigger">Open</button>
        </div>
        <div bf-po="Dialog_xyz">
          <div class="content">
            <input bf="email" type="email" />
            <button bf="submit">Submit</button>
          </div>
        </div>
      `
      const scope = document.querySelector('[bf-s]')
      const email = find(scope, '[bf="email"]')
      const submit = find(scope, '[bf="submit"]')
      expect(email).not.toBeNull()
      expect(submit).not.toBeNull()
      expect(email?.getAttribute('type')).toBe('email')
    })

    test('does not find element in portal owned by different scope', () => {
      document.body.innerHTML = `
        <div bf-s="Dialog_1">
          <button bf="trigger">Open</button>
        </div>
        <div bf-po="Dialog_2">
          <input bf="input" />
        </div>
      `
      const scope = document.querySelector('[bf-s="Dialog_1"]')
      const input = find(scope, '[bf="input"]')
      expect(input).toBeNull()
    })

    test('finds multiple elements across multiple portals', () => {
      document.body.innerHTML = `
        <div bf-s="Dialog_multi">
          <button bf="trigger">Open</button>
        </div>
        <div bf-po="Dialog_multi">
          <div bf="overlay" class="overlay"></div>
        </div>
        <div bf-po="Dialog_multi">
          <div bf="content" class="content"></div>
        </div>
      `
      const scope = document.querySelector('[bf-s]')
      const overlay = find(scope, '[bf="overlay"]')
      const content = find(scope, '[bf="content"]')
      expect(overlay).not.toBeNull()
      expect(content).not.toBeNull()
    })

    test('finds portal element itself when it matches selector', () => {
      document.body.innerHTML = `
        <div bf-s="Dialog_self">
          <button bf="trigger">Open</button>
        </div>
        <div bf-po="Dialog_self" bf="portal-root"></div>
      `
      const scope = document.querySelector('[bf-s]')
      const portalRoot = find(scope, '[bf="portal-root"]')
      expect(portalRoot).not.toBeNull()
      expect(portalRoot?.getAttribute('bf-po')).toBe('Dialog_self')
    })
  })

  describe('with comment-based scopes', () => {
    // #3277: when the comment-scoped root's PROXY element is itself the
    // child's own `[bf-s]` scope (the degenerate single-child-root shape,
    // `component-root-scope-comment.ts`) — as opposed to a plain, un-
    // addressed top-level element that merely happens to CONTAIN some
    // OTHER, separately-scoped nested child — a slot search on that same
    // proxy for one of ITS OWN slots must find it, not reject it as
    // "belonging to a nested child scope". Before the fix, `nearestScope
    // === scope` had no acceptance rule of its own, so any slot whose
    // nearest `[bf-s]` ancestor was the proxy itself was misclassified as
    // foreign — silently dropping every slot lookup the child's own init
    // makes (no click listeners, no `mapArrayLazy`/`$t` bindings).
    test('finds own slot when proxy element IS the slot’s nearest bf-s (single-child-root)', () => {
      document.body.innerHTML = `
        <!--bf-scope:FragComp_abc-->
        <div bf-s="Child_xyz">
          <button bf="s0">Click</button>
        </div>
      `
      const scope = findScope('FragComp', 0, null, true)
      expect(scope).not.toBeNull()
      // scope IS <div bf-s="Child_xyz">: s0 is one of ITS OWN slots.
      const btn = find(scope, '[bf="s0"]')
      expect(btn).not.toBeNull()
      expect(btn?.textContent).toBe('Click')
    })

    test('still excludes a slot inside a genuinely different, separately-scoped nested child', () => {
      // Here the proxy (first top-level sibling) has NO bf-s of its own —
      // a plain fragment element — and a LATER top-level sibling is a real,
      // independently-scoped nested child. A slot inside that sibling must
      // stay excluded: its nearest bf-s ancestor is that sibling, never
      // `scope` itself, so the #3277 fix's `nearestScope === scope` rule
      // does not (and must not) apply here.
      document.body.innerHTML = `
        <!--bf-scope:FragComp_abc-->
        <div>own content</div>
        <div bf-s="NestedChild_xyz">
          <button bf="s0">Click</button>
        </div>
      `
      const scope = findScope('FragComp', 0, null, true)
      expect(scope).not.toBeNull()
      expect(scope?.getAttribute('bf-s')).toBeNull()
      const btn = find(scope, '[bf="s0"]')
      expect(btn).toBeNull()
    })

    test('skips a nested fragment child with colliding slot and conditional IDs', () => {
      document.body.innerHTML = `
        <!--bf-scope:FragComp_abc-->
        <div bf-s="Child_xyz">
          <!--bf-scope:NestedChild_def-->
          <button bf="s0">Nested slot</button>
          <div bf-c="c0">Nested conditional</div>
          <!--bf-/scope:NestedChild_def-->
          <button bf="s0">Own slot</button>
          <div bf-c="c0">Own conditional</div>
        </div>
        <!--bf-/scope:FragComp_abc-->
      `
      const scope = findScope('FragComp', 0, null, true)
      expect(scope).not.toBeNull()
      expect(find(scope, '[bf="s0"]')?.textContent).toBe('Own slot')
      expect(findCondTarget(scope!, 'c0')?.textContent).toBe('Own conditional')
    })

    test('finds slot directly in comment range (no nested scope)', () => {
      document.body.innerHTML = `
        <!--bf-scope:FragComp_abc-->
        <div>
          <button bf="s0">Click</button>
        </div>
      `
      const scope = findScope('FragComp', 0, null, true)
      const btn = find(scope, '[bf="s0"]')
      expect(btn).not.toBeNull()
      expect(btn?.textContent).toBe('Click')
    })

    test('finds sibling element itself when it matches selector', () => {
      document.body.innerHTML = `
        <!--bf-scope:FragComp_abc-->
        <button bf="s0">Direct sibling</button>
        <div>other</div>
      `
      const scope = findScope('FragComp', 0, null, true)
      const btn = find(scope, '[bf="s0"]')
      expect(btn).not.toBeNull()
      expect(btn?.textContent).toBe('Direct sibling')
    })

    test('finds proxy element itself when it matches selector', () => {
      // Proxy element has bf-s AND matches the slot selector
      document.body.innerHTML = `
        <!--bf-scope:FragComp_abc-->
        <div bf-s="Child_xyz" bf="s0">Proxy with slot</div>
      `
      const scope = findScope('FragComp', 0, null, true)
      const el = find(scope, '[bf="s0"]')
      expect(el).not.toBeNull()
      expect(el?.textContent).toBe('Proxy with slot')
    })
  })
})

describe('$', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  test('finds single element (destructured)', () => {
    document.body.innerHTML = `
      <div bf-s="Demo_abc">
        <button bf="s0">btn</button>
      </div>
    `
    const scope = document.querySelector('[bf-s="Demo_abc"]')
    const [btn] = $(scope, 's0')
    expect(btn?.textContent).toBe('btn')
  })

  test('finds multiple elements', () => {
    document.body.innerHTML = `
      <div bf-s="Demo_abc">
        <button bf="s0">btn0</button>
        <input bf="s1" />
        <span bf="s2">text</span>
      </div>
    `
    const scope = document.querySelector('[bf-s="Demo_abc"]')
    const [el0, el1, el2] = $(scope, 's0', 's1', 's2')
    expect(el0?.textContent).toBe('btn0')
    expect(el1?.tagName.toLowerCase()).toBe('input')
    expect(el2?.textContent).toBe('text')
  })

  test('finds ^-prefixed slot inside child scope', () => {
    document.body.innerHTML = `
      <div bf-s="Parent_abc">
        <div bf-s="Child_xyz">
          <button bf="^s3">Click</button>
        </div>
      </div>
    `
    const scope = document.querySelector('[bf-s="Parent_abc"]')
    const [btn] = $(scope, '^s3')
    expect(btn).not.toBeNull()
    expect(btn?.textContent).toBe('Click')
  })

  test('finds ^-prefixed slot in deeply nested child scopes', () => {
    document.body.innerHTML = `
      <div bf-s="Parent_abc">
        <div bf-s="Child_xyz">
          <div bf-s="GrandChild_def">
            <input bf="^s5" type="text" />
          </div>
        </div>
      </div>
    `
    const scope = document.querySelector('[bf-s="Parent_abc"]')
    const [input] = $(scope, '^s5')
    expect(input).not.toBeNull()
    expect(input?.getAttribute('type')).toBe('text')
  })

  test('finds ^-prefixed slot in portals', () => {
    document.body.innerHTML = `
      <div bf-s="Dialog_abc">
        <button bf="s0">Open</button>
      </div>
      <div bf-po="Dialog_abc">
        <button bf="^s2">Close</button>
      </div>
    `
    const scope = document.querySelector('[bf-s="Dialog_abc"]')
    const [closeBtn] = $(scope, '^s2')
    expect(closeBtn).not.toBeNull()
    expect(closeBtn?.textContent).toBe('Close')
  })

  test('mix of regular and ^-prefixed IDs', () => {
    document.body.innerHTML = `
      <div bf-s="Parent_abc">
        <button bf="s0">regular</button>
        <div bf-s="Child_xyz">
          <span bf="^s1">parent-owned</span>
        </div>
      </div>
    `
    const scope = document.querySelector('[bf-s="Parent_abc"]')
    const [el0, el1] = $(scope, 's0', '^s1')
    expect(el0?.textContent).toBe('regular')
    expect(el1?.textContent).toBe('parent-owned')
  })

  test('does NOT find regular slot in child scope', () => {
    document.body.innerHTML = `
      <div bf-s="Parent_abc">
        <div bf-s="Child_xyz">
          <button bf="s3">Click</button>
        </div>
      </div>
    `
    const scope = document.querySelector('[bf-s="Parent_abc"]')
    const [btn] = $(scope, 's3')
    expect(btn).toBeNull()
  })

  test('null scope returns array of nulls', () => {
    const [a, b] = $(null, 's0', 's1')
    expect(a).toBeNull()
    expect(b).toBeNull()
  })

  test('missing elements return null', () => {
    document.body.innerHTML = `
      <div bf-s="Demo_abc">
        <button bf="s0">exists</button>
      </div>
    `
    const scope = document.querySelector('[bf-s="Demo_abc"]')
    const [el0, el1] = $(scope, 's0', 's1')
    expect(el0?.textContent).toBe('exists')
    expect(el1).toBeNull()
  })
})

describe('$c', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  test('returns direct child scope only, not nested grandchild with same suffix', () => {
    document.body.innerHTML = `
      <div bf-s="Demo_abc">
        <div bf-s="Demo_abc_s3">direct child</div>
        <div bf-s="Demo_abc_s4">
          <div bf-s="Demo_abc_s4_s3">nested grandchild</div>
        </div>
      </div>
    `
    const scope = document.querySelector('[bf-s="Demo_abc"]')!
    const [result] = $c(scope, 's3')
    expect(result).not.toBeNull()
    expect(result?.getAttribute('bf-s')).toBe('Demo_abc_s3')
  })

  test('finds child scope by slot ID', () => {
    document.body.innerHTML = `
      <div bf-s="Parent_xyz">
        <div bf-s="Parent_xyz_s1">slot content</div>
      </div>
    `
    const scope = document.querySelector('[bf-s="Parent_xyz"]')!
    const [result] = $c(scope, 's1')
    expect(result).not.toBeNull()
    expect(result?.getAttribute('bf-s')).toBe('Parent_xyz_s1')
  })

  test('finds child scope by component name prefix', () => {
    document.body.innerHTML = `
      <div bf-s="App_root">
        <div bf-s="Counter_abc123">counter</div>
      </div>
    `
    const scope = document.querySelector('[bf-s="App_root"]')!
    const [result] = $c(scope, 'Counter')
    expect(result).not.toBeNull()
    expect(result?.getAttribute('bf-s')).toBe('Counter_abc123')
  })

  test('null scope returns array of nulls', () => {
    const [result] = $c(null, 's0')
    expect(result).toBeNull()
  })

  test('strips ^ prefix defensively for slot IDs', () => {
    document.body.innerHTML = `
      <div bf-s="Parent_abc">
        <div bf-s="DialogTrigger_Parent_abc_s0">trigger</div>
      </div>
    `
    const scope = document.querySelector('[bf-s="Parent_abc"]')!
    const [result] = $c(scope, '^s0')
    expect(result).not.toBeNull()
    expect(result?.getAttribute('bf-s')).toBe('DialogTrigger_Parent_abc_s0')
  })

  test('strips ^ prefix defensively for component name IDs', () => {
    document.body.innerHTML = `
      <div bf-s="App_root">
        <div bf-s="Counter_abc123">counter</div>
      </div>
    `
    const scope = document.querySelector('[bf-s="App_root"]')!
    const [result] = $c(scope, '^Counter')
    expect(result).not.toBeNull()
    expect(result?.getAttribute('bf-s')).toBe('Counter_abc123')
  })

  test('finds multiple child scopes', () => {
    document.body.innerHTML = `
      <div bf-s="App_abc">
        <div bf-s="App_abc_s0">child0</div>
        <div bf-s="App_abc_s1">child1</div>
      </div>
    `
    const scope = document.querySelector('[bf-s="App_abc"]')!
    const [c0, c1] = $c(scope, 's0', 's1')
    expect(c0?.textContent).toBe('child0')
    expect(c1?.textContent).toBe('child1')
  })

  test('mix of slot IDs and component names', () => {
    document.body.innerHTML = `
      <div bf-s="App_abc">
        <div bf-s="App_abc_s0">slot</div>
        <div bf-s="Counter_xyz">counter</div>
      </div>
    `
    const scope = document.querySelector('[bf-s="App_abc"]')!
    const [c0, c1] = $c(scope, 's0', 'Counter')
    expect(c0?.textContent).toBe('slot')
    expect(c1?.textContent).toBe('counter')
  })

  describe('slot ID disambiguation (direct child vs nested grandchild)', () => {
    test('when grandchild matches suffix first, falls back to direct child', () => {
      // The grandchild Demo_abc_s4_s3 has suffix "_s3" and appears inside
      // the subtree before Demo_abc_s3 in DOM order (because it's nested).
      // $cSingle must disambiguate using the parent scope ID.
      document.body.innerHTML = `
        <div bf-s="Demo_abc">
          <div bf-s="Demo_abc_s4">
            <div bf-s="Demo_abc_s4_s3">nested grandchild</div>
          </div>
          <div bf-s="Demo_abc_s3">direct child</div>
        </div>
      `
      const scope = document.querySelector('[bf-s="Demo_abc"]')!
      const [result] = $c(scope, 's3')
      expect(result).not.toBeNull()
      expect(result?.getAttribute('bf-s')).toBe('Demo_abc_s3')
    })

    test('returns null when only nested grandchild exists (no direct child)', () => {
      // Only Demo_abc_s4_s3 exists, not Demo_abc_s3.
      // $cSingle should NOT return the grandchild.
      document.body.innerHTML = `
        <div bf-s="Demo_abc">
          <div bf-s="Demo_abc_s4">
            <div bf-s="Demo_abc_s4_s3">nested grandchild only</div>
          </div>
        </div>
      `
      const scope = document.querySelector('[bf-s="Demo_abc"]')!
      const [result] = $c(scope, 's3')
      expect(result).toBeNull()
    })

    test('scope element itself matches suffix (fragment root / inlined)', () => {
      // When find() returns the scope element itself, it means the child
      // component's scope IS the parent's scope (inlined or fragment root).
      document.body.innerHTML = `
        <div bf-s="Parent_abc_s0">
          <span>content</span>
        </div>
      `
      const scope = document.querySelector('[bf-s="Parent_abc_s0"]')!
      const [result] = $c(scope, 's0')
      expect(result).toBe(scope)
    })
  })

  describe('a child that carries an id of its own (another unit than its host)', () => {
    test('is found by its host link, whatever its id looks like', () => {
      document.body.innerHTML = `
        <div bf-s="Post_abc">
          <div bf-s="Player_q1w2e3~now-2dplaying" bf-h="Post_abc" bf-m="s11">player</div>
        </div>
      `
      const scope = document.querySelector('[bf-s="Post_abc"]')!
      const [result] = $c(scope, 's11')
      expect(result?.getAttribute('bf-s')).toBe('Player_q1w2e3~now-2dplaying')
    })

    test('a fragment child is found by the host and mount its scope comment names', () => {
      document.body.innerHTML = `
        <div bf-s="Post_abc">
          <!--bf-scope:Leaf_q1w2e3~player|h=Post_abc|m=s2-->
          <span>leaf</span>
          <!--bf-/scope:Leaf_q1w2e3~player-->
        </div>
      `
      const scope = document.querySelector('[bf-s="Post_abc"]')!
      const [result] = $c(scope, 's2')
      expect(result?.tagName).toBe('SPAN')
      expect(commentScopeRegistry.get(result!)?.scopeId).toBe('Leaf_q1w2e3~player')
    })

    test('a fragment child hosted by another scope is not taken', () => {
      document.body.innerHTML = `
        <div bf-s="Post_abc">
          <!--bf-scope:Leaf_q1w2e3~player|h=Other_xyz|m=s2-->
          <span>leaf</span>
          <!--bf-/scope:Leaf_q1w2e3~player-->
        </div>
      `
      const scope = document.querySelector('[bf-s="Post_abc"]')!
      expect($c(scope, 's2')[0]).toBeNull()
    })

    test('a child hosted by another scope at the same slot is not taken', () => {
      document.body.innerHTML = `
        <div bf-s="Post_abc">
          <div bf-s="Other_zzz111" bf-h="Other_xyz" bf-m="s11">not ours</div>
        </div>
      `
      const scope = document.querySelector('[bf-s="Post_abc"]')!
      const [result] = $c(scope, 's11')
      expect(result).toBeNull()
    })
  })

  describe('child component prefix (~) matching', () => {
    test('finds child-prefixed scope by component name', () => {
      document.body.innerHTML = `
        <div bf-s="App_root">
          <div bf-s="Dialog_abc">dialog</div>
        </div>
      `
      const scope = document.querySelector('[bf-s="App_root"]')!
      const [result] = $c(scope, 'Dialog')
      expect(result).not.toBeNull()
      expect(result?.getAttribute('bf-s')).toBe('Dialog_abc')
    })

    test('finds non-prefixed scope by component name', () => {
      document.body.innerHTML = `
        <div bf-s="App_root">
          <div bf-s="Counter_abc">counter</div>
        </div>
      `
      const scope = document.querySelector('[bf-s="App_root"]')!
      const [result] = $c(scope, 'Counter')
      expect(result?.getAttribute('bf-s')).toBe('Counter_abc')
    })
  })

  describe('child priority over self-match', () => {
    test('finds child scope before matching scope itself', () => {
      // AccordionTrigger case: parent scope also matches the suffix,
      // but the child scope (ChevronDownIcon) should be returned
      document.body.innerHTML = `
        <div bf-s="AccordionTrigger_abc_s0">
          <span bf-s="AccordionTrigger_abc_s0_s0">icon</span>
        </div>
      `
      const scope = document.querySelector('[bf-s="AccordionTrigger_abc_s0"]')!
      const [result] = $c(scope, 's0')
      expect(result).not.toBeNull()
      expect(result?.textContent).toBe('icon')
    })

    test('prioritizes child over self when both match', () => {
      document.body.innerHTML = `
        <div bf-s="Parent_abc_s0">
          <div bf-s="Parent_abc_s0_s0">child</div>
        </div>
      `
      const scope = document.querySelector('[bf-s="Parent_abc_s0"]')!
      const [result] = $c(scope, 's0')
      expect(result?.textContent).toBe('child')
      expect(result).not.toBe(scope)
    })
  })
})

describe('$t', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  test('finds text node after comment marker', () => {
    document.body.innerHTML = `
      <div bf-s="Counter_abc"><!--bf:s0-->42<!--/--></div>
    `
    const scope = document.querySelector('[bf-s="Counter_abc"]')
    const [textNode] = $t(scope, 's0')
    expect(textNode).not.toBeNull()
    expect(textNode?.nodeValue).toBe('42')
  })

  test('creates text node when none exists after marker', () => {
    document.body.innerHTML = `
      <div bf-s="Counter_abc"><!--bf:s0--><!--/--></div>
    `
    const scope = document.querySelector('[bf-s="Counter_abc"]')
    const [textNode] = $t(scope, 's0')
    expect(textNode).not.toBeNull()
    expect(textNode?.nodeValue).toBe('')
  })

  test('null scope returns array of nulls', () => {
    const [t] = $t(null, 's0')
    expect(t).toBeNull()
  })

  test('returns null for missing marker', () => {
    document.body.innerHTML = `
      <div bf-s="Counter_abc">no markers here</div>
    `
    const scope = document.querySelector('[bf-s="Counter_abc"]')
    const [t] = $t(scope, 's0')
    expect(t).toBeNull()
  })

  test('does not find marker inside nested child scope', () => {
    document.body.innerHTML = `
      <div bf-s="Parent_abc">
        <div bf-s="Child_xyz"><!--bf:s0-->nested<!--/--></div>
      </div>
    `
    const scope = document.querySelector('[bf-s="Parent_abc"]')
    const [t] = $t(scope, 's0')
    expect(t).toBeNull()
  })

  test('finds ^-prefixed marker (parent-owned)', () => {
    document.body.innerHTML = `
      <div bf-s="Parent_abc">
        <div bf-s="Child_xyz"><!--bf:^s1-->owned<!--/--></div>
      </div>
    `
    const scope = document.querySelector('[bf-s="Parent_abc"]')
    const [textNode] = $t(scope, '^s1')
    expect(textNode).not.toBeNull()
    expect(textNode?.nodeValue).toBe('owned')
  })

  test('finds multiple text nodes in single TreeWalker pass', () => {
    document.body.innerHTML = `
      <div bf-s="Demo_abc">
        <p><!--bf:s0-->hello<!--/--></p>
        <p><!--bf:s1-->world<!--/--></p>
      </div>
    `
    const scope = document.querySelector('[bf-s="Demo_abc"]')
    const [t0, t1] = $t(scope, 's0', 's1')
    expect(t0?.nodeValue).toBe('hello')
    expect(t1?.nodeValue).toBe('world')
  })

  test('missing markers return null', () => {
    document.body.innerHTML = `
      <div bf-s="Demo_abc">
        <p><!--bf:s0-->found<!--/--></p>
      </div>
    `
    const scope = document.querySelector('[bf-s="Demo_abc"]')
    const [t0, t1] = $t(scope, 's0', 's1')
    expect(t0?.nodeValue).toBe('found')
    expect(t1).toBeNull()
  })

  test('creates text nodes when none exist after markers', () => {
    document.body.innerHTML = `
      <div bf-s="Demo_abc"><!--bf:s0--><!--/--><!--bf:s1--><!--/--></div>
    `
    const scope = document.querySelector('[bf-s="Demo_abc"]')
    const [t0, t1] = $t(scope, 's0', 's1')
    expect(t0).not.toBeNull()
    expect(t0?.nodeValue).toBe('')
    expect(t1).not.toBeNull()
    expect(t1?.nodeValue).toBe('')
  })
})

describe('qsa', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  test('self-match still returns the root when it matches the selector', () => {
    document.body.innerHTML = `<div bf-s="Demo_abc" bf="s4"></div>`
    const scope = document.querySelector('[bf-s="Demo_abc"]')!
    expect(qsa(scope, '[bf="s4"]')).toBe(scope)
  })

  test('finds a plain descendant slot with no nested child in the way', () => {
    document.body.innerHTML = `
      <div bf-s="Demo_abc">
        <span bf="s4"></span>
      </div>
    `
    const scope = document.querySelector('[bf-s="Demo_abc"]')!
    const target = document.querySelector('[bf="s4"]')
    expect(qsa(scope, '[bf="s4"]')).toBe(target)
  })

  test('#2316: skips a nested child component\'s coincidentally same-numbered slot', () => {
    // Mirrors EditorMain/WordTable: a parent scope's own bf="s4" slot
    // (page-meter-fill) collides with a nested child component's own
    // locally-numbered bf="s4" slot (WordTable's "Front" <th>), which
    // renders earlier in DOM order. qsa() must skip the child's element
    // and find the parent's own.
    document.body.innerHTML = `
      <section bf-s="EditorMain_abc">
        <div class="editor-body">
          <div class="word-table-wrap" bf-s="EditorMain_abc_s0">
            <table>
              <thead>
                <tr><th bf="s4">Front</th></tr>
              </thead>
            </table>
          </div>
          <div class="page-meter">
            <div class="page-meter-fill" bf="s4"></div>
          </div>
        </div>
      </section>
    `
    const scope = document.querySelector('[bf-s="EditorMain_abc"]')!
    const fill = document.querySelector('.page-meter-fill')
    const found = qsa(scope, '[bf="s4"]')
    expect(found).toBe(fill)
    expect(found?.className).toBe('page-meter-fill')
  })

  test('finds a slot after a nested child scope when both are present in DOM order', () => {
    document.body.innerHTML = `
      <section bf-s="Parent_abc">
        <div bf-s="Parent_abc_s0">
          <span bf="s1"></span>
        </div>
        <span bf="s2">own slot</span>
      </section>
    `
    const scope = document.querySelector('[bf-s="Parent_abc"]')!
    const own = document.querySelector('[bf="s2"]')
    expect(qsa(scope, '[bf="s2"]')).toBe(own)
  })

  test('#3324: finds a parent-owned slot forwarded into one of its receivers', () => {
    // A conditional branch forwards `<strong data-label={label()}>` as the
    // `children` of the component at slot s2: the element is parent-owned
    // (`^s1`) but renders inside that child's own bf-s scope.
    document.body.innerHTML = `
      <div bf-s="Parent_abc">
        <section bf-s="Parent_abc_s2" bf-h="Parent_abc" bf-m="s2">
          <strong bf="^s1" data-label="alpha">value</strong>
        </section>
      </div>
    `
    const scope = document.querySelector('[bf-s="Parent_abc"]')!
    const forwarded = document.querySelector('strong')
    expect(qsa(scope, '[bf="^s1"]', ['s2'])).toBe(forwarded)
    // Not a receiver the compiler named, or none named: nothing.
    expect(qsa(scope, '[bf="^s1"]', ['s5'])).toBeNull()
    expect(qsa(scope, '[bf="^s1"]')).toBeNull()
    // A plain (child-owned) id inside the nested scope stays isolated.
    expect(qsa(scope, '[bf="s1"]', ['s2'])).toBeNull()
  })

  test('#3324: receivers nested in the parent\'s own template resolve', () => {
    // `<Wrapper><Inner><strong/></Inner></Wrapper>` in Parent's template:
    // both receivers are Parent's (hosted by it, at slots s2 and s5).
    document.body.innerHTML = `
      <div bf-s="Parent_abc">
        <section bf-s="Parent_abc_s2" bf-h="Parent_abc" bf-m="s2">
          <aside bf-s="Parent_abc_s5" bf-h="Parent_abc" bf-m="s5">
            <strong bf="^s1">value</strong>
          </aside>
        </section>
      </div>
    `
    const scope = document.querySelector('[bf-s="Parent_abc"]')!
    expect(qsa(scope, '[bf="^s1"]', ['s2', 's5'])?.textContent).toBe('value')
  })

  test("#3324: never resolves a slot inside a receiver's own internal component", () => {
    // The receiver (slot s2) renders a component of its own (hosted by the
    // receiver) holding an independently authored `^s1`, before the
    // parent's forwarded `^s1`.
    document.body.innerHTML = `
      <div bf-s="Parent_abc">
        <section bf-s="Parent_abc_s2" bf-h="Parent_abc" bf-m="s2">
          <aside bf-s="Parent_abc_s2_s1" bf-h="Parent_abc_s2" bf-m="s1">
            <em bf="^s1">receiver's</em>
          </aside>
          <strong bf="^s1">parent's</strong>
        </section>
      </div>
    `
    const scope = document.querySelector('[bf-s="Parent_abc"]')!
    expect(qsa(scope, '[bf="^s1"]', ['s2'])?.textContent).toBe("parent's")
    document.querySelector('strong')!.remove()
    expect(qsa(scope, '[bf="^s1"]', ['s2'])).toBeNull()
  })

  test('#3324: a parent-owned slot outside nested scopes wins over a nested one', () => {
    document.body.innerHTML = `
      <div bf-s="Parent_abc">
        <section bf-s="Parent_abc_s0" bf-h="Parent_abc" bf-m="s0">
          <em bf="^s1">forwarded</em>
        </section>
        <strong bf="^s1">own</strong>
      </div>
    `
    const scope = document.querySelector('[bf-s="Parent_abc"]')!
    expect(qsa(scope, '[bf="^s1"]', ['s0'])?.textContent).toBe('own')
  })

  test("#3324: never resolves another component's same-numbered forwarded slot", () => {
    // `Other` (slot s0 of Parent) forwards its own `^s1` into a child of its
    // own, and a fragment-rooted receiver of Other's stamps its scope onto
    // another `^s1` (CSR shape); Parent forwards its `^s1` into the
    // component at slot s2. Only the latter is Parent's, whatever the order.
    document.body.innerHTML = `
      <div bf-s="Parent_abc">
        <article bf-s="Parent_abc_s0" bf-h="Parent_abc" bf-m="s0">
          <section bf-s="Parent_abc_s0_s3" bf-h="Parent_abc_s0" bf-m="s3">
            <em bf="^s1">other's</em>
          </section>
          <u bf="^s1" bf-s="Parent_abc_s0_s4" bf-h="Parent_abc_s0" bf-m="s4">other's</u>
          <i bf="^s1">other's, SSR passthrough</i>
        </article>
        <section bf-s="Parent_abc_s2" bf-h="Parent_abc" bf-m="s2">
          <strong bf="^s1">parent's</strong>
        </section>
      </div>
    `
    const scope = document.querySelector('[bf-s="Parent_abc"]')!
    expect(qsa(scope, '[bf="^s1"]', ['s2'])?.textContent).toBe("parent's")
    // With only the other component's forwarded slots present, nothing.
    document.querySelector('[bf-s="Parent_abc_s2"]')!.remove()
    expect(qsa(scope, '[bf="^s1"]', ['s2'])).toBeNull()
  })

  test('#3324: a fragment-rooted receiver stamped on the forwarded element itself', () => {
    document.body.innerHTML = `
      <div bf-s="Parent_abc">
        <mark bf="^s1" bf-s="Parent_abc_s2" bf-h="Parent_abc" bf-m="s2">own</mark>
      </div>
    `
    const scope = document.querySelector('[bf-s="Parent_abc"]')!
    expect(qsa(scope, '[bf="^s1"]', ['s2'])?.textContent).toBe('own')
  })

  test('#3695: a loop row matches its receivers against the authoring scope', () => {
    // A plain-element row (no bf-s of its own) and a row whose root is a
    // child component's scope: the forwarded `^s1` renders inside a
    // receiver hosted by Parent, not by the row root.
    document.body.innerHTML = `
      <div bf-s="Parent_abc">
        <div class="row">
          <section bf-s="Parent_abc_s2" bf-h="Parent_abc" bf-m="s2">
            <strong bf="^s1">plain row</strong>
          </section>
        </div>
        <span class="comp-row" bf-s="Chip_xyz" bf-h="Parent_abc" bf-m="s6">
          <section bf-s="Parent_abc_s5" bf-h="Parent_abc" bf-m="s5">
            <strong bf="^s4">component row</strong>
          </section>
        </span>
      </div>
    `
    const plainRow = document.querySelector('.row')!
    const compRow = document.querySelector('.comp-row')!
    expect(qsa(plainRow, '[bf="^s1"]', ['s2'], 'Parent_abc')?.textContent).toBe('plain row')
    expect(qsa(compRow, '[bf="^s4"]', ['s5'], 'Parent_abc')?.textContent).toBe('component row')
    // Without the host, the row root is no authoring scope: nothing.
    expect(qsa(plainRow, '[bf="^s1"]', ['s2'])).toBeNull()
    expect(qsa(compRow, '[bf="^s4"]', ['s5'])).toBeNull()
    // Another host, or a slot the compiler did not name: nothing.
    expect(qsa(plainRow, '[bf="^s1"]', ['s2'], 'Other_abc')).toBeNull()
    expect(qsa(compRow, '[bf="^s4"]', ['s7'], 'Parent_abc')).toBeNull()
  })

  test("#3695: a loop row never resolves a slot inside a receiver's own component or a host-less scope", () => {
    // The receiver (slot s2) holds a component of its own and a client-built
    // row of its own loop (no slot identity), each with an independently
    // authored `^s1`, before the parent's forwarded `^s1`.
    document.body.innerHTML = `
      <div bf-s="Parent_abc">
        <div class="row">
          <section bf-s="Parent_abc_s2" bf-h="Parent_abc" bf-m="s2">
            <aside bf-s="Parent_abc_s2_s1" bf-h="Parent_abc_s2" bf-m="s1"><em bf="^s1">receiver's</em></aside>
            <aside bf-s="Inner_rand"><em bf="^s1">receiver's row</em></aside>
            <strong bf="^s1">parent's</strong>
          </section>
        </div>
      </div>
    `
    const row = document.querySelector('.row')!
    expect(qsa(row, '[bf="^s1"]', ['s2'], 'Parent_abc')?.textContent).toBe("parent's")
    document.querySelector('strong')!.remove()
    expect(qsa(row, '[bf="^s1"]', ['s2'], 'Parent_abc')).toBeNull()
  })

  test('#3695: a fragment-rooted (comment-delimited) receiver matches by its ${host}_${slot} scope id', () => {
    // The receivers are fragment roots: no element carries their scope, a
    // `<!--bf-scope:-->` pair does. One is Parent's (`Parent_abc_s5`), the
    // other belongs to a different host.
    document.body.innerHTML = `
      <div bf-s="Parent_abc">
        <span class="own-row"><!--bf-scope:Parent_abc_s5|h=Parent_abc|m=s5--><span class="chip"><button bf="^s4">own</button></span><!--bf-/scope:Parent_abc_s5--></span>
        <span class="other-row"><!--bf-scope:Other_xyz_s5|h=Other_xyz|m=s5--><span class="chip"><button bf="^s4">other</button></span><!--bf-/scope:Other_xyz_s5--></span>
        <span class="nested-row"><!--bf-scope:Parent_abc_s5--><span class="chip"><!--bf-scope:Inner_rand--><b><button bf="^s4">inner</button></b><!--bf-/scope:Inner_rand--></span><!--bf-/scope:Parent_abc_s5--></span>
      </div>
    `
    const ownRow = document.querySelector('.own-row')!
    expect(qsa(ownRow, '[bf="^s4"]', ['s5'], 'Parent_abc')?.textContent).toBe('own')
    // A slot the compiler did not name, or another host: nothing.
    expect(qsa(ownRow, '[bf="^s4"]', ['s6'], 'Parent_abc')).toBeNull()
    expect(qsa(document.querySelector('.other-row')!, '[bf="^s4"]', ['s5'], 'Parent_abc')).toBeNull()
    // A receiver's own fragment-rooted component in between: nothing.
    expect(qsa(document.querySelector('.nested-row')!, '[bf="^s4"]', ['s5'], 'Parent_abc')).toBeNull()
  })

  // qsa() doubles as the child-scope-resolution lookup for compiled
  // component-loop / branch-nested-child code (feeding initChild()) — its
  // target legitimately carries bf-s itself. The nested-child-scope skip
  // above must reject only an *intermediate* bf-s between the candidate and
  // the search root, never the candidate's own bf-s, or these calls break.
  test('still finds a direct bf-s child scope by prefix selector (child-scope resolution)', () => {
    document.body.innerHTML = `
      <div bf-s="Parent_abc">
        <div bf-s="Counter_xyz">child content</div>
      </div>
    `
    const parent = document.querySelector('[bf-s="Parent_abc"]')!
    const child = document.querySelector('[bf-s="Counter_xyz"]')
    expect(qsa(parent, '[bf-s^="Counter_"]')).toBe(child)
  })

  test('finds a host-marked nested child via the [bf-h][bf-m] clause even when its own bf-s is a bare Name_rand (not "_sN"-suffixed)', () => {
    // Real compiled shape: a branch/component-loop nested child's bf-s is
    // its own generated id (not anchored to the parent's slot number), so
    // the comma selector's `[bf-s$="_sN"]` fallback clause doesn't match —
    // only the primary `[bf-h][bf-m]` clause does.
    document.body.innerHTML = `
      <div bf-s="Toggle_test">
        <div bf-s="ToggleItem_rc62ve" bf-h="Toggle_test" bf-m="s0">item</div>
      </div>
    `
    const scope = document.querySelector('[bf-s="Toggle_test"]')!
    const child = document.querySelector('[bf-s="ToggleItem_rc62ve"]')
    expect(qsa(scope, '[bf-h="Toggle_test"][bf-m="s0"], [bf-s$="_s0"]')).toBe(child)
  })
})

describe('$c — self-owner SSR-portal child (#3059)', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  test('finds a child component whose own root was SSR-placed at a portal outlet, outside the parent subtree', () => {
    // The exact shape `HonoAdapter.renderElement`'s `ssrPortalOwnerScope`
    // branch emits: the child's own root carries bf-s, so its client-side
    // `el.closest('[bf-s]')` ownerScope is ITSELF — `bf-po` is
    // self-referential (equal to the child's own bf-s), never the
    // parent's. `findInPortals`'s bare `[bf-po="<parentScopeId>"]` search
    // could never match this shape; `relocatedDescendants` (scope.ts)
    // finds it instead by the parent's `bf-h`.
    document.body.innerHTML = `
      <div bf-s="PopoverBasicDemo_test">
        <button bf-s="PopoverBasicDemo_test_s0" data-slot="popover-trigger">Open</button>
      </div>
      <div bf-h="PopoverBasicDemo_test" bf-m="s1" bf-s="PopoverBasicDemo_test_s1" bf-po="PopoverBasicDemo_test_s1" data-slot="popover-content"></div>
    `
    const scope = document.querySelector('[bf-s="PopoverBasicDemo_test"]')!
    const [trigger, content] = $c(scope, 's0', 's1')
    expect(trigger?.getAttribute('data-slot')).toBe('popover-trigger')
    expect(content).not.toBeNull()
    expect(content?.getAttribute('data-slot')).toBe('popover-content')
    expect(content).toBe(document.querySelector('[data-slot="popover-content"]'))
  })

  test('does not cross-match a self-owner portal child belonging to a DIFFERENT parent scope', () => {
    document.body.innerHTML = `
      <div bf-s="PopoverA_test"></div>
      <div bf-h="PopoverB_test" bf-m="s1" bf-s="PopoverB_test_s1" bf-po="PopoverB_test_s1" data-slot="popover-content"></div>
    `
    const scopeA = document.querySelector('[bf-s="PopoverA_test"]')!
    // PopoverA never declared a child at slot s1 — searching from its own
    // scope for "s1" must not accidentally pick up PopoverB's unrelated
    // portal-placed child just because `relocatedDescendants` widened the
    // search. The slot-ID suffix selector `[bf-s$="PopoverA_test_s1"]`
    // simply doesn't match PopoverB's child (`PopoverB_test_s1`), so the
    // fallback correctly returns null here — it widens WHERE the search
    // looks, not WHAT counts as a match.
    const [result] = $c(scopeA, 's1')
    expect(result).toBeNull()
  })
})

/**
 * `$()` resolving a `^`-prefixed parent-owned element slot inside a
 * relocated (SSR-portaled) descendant (#3059). Regression pin for the
 * click-handler half of the real repro: `DrawerFormDemo`'s `+`/`-` buttons
 * (`^`-prefixed element slots the demo forwards into `DrawerContent`) never
 * bound their click listeners once `DrawerContent` started rendering at the
 * `<BfPortals />` outlet instead of inline — `$(scope, '^s6', '^s9')`
 * resolved to `[null, null]`, silently. The text half of the same repro
 * (`{goal()}`) is pinned in `claim-slots.test.ts`.
 */
describe('$ — parent-owned element slot inside a relocated descendant (#3059)', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  test('resolves a ^-prefixed slot forwarded into a self-owner-portaled child', () => {
    document.body.innerHTML = `
      <div bf-s="A"></div>
      <div bf-s="A_s13" bf-h="A" bf-m="s13" bf-po="A_s13">
        <button bf="^s9" aria-label="Increase goal"></button>
      </div>
    `
    const scope = document.querySelector('[bf-s="A"]')!
    const [button] = $(scope, '^s9')
    expect(button).toBe(document.querySelector('[bf="^s9"]'))
  })

  test('does not cross-match a DIFFERENT instance\'s relocated child sharing the same slot id', () => {
    document.body.innerHTML = `
      <div bf-s="A"></div>
      <div bf-s="A_s13" bf-h="A" bf-m="s13" bf-po="A_s13"><button bf="^s9" id="a-button"></button></div>
      <div bf-s="B"></div>
      <div bf-s="B_s13" bf-h="B" bf-m="s13" bf-po="B_s13"><button bf="^s9" id="b-button"></button></div>
    `
    const scopeA = document.querySelector('[bf-s="A"]')!
    const [button] = $(scopeA, '^s9')
    expect(button?.id).toBe('a-button')
  })
})
