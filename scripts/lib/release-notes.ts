// Release notes for the native-registry dists (CPAN, RubyGems, PyPI,
// Packagist, …), derived from the one place they are written down.
//
// Every package that ships to a native registry shares its directory with an
// npm package, and the "Version Packages" PR that Changesets opens writes that
// package's `CHANGELOG.md` section from the merged changesets. That section is
// the release note: this module reads it back as structure and renders it in
// the shape each registry reads, so no registry carries a second, hand-kept
// copy that can drift from (or, as CPAN's `Changes` did, never get) the text.
//
// The parser only understands the Markdown the default `@changesets/cli`
// changelog writer emits (`.changeset/config.json`):
//
//   ## 0.42.0
//
//   ### Minor Changes
//
//   - 93ccd4c: First line of the changeset.
//
//     Continuation paragraphs and nested lists, indented by two spaces.
//
//   ### Patch Changes
//
//   - Updated dependencies [93ccd4c]
//     - @barefootjs/shared@0.42.0
//
//   ## 0.41.3
//
//   No changes in this release.
//
// Item text is carried through verbatim (Markdown, code fences and nested
// lists included) and never rewrapped, so nothing a changeset author wrote is
// reflowed into something else.

export interface ReleaseNoteGroup {
  /** The changeset bump heading, e.g. `Minor Changes`. */
  heading: string;
  /** One entry per changeset; each is its lines, hash prefix removed. */
  items: string[][];
  /** The short hash each item was prefixed with, parallel to `items`. */
  commits: (string | undefined)[];
}

export interface ReleaseNotes {
  version: string;
  groups: ReleaseNoteGroup[];
  /** Free text directly under the version heading (`No changes in this release.`). */
  notes: string[];
}

/**
 * Parse a Changesets `CHANGELOG.md` into its release sections, keyed by
 * version, in file order (newest first).
 */
export function parseChangesetsChangelog(markdown: string): Map<string, ReleaseNotes> {
  const releases = new Map<string, ReleaseNotes>();
  let release: ReleaseNotes | undefined;
  let group: ReleaseNoteGroup | undefined;
  let item: string[] | undefined;

  for (const line of markdown.split(/\r?\n/)) {
    if (line.startsWith('## ')) {
      release = { version: line.slice(3).trim(), groups: [], notes: [] };
      releases.set(release.version, release);
      group = undefined;
      item = undefined;
      continue;
    }
    if (!release) continue;
    if (line.startsWith('### ')) {
      group = { heading: line.slice(4).trim(), items: [], commits: [] };
      release.groups.push(group);
      item = undefined;
      continue;
    }
    if (group && line.startsWith('- ')) {
      const { commit, text } = splitCommitPrefix(line.slice(2));
      item = [text];
      group.items.push(item);
      group.commits.push(commit);
      continue;
    }
    if (item) {
      // Everything up to the next item or heading belongs to this item.
      // Changesets indents a changeset's lines by two spaces, but a line the
      // author wrapped inside inline code or a tag can reach the file
      // unindented (a Markdown lazy continuation); it still continues the item.
      item.push(line.trim() === '' ? '' : line.startsWith('  ') ? line.slice(2) : line);
      continue;
    }
    if (line.trim() !== '') release.notes.push(line.trim());
  }

  for (const r of releases.values()) {
    for (const g of r.groups) {
      for (const lines of g.items) trimTrailingBlankLines(lines);
    }
  }
  return releases;
}

/** `93ccd4c: Add …` → `93ccd4c` and `Add …` (the short hash Changesets prefixes). */
function splitCommitPrefix(text: string): { commit?: string; text: string } {
  const colon = text.indexOf(': ');
  if (colon < 7 || colon > 40) return { text };
  const head = text.slice(0, colon);
  for (const ch of head) {
    if (!('0123456789abcdef'.includes(ch))) return { text };
  }
  return { commit: head, text: text.slice(colon + 2) };
}

function trimTrailingBlankLines(lines: string[]): void {
  while (lines.length > 1 && lines[lines.length - 1].trim() === '') lines.pop();
}

/**
 * Items that only record npm workspace dependency bumps: `Updated
 * dependencies [hash]` with a nested list, or a bare `@barefootjs/shared@1.2.3`
 * line, which Changesets writes for a package bumped in lockstep with the
 * fixed group. They describe the npm package graph, not the dist on the
 * native registry, so the native notes drop them.
 */
function isDependencyBump(item: string[]): boolean {
  const first = item[0];
  return first.startsWith('Updated dependencies') || (item.length === 1 && NPM_PACKAGE_AT_VERSION.test(first));
}

const NPM_PACKAGE_AT_VERSION = /^(@[a-z0-9-]+\/)?[a-z0-9-]+@\d+\.\d+\.\d+\S*$/;

/** Same release, with the npm-only dependency-bump items removed. */
export function withoutDependencyBumps(notes: ReleaseNotes): ReleaseNotes {
  const groups = notes.groups
    .map((g) => {
      const keep = g.items.map((i) => !isDependencyBump(i));
      return {
        heading: g.heading,
        items: g.items.filter((_, n) => keep[n]),
        commits: g.commits.filter((_, n) => keep[n]),
      };
    })
    .filter((g) => g.items.length > 0);
  return { version: notes.version, groups, notes: notes.notes };
}

export const LOCKSTEP_NOTE =
  'No changes in this dist. Version bumped in lockstep with the other BarefootJS packages.';

/**
 * Render one release as the body of a CPAN `Changes` entry (CPAN::Changes
 * spec: `[Group]` headings and `-` items, indented under the version line).
 * Always returns at least one line, so every released version says something.
 */
export function renderCpanChangesBody(notes: ReleaseNotes): string[] {
  const release = withoutDependencyBumps(notes);
  const out: string[] = [];
  for (const g of release.groups) {
    out.push(`    [${g.heading}]`);
    for (const item of g.items) {
      out.push(`    - ${item[0]}`);
      for (const line of item.slice(1)) out.push(line === '' ? '' : `      ${line}`);
    }
  }
  if (out.length === 0) out.push(`    - ${LOCKSTEP_NOTE}`);
  return out;
}

const CHANGES_RELEASE_LINE = /^(\S+) - \d{4}-\d{2}-\d{2}$/;

/**
 * Fill the body of every release in a CPAN `Changes` file whose body is empty
 * with its notes from `changelog`. A release that already has a body (written
 * by hand, or filled by an earlier run) is kept as it is, so the call is
 * idempotent and never overwrites prose. A release the changelog does not
 * know is left empty.
 */
export function fillCpanChanges(changes: string, changelog: Map<string, ReleaseNotes>): string {
  const lines = changes.split('\n');
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    out.push(lines[i]);
    const m = CHANGES_RELEASE_LINE.exec(lines[i]);
    if (!m) continue;
    const notes = changelog.get(m[1]);
    if (!notes || hasBody(lines, i + 1)) continue;
    out.push(...renderCpanChangesBody(notes));
  }
  return out.join('\n');
}

/** Whether the release starting after line `from - 1` has any indented text. */
function hasBody(lines: string[], from: number): boolean {
  for (let i = from; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === '') continue;
    return /^\s/.test(line);
  }
  return false;
}

