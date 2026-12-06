#!/usr/bin/env python3
"""BarefootJS + FastAPI example.

Python/FastAPI port of ../flask/app.py -- same runtime (JinjaBackend), same
route table, same session/child-renderer helpers, structured section-by-
section so the two files can be diffed side by side; only the Flask/WSGI ->
FastAPI/ASGI idiom differences change (async view functions, Starlette
Request/Response types, StaticFiles mounts instead of per-file static
routes, StreamingResponse + asyncio.sleep for SSE instead of a blocking
generator).

`lib` is populated by scripts/assemble-deps.ts at build time (used in the
container / CI); the workspace source dir is added to `sys.path` too so
local dev resolves without the assemble step. Either location works.
"""

from __future__ import annotations

import json as _json
import os
import random
import sys
import uuid
from pathlib import Path
from typing import Any, Callable, Optional

HERE = Path(__file__).resolve().parent
for candidate in (HERE / "lib", HERE.parent.parent / "packages" / "adapter-jinja" / "python"):
    p = str(candidate)
    if candidate.is_dir() and p not in sys.path:
        sys.path.insert(0, p)

import asyncio

import uvicorn
from fastapi import APIRouter, FastAPI, Request, Response
from fastapi.responses import JSONResponse, RedirectResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles

from barefootjs import BarefootJS
from barefootjs.backend_jinja import JinjaBackend
from barefootjs.runtime import _derive_stash_from_defaults, jinja_ident

# URL prefix the app is mounted under. Defaults to /integrations/fastapi so
# the app is deploy-ready for barefootjs.dev/integrations/fastapi.
BASE = os.environ.get("BASE_PATH", "/integrations/fastapi")
PORT = int(os.environ.get("PORT", "3009"))
# Mirrors app.psgi's `PLACK_ENV` dev/production switch (there is no
# FastAPI-native equivalent -- Uvicorn's own `--reload` only controls the
# process supervisor, not our hand-rolled Jinja Environment -- so we read a
# parity env var directly, same as flask/app.py's FLASK_ENV read).
DEV = os.environ.get("FASTAPI_ENV", "development") != "production"

app = FastAPI()

# One JinjaBackend renders every component from dist/templates. In dev the
# template cache is disabled (`cache_size=0`) so edits picked up by
# `bun run build:watch` render on the next request without a server restart
# -- the Python-runtime equivalent of app.psgi's `xslate_options => { cache =>
# $DEV ? 0 : 1 }`. There is no Python port of BarefootJS::DevReload (browser
# push on file change) yet -- see the workstream-I task report; auto_reload
# still means a restart-free edit loop, just without the client-side toast.
backend = JinjaBackend(
    paths=[str(HERE / "dist" / "templates")],
    environment_options={"auto_reload": True, "cache_size": 0 if DEV else 400},
)


def jbool(v: Any) -> bool:
    return bool(v)


# The build manifest -- a plain build artifact (dist/templates/manifest.json),
# not adapter internals -- lists each component's `ssrDefaults`: the set of
# signal/memo names an optional-prop-derived initial value needs BOUND (to
# the real prop, or to its default or `UNDEF`) in the render context. `register_child_renderer`
# via `register_components_from_manifest` derives this automatically for
# manifest-registered (`ui/*`) children; this integration's shared components
# aren't manifest-registered (see render_component's manual child wiring
# below), so root-level renders derive it themselves, the same way.
try:
    MANIFEST: dict[str, Any] = _json.loads((HERE / "dist" / "templates" / "manifest.json").read_text())
except FileNotFoundError:
    MANIFEST = {}

# The Vite-generated asset map (dist/bf-assets.json, written by
# `@barefootjs/jinja/vite`'s `afterEmit` hook) -- resolves a hand-written,
# non-component script entry's bundled URL (dev: Vite origin URL;
# production: content-hashed manifest path). Read once at process start,
# same rationale as MANIFEST above: Python has no compile step, so there is
# nothing to commit -- a fresh copy lands under gitignored dist/ on every
# build (dev AND production).
try:
    ASSETS: dict[str, str] = _json.loads((HERE / "dist" / "bf-assets.json").read_text())
except FileNotFoundError:
    ASSETS = {}

# The blog post corpus -- generated at build time by scripts/gen-blog-data.ts
# from ../shared/blog/posts.ts (the single TS source of truth the JS adapters
# import directly; this Python server reads the JSON mirror instead). See
# BLOG_DATA's use in the blog routes below.
try:
    BLOG_DATA: dict[str, Any] = _json.loads((HERE / "dist" / "blog-data.json").read_text())
except FileNotFoundError:
    BLOG_DATA = {"posts": [], "listItems": [], "allTags": []}


