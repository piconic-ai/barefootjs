/**
 * BarefootJS - Core Types
 *
 * Shared type definitions for component initialization and registration.
 */

/**
 * Component init function type.
 * Takes the scope element and props, initializes the component
 * by setting up event handlers, effects, and reactive bindings.
 */
export type InitFn = (scope: Element, props: Record<string, unknown>, templateProps?: Record<string, unknown>) => void

/**
 * Component definition.
 * Bundles the init function with optional template and scope metadata.
 */
export interface ComponentDef {
  /** Leave unused template getters unread so init can evaluate its snapshots in source order. */
  lazyTemplateProps?: boolean
  /** Pass captured template values to init for local destructuring snapshots. */
  shareTemplateProps?: boolean
  /** Component name (e.g., 'Counter'). Used for scope ID generation. */
  name?: string
  /** Init function that hydrates a scope element */
  init: InitFn
  /**
   * Template function for client-side component creation. A `keyRelay`
   * template also takes the caller's row key and renders it itself.
   */
  template?: (props: Record<string, unknown>, key?: string | number) => string
  /**
   * When true, this component's scope has no `bf-s`-carrying element of
   * its own — a proxy element stands in for it. Set for TWO distinct
   * shapes (see `fragmentRoot` below, which tells them apart):
   *   - a genuine fragment root (`<>...</>`), where the proxy is the
   *     fragment's own rendered content;
   *   - a root that is itself a single child component call, where the
   *     proxy is that child's own already-scoped element (#2649).
   */
  comment?: boolean
  /**
   * True only for the genuine-fragment-root shape of `comment` above
   * (`ir.root.type === 'fragment'`) — never for the root-is-a-child-call
   * shape. `materializeComponent` (component.ts) uses this to decide
   * whether a CSR mount must generate its OWN scope id (fragment root: yes,
   * so nested `renderChild()` calls get parent-prefixed naming matching
   * SSR/hydrate) or leave the scope id null to avoid overwriting the
   * child's own (#2649's shape, #2722).
   */
  fragmentRoot?: boolean
  /**
   * True for a stateless component whose root is a transparent fragment
   * (`<>{children}</>`). SSR renders such a root with no scope marker at
   * all — no `bf-s` element attribute and no `<!--bf-scope:-->` comment —
   * so `renderChild()` must emit its markup as-is rather than stamping
   * `bf-s` / `bf-h` / `bf-m` onto the caller's content (#3355).
   */
  transparent?: boolean
  /**
   * True when the template renders the caller's row key (`data-key`) itself,
   * on the elements SSR renders it on, and so takes the key as its second
   * argument (#4054). Without it the runtime stamps the key onto the first
   * element of the rendered markup, which is where SSR renders it for every
   * other shape. A component whose first element comes from a child
   * component (`return <Kid />`) or from the caller's children
   * (`<>{props.children}</>`) is one of these: SSR renders no key on that
   * element.
   */
  keyRelay?: boolean
}