def stash_from_ssr_defaults(component: str, props: dict) -> dict:
    """The template stash a manifest entry's `ssrDefaults` derives for a
    root-level render, through the runtime's own seed
    (`barefootjs.runtime._derive_stash_from_defaults`, the one
    `register_child_renderer` uses for manifest-registered `ui/*` children;
    see the MANIFEST comment above for why root renders call it themselves).

    A signal whose initial value derives from an optional prop
    (`const [count] = createSignal(props.initial ?? 0)`) is seeded
    in-template from `initial`, and every declared prop is bound: a prop the
    caller passed keeps its value (`None` is JS `null`), an omitted one takes
    its default, or `UNDEF` (JS `undefined`) when it has none
    (spec/js-undefined-value.md, "Shared: the seed and the default").
    """
    entry = MANIFEST.get(component) or {}
    defaults = entry.get("ssrDefaults") or {}
    return _derive_stash_from_defaults(defaults, {jinja_ident(k): v for k, v in props.items()})


# ---------------------------------------------------------------------------
# Per-session in-memory todo storage (mirrors the Perl examples): each
# browser gets an opaque id via a $BASE-scoped cookie; SESSIONS keys on it so
# one visitor's list is never visible to another. LRU-bounded.
# ---------------------------------------------------------------------------
SESSION_COOKIE = "bf_session"
SESSION_TTL_SEC = 60 * 60 * 24 * 30
SESSION_STORE_MAX = 1000

SESSIONS: dict[str, dict[str, Any]] = {}
SESSION_ORDER: list[str] = []


def seed_todos() -> list[dict[str, Any]]:
    return [
        {"id": 1, "text": "Setup project", "done": False, "editing": False},
        {"id": 2, "text": "Create components", "done": False, "editing": False},
        {"id": 3, "text": "Write tests", "done": True, "editing": False},
    ]


def new_session_id() -> str:
    return uuid.uuid4().hex


def get_session(request: Request) -> tuple[dict[str, Any], Optional[str]]:
    """Returns (session, new_session_id_or_none). The caller sets the cookie
    on the response only when a new id was minted."""
    sid = request.cookies.get(SESSION_COOKIE)
    minted = None
    if not sid:
        sid = new_session_id()
        minted = sid
    if sid not in SESSIONS:
        SESSIONS[sid] = {"todos": seed_todos(), "next_id": 4}
        SESSION_ORDER.append(sid)
        while len(SESSION_ORDER) > SESSION_STORE_MAX:
            SESSIONS.pop(SESSION_ORDER.pop(0), None)
    else:
        SESSION_ORDER.remove(sid)
        SESSION_ORDER.append(sid)
    return SESSIONS[sid], minted


def with_session_cookie(response: Response, minted: Optional[str]) -> Response:
    if minted:
        response.set_cookie(
            SESSION_COOKIE, minted, max_age=SESSION_TTL_SEC, path=BASE,
            httponly=True, samesite="lax",
        )
    return response


# ---------------------------------------------------------------------------
# Rendering: build a per-request runtime, register child renderers, render
# the component template, and wrap the result in the page layout.
# ---------------------------------------------------------------------------
def rand_suffix() -> str:
    return uuid.uuid4().hex[:6]


def render_component(
    component: str,
    *,
    title: Optional[str] = None,
    heading: str = "",
    children: Optional[dict[str, str]] = None,
    signal_init: Optional[dict[str, Callable[[dict], dict]]] = None,
    props: Optional[dict] = None,
    stash: Optional[dict] = None,
    extra_css: str = "",
    back: Optional[str] = None,
) -> str:
    bf = BarefootJS(None, {"backend": backend})
    scope_id = f"{component}_{rand_suffix()}"
    bf._scope_id(scope_id)
    if props:
        bf._props(props)

    children = children or {}
    signal_init = signal_init or {}
    for child_slot, child_template in children.items():
        child_init = signal_init.get(child_slot)

        def make_renderer(child_template: str = child_template, child_init=child_init) -> Callable:
            def renderer(props: dict, caller: Optional[BarefootJS] = None) -> str:
                child_bf = BarefootJS(None, {"backend": backend})
                # Loop children carry no `_bf_slot`; fall back to template +
                # suffix so each instance gets a distinct scope id (client JS
                # finds children by scope). Slot children pin to
                # <parent>_<slot>.
                slot_id = props.pop("_bf_slot", None)
                child_bf._scope_id(f"{scope_id}_{slot_id}" if slot_id else f"{child_template}_{rand_suffix()}")
                child_bf._is_child(True)
                # Share the parent's script collector so a child's
                # register_script de-dupes against the page's existing
                # <script> set.
                child_bf._scripts(bf._scripts())
                child_bf._script_seen(bf._script_seen())
                # Shares the SAME list object as `_scripts` above (#3119):
                # an `ssrPortalOwnerScope`-flagged element (DialogContent,
                # DropdownMenuContent, PopoverContent, the explicit
                # `<Portal>` component) inside a hand-registered child like
                # this one needs to reach the SAME collector the page root
                # reads back via `bf.portals()` below.
                child_bf._portal_elements(bf._portal_elements())
                extra = child_init(props) if child_init else {}
                return backend.render_named(child_template, child_bf, {**props, **extra})

            return renderer

        bf.register_child_renderer(child_slot, make_renderer())

    ctx = {**stash_from_ssr_defaults(component, props or {}), **(stash or {})}
    body = backend.render_named(component, bf, ctx)
    return layout(
        title=title or f"{component} - BarefootJS",
        heading=heading,
        body=body,
        scripts=bf.scripts(),
        portals=bf.portals(),
        extra_css=extra_css,
        back=back,
    )


def layout(
    *, title: str, heading: str, body: str, scripts: str, portals: str = "", extra_css: str = "", back: Optional[str] = None,
) -> str:
    heading_html = f"<h1>{heading}</h1>" if heading else ""
    # Subpages link back to the example list ($BASE/); the list page itself
    # passes back='' to suppress the link (the header breadcrumb already
    # navigates up to /integrations).
    back_href = back if back is not None else f"{BASE}/"
    back_html = f'<p><a href="{back_href}">&larr; Back</a></p>' if back_href != "" else ""
    return f"""<!DOCTYPE html>
<html lang="en" class="dark">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>{title}</title>
    <link rel="stylesheet" href="{BASE}/styles/tokens.css">
    <link rel="stylesheet" href="{BASE}/styles/layout.css">
    <link rel="stylesheet" href="{BASE}/styles/components.css">
    <link rel="stylesheet" href="{BASE}/styles/todo-app.css">
    {extra_css}
</head>
<body>
    <header class="bf-header">
        <div class="bf-header-inner">
            <a href="https://barefootjs.dev" class="bf-header-logo" aria-label="BarefootJS">
                <span class="bf-header-logo-img" role="img" aria-hidden="true"></span>
            </a>
            <div class="bf-header-sep"></div>
            <nav class="bf-header-crumbs" aria-label="Breadcrumb">
                <a href="/integrations" class="bf-header-link">Integrations</a>
                <span class="bf-header-crumb-sep" aria-hidden="true">/</span>
                <span class="bf-header-current" aria-current="page">FastAPI</span>
            </nav>
        </div>
    </header>
    {heading_html}
    <div id="app">{body}</div>
    {back_html}
    {portals}
    {scripts}
</body>
</html>
"""


def html_response(html: str, status: int = 200) -> Response:
    return Response(content=html, status_code=status, media_type="text/html")


def json_response(data: Any, status: int = 200) -> Response:
    return JSONResponse(content=data, status_code=status)


# ---------------------------------------------------------------------------
# AI Chat dummy responses (streamed char-by-char over SSE).
# ---------------------------------------------------------------------------
AI_RESPONSES = [
    "[Dummy response] This text is streaming one character at a time via SSE. In production, replace /api/ai-chat with a real LLM API.",
    "[Dummy response] BarefootJS compiles JSX to Jinja2 templates + client JS. Signals drive reactivity on any backend.",
    "[Dummy response] SSE (Server-Sent Events) lets the server push data to the client over a single HTTP connection.",
    "[Dummy response] The Jinja backend runs under any ASGI app -- here Uvicorn streams each character with a 30ms delay.",
    "[Dummy response] Out-of-Order Streaming SSR and interactive SSE streaming are two different features of BarefootJS.",
]

# ---------------------------------------------------------------------------
# Routes -- FastAPI's `APIRouter(prefix=...)` handles the $BASE mount point
# for us (unlike app.psgi's hand-rolled regex router, Starlette's own routing
# table does the path matching); one async view function per route, mirroring
# app.psgi's `*_route` subs one-for-one. Handlers are `async def` even though
# the rendering path itself is sync CPU work (Jinja rendering, no I/O) --
# that keeps the shape uniform with the SSE route, which genuinely needs to
# be async (see ai_chat_stream below).
# ---------------------------------------------------------------------------
router = APIRouter(prefix=BASE)


# These routes never touch SESSIONS / the bf_session cookie, but a visitor
# who has EVER hit /todos in this integration still sends that cookie on
# every later request here (its Path is the whole integration base, not
# scoped to /todos -- see cache-control.ts). Setting Cache-Control explicitly
# opts them back into Workers Cache regardless of a stale session cookie,
# without weakening the shared helper's default for any route that doesn't
# opt in. Must match HTML_CACHE_CONTROL in
# integrations/shared/lib/cache-control.ts verbatim.
CACHEABLE_CACHE_CONTROL = "public, max-age=3600, stale-while-revalidate=86400"


def html_response_cached(html: str, status: int = 200) -> Response:
    response = html_response(html, status)
    response.headers["Cache-Control"] = CACHEABLE_CACHE_CONTROL
    return response


# Registered under both spellings so the bare `/integrations/fastapi` renders
# instead of being 307'd to the trailing-slash form: every other integration
# answers the bare path directly, the index page links to it, and a redirect
# would be an uncacheable round trip that wakes the Container (see
# cache-control.ts).
@router.get("")
@router.get("/")
async def home_route() -> Response:
    return html_response_cached(home_page())


@router.get("/counter")
async def counter_route() -> Response:
    return html_response_cached(render_component("Counter", heading="Counter Component"))


@router.get("/toggle")
async def toggle_route() -> Response:
    items = [
        {"label": "Setting 1", "defaultOn": True},
        {"label": "Setting 2", "defaultOn": False},
        {"label": "Setting 3", "defaultOn": False},
    ]
    return html_response_cached(
        render_component(
            "Toggle",
            heading="Toggle Component",
            children={"toggle_item": "ToggleItem"},
            props={"toggleItems": items},
            stash={"toggleItems": items},
        )
    )


@router.get("/form")
async def form_route() -> Response:
    return html_response_cached(render_component("Form", heading="Form Example", props={}, stash={"accepted": False}))


@router.get("/reactive-props")
async def reactive_props_route() -> Response:
    return html_response_cached(
        render_component(
            "ReactiveProps",
            heading="Reactive Props Test",
            children={"reactive_child": "ReactiveChild"},
            props={},
            stash={"count": 0, "doubled": 0},
        )
    )


# A server component with client islands (#4100): `ServerIslands` has no
# "use client", so `token` and `user.email` stay on the server. Only the
# values it passes to its client children are sent.
@router.get("/server-islands")
async def server_islands_route() -> Response:
    props = {
        "token": "tok_4100_SECRET",
        "user": {"name": "Ada", "email": "ada@example.test"},
        "theme": "dark",
        "items": [
            {"id": "a", "label": "first", "count": 10},
            {"id": "b", "label": "second", "count": 20},
            {"id": "c", "label": "third", "count": 30},
        ],
    }
    return html_response_cached(
        render_component(
            "ServerIslands",
            heading="Server component with client islands",
            children={
                "island_counter": "IslandCounter",
                "island_theme_provider": "IslandThemeProvider",
                "island_theme_label": "IslandThemeLabel",
                "island_dialog": "IslandDialog",
                "server_islands_note": "ServerIslandsNote",
            },
            stash=props,
        )
    )


@router.get("/props-reactivity")
async def props_reactivity_route() -> Response:
    # Not in the task's headline route list, but required: the shared
    # `reactive-props.spec.ts` e2e suite (imported wholesale, like every
    # other adapter integration) has a "Props Access" describe block that
    # navigates to `${baseUrl}/props-reactivity` -- see
    # integrations/shared/e2e/reactive-props.spec.ts. No `signal_init`
    # override is needed here (unlike app.psgi's Kolon port): PropsStyleChild
    # / DestructuredStyleChild's compiled templates already derive
    # `displayValue` in-template (`{% set displayValue = value * 10 %}`).
    return html_response_cached(
        render_component(
            "PropsReactivityComparison",
            heading="Props Reactivity Comparison",
            children={
                "props_style_child": "PropsStyleChild",
                "destructured_style_child": "DestructuredStyleChild",
            },
            props={},
            stash={"count": 1},
        )
    )


@router.get("/conditional-return")
@router.get("/conditional-return-link")
async def conditional_return_route(request: Request) -> Response:
    variant = "link" if request.url.path.endswith("-link") else ""
    return html_response_cached(
        render_component(
            "ConditionalReturn",
            heading="Conditional Return Example" + (" (Link)" if variant else ""),
            props={"variant": variant},
            stash={"variant": variant, "count": 0},
        )
    )


@router.get("/portal")
async def portal_route() -> Response:
    return html_response_cached(render_component("PortalExample", heading="Portal Example", props={}, stash={"open": False}))


@router.get("/ai-chat")
async def ai_chat_route() -> Response:
    return html_response_cached(
        render_component(
            "AIChatInteractive",
            title="AI Chat -- SSE Streaming (FastAPI)",
            heading="AI Chat -- SSE Streaming",
            stash={"messages": [], "input": "", "streamingText": "", "isStreaming": False},
            extra_css=f'<link rel="stylesheet" href="{BASE}/styles/ai-chat.css">',
        )
    )


@router.get("/todos")
@router.get("/todos-ssr")
async def todos_route(request: Request) -> Response:
    session, minted = get_session(request)
    todos = [dict(t) for t in session["todos"]]
    done = sum(1 for t in todos if t["done"])
    component = "TodoAppSSR" if request.url.path.endswith("-ssr") else "TodoApp"
    html = render_component(
        component,
        children={"todo_item": "TodoItem"},
        props={"initialTodos": todos},
        stash={"todos": todos, "newText": "", "filter": "all", "doneCount": done},
    )
    return with_session_cookie(html_response(html), minted)


@router.get("/todos-query")
async def todos_query_route(request: Request) -> Response:
    """The createQuery / createMutation todo app. `initialTodos` seeds its
    query (mode A): the list is rendered here, and the client sends no
    request on mount. Writes go through the API below and re-fetch the list.
    Each QueryTodoItem row takes only `todo`; its `editing` / `draft`
    signals are seeded from the manifest's ssrDefaults."""
    session, minted = get_session(request)
    todos = [dict(t) for t in session["todos"]]
    html = render_component(
        "QueryTodoApp",
        title="TodoMVC (createQuery) - BarefootJS",
        children={"query_todo_item": "QueryTodoItem"},
        signal_init={"query_todo_item": lambda p: stash_from_ssr_defaults("QueryTodoItem", p)},
        props={"initialTodos": todos},
        stash={"newText": "", "filter": "all"},
    )
    return with_session_cookie(html_response(html), minted)


# --- todo REST API handlers ---
@router.get("/api/todos")
async def api_todos_list(request: Request) -> Response:
    session, minted = get_session(request)
    return with_session_cookie(json_response(session["todos"]), minted)


@router.post("/api/todos")
async def api_todos_create(request: Request) -> Response:
    session, minted = get_session(request)
    try:
        body = await request.json()
    except _json.JSONDecodeError:
        body = {}
    todo = {"id": session["next_id"], "text": body.get("text"), "done": False, "editing": False}
    session["next_id"] += 1
    session["todos"].append(todo)
    return with_session_cookie(json_response(todo, 201), minted)


# The two list-wide writes of /todos-query ("toggle all", "clear
# completed"), one request each. Registered before the `{todo_id}` routes,
# which would otherwise match `completed` (and reject it as a non-int).
@router.put("/api/todos")
async def api_todos_set_all_done(request: Request) -> Response:
    session, _minted = get_session(request)
    try:
        body = await request.json()
    except _json.JSONDecodeError:
        body = {}
    done = jbool(body.get("done"))
    for todo in session["todos"]:
        todo["done"] = done
    return json_response(session["todos"])


@router.delete("/api/todos/completed")
async def api_todos_clear_completed(request: Request) -> Response:
    session, _minted = get_session(request)
    session["todos"] = [t for t in session["todos"] if not t["done"]]
    return Response(status_code=204)


@router.put("/api/todos/{todo_id}")
async def api_todos_update(todo_id: int, request: Request) -> Response:
    session, _minted = get_session(request)
    try:
        body = await request.json()
    except _json.JSONDecodeError:
        body = {}
    for todo in session["todos"]:
        if todo["id"] != todo_id:
            continue
        if "text" in body:
            todo["text"] = body["text"]
        if "done" in body:
            todo["done"] = jbool(body["done"])
        return json_response(todo)
    return json_response({"error": "not found"}, 404)


@router.delete("/api/todos/{todo_id}")
async def api_todos_delete(todo_id: int, request: Request) -> Response:
    session, _minted = get_session(request)
    session["todos"] = [t for t in session["todos"] if t["id"] != todo_id]
    return Response(status_code=204)


@router.post("/api/todos/reset")
async def api_todos_reset(request: Request) -> Response:
    session, minted = get_session(request)
    session["todos"] = seed_todos()
    session["next_id"] = 4
    return with_session_cookie(Response(content="ok", media_type="text/plain"), minted)


# Char-by-char SSE stream. Unlike Flask's threaded dev server (which needs a
# worker thread per blocking `time.sleep`), Uvicorn's single-threaded async
# event loop means this generator MUST await `asyncio.sleep` rather than call
# the blocking `time.sleep` -- a blocking sleep here would stall every other
# in-flight request on the same worker for the life of the stream. This is
# the FastAPI-specific deviation from app.py's Flask counterpart: async def
# generator + asyncio.sleep instead of a sync generator + threaded=True.
@router.get("/api/ai-chat")
async def ai_chat_stream() -> StreamingResponse:
    text = random.choice(AI_RESPONSES)

    async def generate():
        for ch in text:
            yield f"data: {_json.dumps(ch)}\n\n"
            await asyncio.sleep(0.03)
        yield "data: [DONE]\n\n"

    return StreamingResponse(
        generate(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache"},
    )


# ---------------------------------------------------------------------------
# Blog -- the @barefootjs/router showcase (FastAPI/Jinja2).
#
# Port of ../flask/app.py's blog section -- same runtime (JinjaBackend), same
# helpers (`_register_blog_child`, `blog_island`, `blog_page`), same route
# table, structured section-by-section so the two files can be diffed side
# by side; only the Flask/WSGI -> FastAPI/ASGI idiom differences change
# (async view functions, `request.query_params` instead of `request.args`).
# The client router (client/router-entry.ts, its bundled URL resolved into
# ASSETS["RouterEntry"]) swaps only the content region.
#
# No import map is needed (unlike the pre-Vite build): the router bundle's
# `@barefootjs/client/runtime` import and every compiled island's own
# `@barefootjs/client` import are ordinary ESM imports Rollup/Vite resolve
# through their real module graph, collapsing into ONE shared chunk (build)
# or ONE cached module (dev) automatically -- a single reactive runtime
# instance without any hand-wired specifier redirection. That this
# hand-written wiring could simply be deleted is the point of the
# Vite-based design, not an incidental cleanup.
#
# There is no special server-side "partial navigation" endpoint: the router
# (packages/router/src/router.ts) fetches a full HTML page for every
# navigation and diffs `[bf-region]` boundaries client-side, so every blog
# route below just returns a normal HTML document -- the same "any backend,
# zero cooperation" point the other adapters' blog ports make.
#
# searchParams() SSR (#2076): PostList imports `createSearchParams()`, and
# simple memos derived directly from it now SSR-compute in-template (see
# search-params-derived-memo / search-params-derived-filter in
# packages/adapter-tests/fixtures). PostList's own `params` memo returns an
# OBJECT (`{ sort, tag }`) built through a helper function (`asSortKey`), and
# `sortClass`/`tagClass` are plain functions called with different literal
# arguments per link -- shapes the seed plan does not lower (the manifest's
# `ssrDefaults` for PostList shows `params`/`visible` as `null`, i.e. still
# caller-provided). We seed `params` from the request query (validated the
# same way the client's `asSortKey` would) and `visible` with the full list;
# the client re-derives the sorted/filtered list + active sort/tag highlight
# from `searchParams()` on hydration. This is the `stash_from_ssr_defaults`-
# adjacent "render-context derivation" the task calls out as sanctioned --
# not a workaround, just supplying what the static extractor cannot.
# ---------------------------------------------------------------------------
BLOG_SORT_KEYS = ("date", "title", "tag")


def as_sort_key(raw: Optional[str]) -> str:
    """Mirrors PostList's `asSortKey`: an unknown/absent `?sort=` falls back
    to 'date' so the SSR row order always matches a valid post-hydration
    state."""
    return raw if raw in BLOG_SORT_KEYS else "date"


def _register_blog_child(
    parent_bf: BarefootJS, slot: str, component: str, extra_seed: Optional[dict] = None,
) -> None:
    """Register a renderer for a flat (non-`ui/*`) child component from the
    build manifest (`post_list_item` -> PostListItem, `reader_toolbar` ->
    ReaderToolbar): a fresh child scope chained off the caller's slot, the
    shared script collector + renderer registry, and the manifest's
    ssrDefaults seeded (caller prop wins)."""
    entry = MANIFEST.get(component)
    if not entry:
        return
    defaults = entry.get("ssrDefaults")

    def make_renderer(
        component: str = component, defaults: Optional[dict] = defaults, extra_seed: dict = extra_seed or {},
    ) -> Callable:
        def renderer(props: dict, caller: Optional[BarefootJS] = None) -> str:
            host = caller or parent_bf
            host_scope = host._scope_id()
            child = BarefootJS(None, {"backend": backend})
            slot_id = props.pop("_bf_slot", None)
            data_key = props.pop("key", None)
            if data_key is not None:
                child._data_key(data_key)
            child._scope_id(f"{host_scope}_{slot_id}" if slot_id else f"{component}_{rand_suffix()}")
            child._is_child(True)
            if slot_id:
                child._bf_parent(host_scope)
                child._bf_mount(slot_id)
            child._child_renderers(parent_bf._child_renderers())
            child._scripts(parent_bf._scripts())
            child._script_seen(parent_bf._script_seen())
            # Shares the SAME list object as `_scripts` above (#3119) so a
            # portal-owning element nested inside this child reaches the
            # same collector the page root reads back via `root.portals()`.
            child._portal_elements(parent_bf._portal_elements())
            extra = stash_from_ssr_defaults(component, props) if defaults else {}
            return backend.render_named(component, child, {**extra, **extra_seed, **props})

        return renderer

    parent_bf.register_child_renderer(slot, make_renderer())


def blog_island(
    root: BarefootJS,
    component: str,
    props: Optional[dict] = None,
    extra: Optional[dict] = None,
    children: Optional[dict] = None,
) -> str:
    """Render one top-level island to an HTML string, sharing `root`'s script
    collector + renderer registry so islands compose into one page.

        props    -- client props (-> bf-p, so the client hydration sees them,
                    AND template vars)
        extra    -- SSR-only template vars (derived memo / getter values not
                    lowered)
        children -- slot key -> child template name, or (template, extra_seed)
    """
    props = props or {}
    extra = extra or {}
    children = children or {}
    bf = BarefootJS(None, {"backend": backend})
    bf._scope_id(f"{component}_{rand_suffix()}")
    if props:
        bf._props(props)
    bf._scripts(root._scripts())
    bf._script_seen(root._script_seen())
    bf._child_renderers(root._child_renderers())
    # Shares the SAME list object as `_scripts` above (#3119): an
    # `ssrPortalOwnerScope`-flagged element inside this island needs to
    # reach the SAME collector `blog_page` reads back via `root.portals()`.
    bf._portal_elements(root._portal_elements())
    for slot, spec in children.items():
        template_name, seed = spec if isinstance(spec, tuple) else (spec, {})
        _register_blog_child(bf, slot, template_name, seed)
    seed = stash_from_ssr_defaults(component, props)
    return backend.render_named(component, bf, {**seed, **props, **extra})


def blog_page(root: BarefootJS, title: str, base: str, content_html: str) -> str:
    """Assemble the region-shell page around already-rendered content HTML.
    `root` is the request-scoped runtime whose script collector the content
    islands (and the shell islands rendered here) all share."""
    theme = blog_island(root, "ThemeToggle")
    sidebar = blog_island(root, "Sidebar")
    shell = blog_island(
        root, "PageShell",
        {},                                              # no client props
        {"children": backend.mark_raw(content_html)},     # SSR-only: page content
        {"reader_toolbar": "ReaderToolbar"},
    )
    scripts = root.scripts()
    # #3119: `root` is the shared render-tree anchor every island above
    # closes over, so an `ssrPortalOwnerScope`-flagged element anywhere in
    # that tree registers its markup with `root` rather than returning it
    # inline -- flush it here (same outlet `layout()` above now wires in)
    # or it would be silently dropped from the page instead of rendered.
    portals = root.portals()
    router_entry = ASSETS.get("RouterEntry", "")
    esc_title = title.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    return f"""<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>{esc_title}</title>
<link rel="stylesheet" href="{BASE}/styles/blog.css">
</head>
<body>
<header class="shell">
<a class="shell-brand" href="{base}">\U0001F4F0 Barefoot Blog</a>
<div class="shell-island">{theme}</div>
</header>
<div class="layout">
<aside bf-region="nav:0">{sidebar}</aside>
<main>{shell}</main>
</div>
{portals}
{scripts}
<script type="module" src="{router_entry}"></script>
</body>
</html>
"""


@router.get("/blog")
async def blog_index_route(request: Request) -> Response:
    root = BarefootJS(None, {"backend": backend})
    base = f"{BASE}/blog"
    sort = as_sort_key(request.query_params.get("sort"))
    tag = request.query_params.get("tag") or ""
    items = BLOG_DATA["listItems"]
    post_list = blog_island(
        root, "PostList",
        # Client props (-> bf-p): `visible()` re-derives from these on every
        # `searchParams()` change, so they must reach the client.
        {"items": items, "tags": BLOG_DATA["allTags"], "base": base},
        {
            # SSR-only derived values -- see the blog section docstring above
            # for why these can't be lowered in-template. `params` from the
            # request query (correct server-side labels); `visible` falls
            # back to the full list. `sortClass`/`tagClass`/`root` are the
            # neutral defaults the compiled template's collapsed per-link
            # getters share -- the client sets the correct active
            # highlight + hrefs from searchParams.
            "params": {"sort": sort, "tag": tag},
            "visible": items,
            "sortClass": "sort",
            "root": base,
            "tagClass": "tag",
        },
        {"post_list_item": "PostListItem"},
    )
    now = blog_island(root, "NowPlaying", {}, {"Math": {"min": 0}})
    title = f"#{tag} — Barefoot Blog" if tag else "Barefoot Blog — Latest posts"
    return html_response_cached(blog_page(root, title, base, post_list + now))


@router.get("/blog/posts/{slug}")
async def blog_post_route(slug: str) -> Response:
    # Sort newest-first (the index's default display order) so the article
    # pager walks down the list the reader is browsing; the corpus is
    # authored oldest-first.
    posts = sorted(BLOG_DATA["posts"], key=lambda p: p["date"], reverse=True)
    idx = next((i for i, p in enumerate(posts) if p["slug"] == slug), None)
    if idx is None:
        return Response(content="Not Found", status_code=404, media_type="text/plain")
    p = posts[idx]
    prev_post = posts[idx - 1] if idx > 0 else None
    next_post = posts[idx + 1] if idx < len(posts) - 1 else None
    base = f"{BASE}/blog"
    root = BarefootJS(None, {"backend": backend})
    # The whole article is the shared <PostArticle> island; the interactive
    # widgets are its nested children (NowPlaying needs Math seeded).
    content = blog_island(
        root, "PostArticle",
        {
            "slug": p["slug"], "title": p["title"], "date": p["date"],
            "tags": p["tags"], "body": p["body"],
            "position": idx + 1, "total": len(posts), "base": base,
            "prevSlug": prev_post["slug"] if prev_post else None,
            "prevTitle": prev_post["title"] if prev_post else None,
            "nextSlug": next_post["slug"] if next_post else None,
            "nextTitle": next_post["title"] if next_post else None,
        },
        {},
        {
            "like_button": "LikeButton",
            "reading_timer": "ReadingTimer",
            "now_playing": ("NowPlaying", {"Math": {"min": 0}}),
        },
    )
    return html_response_cached(blog_page(root, f"{p['title']} — Barefoot Blog", base, content))


def home_page() -> str:
    body = f"""<p>This example renders the same shared JSX components with Jinja2
under a plain FastAPI app.</p>
<ul>
    <li><a href="{BASE}/counter">Counter</a></li>
    <li><a href="{BASE}/toggle">Toggle</a></li>
    <li><a href="{BASE}/server-islands">Server component with client islands</a></li>
    <li><a href="{BASE}/todos">Todo (@client)</a></li>
    <li><a href="{BASE}/todos-ssr">Todo (no @client markers)</a></li>
    <li><a href="{BASE}/todos-query">Todo (createQuery / createMutation)</a></li>
    <li><a href="{BASE}/ai-chat">AI Chat (SSE Streaming)</a></li>
    <li><a href="{BASE}/blog">Blog (@barefootjs/router - partial navigation)</a></li>
</ul>
"""
    return layout(
        title="BarefootJS + FastAPI Example",
        heading="BarefootJS + FastAPI Example",
        back="",
        scripts="",
        body=body,
    )


app.include_router(router)

# --- static assets: dist/client + dist/styles, mounted under $BASE ---
# StaticFiles mounts (Starlette sub-apps) rather than per-file routes like
# Flask's `send_from_directory` view functions -- FastAPI's idiomatic way to
# serve a directory tree.
app.mount(f"{BASE}/client", StaticFiles(directory=str(HERE / "dist" / "client")), name="client")
app.mount(f"{BASE}/styles", StaticFiles(directory=str(HERE / "dist" / "styles")), name="styles")


# A bare-root request redirects into the base path (mirrors app.psgi's
# `mount '/' => sub { [302, [Location => "$BASE/"], []] }`).
@app.get("/")
async def root_redirect() -> Response:
    return RedirectResponse(url=BASE)


if __name__ == "__main__":
    # `FASTAPI_DEBUG=1` (set by `bun run dev` / Dockerfile.dev) turns on
    # Uvicorn's `--reload` file watcher, which restarts the process on
    # app.py / lib changes -- the Python analogue of Starman's `plackup -R`
    # / Werkzeug's stat reloader. Reload mode requires passing an import
    # string rather than the live `app` object, so branch on it.
    watch = os.environ.get("FASTAPI_DEBUG", "0") == "1"
    if watch:
        uvicorn.run("app:app", host="0.0.0.0", port=PORT, reload=True)
    else:
        # `proxy_headers` is on by default but only trusted from 127.0.0.1, so
        # the Worker's `X-Forwarded-Proto` is ignored and Starlette builds
        # redirect Locations as plain http -- the browser then gets bounced
        # from http to https, an extra round trip.
        #
        # This is a wider grant than flask's `ProxyFix(x_proto=1, x_host=1)`
        # for the same problem, which caps trust at one hop: uvicorn has no
        # hop-count equivalent, and the proxy's address inside a Cloudflare
        # Container is not a documented constant to name here. What makes it
        # safe is the topology -- the Container publishes no ports, so the
        # Worker's proxy is the only peer that can open a connection at all.
        uvicorn.run(app, host="0.0.0.0", port=PORT, forwarded_allow_ips="*")
