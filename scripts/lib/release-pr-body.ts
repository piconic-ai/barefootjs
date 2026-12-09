// The description of the "Version Packages" PR, and the GitHub Release made
// from it when that PR is merged.
//
// Changesets writes its own description: every package's CHANGELOG section
// in full, which repeats a changeset once per package it names and, past
// GitHub's 65,536-character limit, is dropped altogether (0.43.0's was
// empty). This module writes one a reader can act on instead:
//
//   - the hand-written highlights (`.github/release-highlights.md`), if any
//   - Breaking changes, Features and Fixes: one entry per changeset, however
//     many CHANGELOGs it was written into, with its pull request; a breaking
//     change carries its migration text
//   - every pull request merged since the previous release
//
// Its inputs are what the Version Packages PR already holds (the CHANGELOG
// sections, parsed by `release-notes.ts`) and the git history, so it needs no
// API and says nothing a changeset did not.
//
// What a changeset author controls (CONTRIBUTING.md "Changesets"):
//
//   - The first line is the entry: one sentence, for someone who uses the
//     package.
//   - A paragraph that starts with `**Breaking` (or `Breaking`) marks the
//     change as breaking. That paragraph and everything after it is the
//     migration text.

import type { ReleaseNotes } from './release-notes';
import { withoutDependencyBumps } from './release-notes';

export type ChangeKind = 'breaking' | 'feature' | 'fix';

export interface Change {
  /** Short hash Changesets prefixed the entry with (the commit that added the changeset). */
  commit?: string;
  kind: ChangeKind;
  /** The first line of the changeset. */
  summary: string;
  /** From the `Breaking` paragraph to the end of the changeset; empty when there is none. */
  migration: string[];
  /** Every package whose CHANGELOG carries this changeset, in input order. */
  packages: string[];
}

export interface MergedPull {
  sha: string;
  number: number;
  title: string;
}

const KIND_ORDER: ChangeKind[] = ['breaking', 'feature', 'fix'];

const HEADING_KIND: Record<string, ChangeKind> = {
  'Major Changes': 'breaking',
  'Minor Changes': 'feature',
  'Patch Changes': 'fix',
};

const BREAKING_PARAGRAPH = /^(\*\*)?Breaking\b/;

/**
 * One entry per changeset across the CHANGELOG sections of one release. A
 * changeset written into several packages' CHANGELOGs is one change that lists
 * them all; when the packages bumped it differently, the strongest bump wins.
 */
export function collectChanges(sections: Array<{ pkg: string; notes: ReleaseNotes }>): Change[] {
  const byKey = new Map<string, Change>();
  for (const { pkg, notes } of sections) {
    for (const group of withoutDependencyBumps(notes).groups) {
      const groupKind = HEADING_KIND[group.heading] ?? 'fix';
      group.items.forEach((lines, n) => {
        const commit = group.commits[n];
        // The text, not the hash, is what identifies a changeset: one commit
        // that adds two changesets gives both entries its hash.
        const key = `${commit ?? ''}\n${lines.join('\n')}`;
        const at = lines.findIndex((line) => BREAKING_PARAGRAPH.test(line));
        const kind: ChangeKind = at >= 0 ? 'breaking' : groupKind;
        const seen = byKey.get(key);
        if (seen) {
          if (!seen.packages.includes(pkg)) seen.packages.push(pkg);
          if (KIND_ORDER.indexOf(kind) < KIND_ORDER.indexOf(seen.kind)) seen.kind = kind;
          return;
        }
        byKey.set(key, {
          commit,
          kind,
          summary: lines[0],
          migration: at >= 0 ? trimBlank(lines.slice(at)) : [],
          packages: [pkg],
        });
      });
    }
  }
  return [...byKey.values()];
}

function trimBlank(lines: string[]): string[] {
  const out = [...lines];
  while (out.length > 0 && out[out.length - 1].trim() === '') out.pop();
  return out;
}

/**
 * The version a release's CHANGELOGs open with: the fixed group bumps every
 * package together, so it is the heading most of them share.
 */
export function topVersion(changelogs: Array<Map<string, ReleaseNotes>>): string | undefined {
  const count = new Map<string, number>();
  for (const releases of changelogs) {
    const first = releases.keys().next().value;
    if (first) count.set(first, (count.get(first) ?? 0) + 1);
  }
  let best: string | undefined;
  for (const [version, n] of count) {
    if (best === undefined || n > (count.get(best) ?? 0)) best = version;
  }
  return best;
}

/**
 * Pull requests from `git log --first-parent --format=%H%x1f%s%x1f%b%x1e`,
 * newest first. A merge commit names its PR in the subject and carries the
 * title as the first body line; a squash merge ends its subject with `(#N)`.
 * Anything else (a bot's direct push) is no pull request.
 */
export function parseFirstParentLog(log: string): MergedPull[] {
  const pulls: MergedPull[] = [];
  for (const record of log.split('\x1e')) {
    const [sha, subject = '', body = ''] = record.replace(/^\n+/, '').split('\x1f');
    if (!sha) continue;
    const merge = /^Merge pull request #(\d+) from /.exec(subject);
    if (merge) {
      const title = body.split('\n').find((line) => line.trim() !== '')?.trim() ?? subject;
      pulls.push({ sha, number: Number(merge[1]), title });
      continue;
    }
    const squash = /^(.*) \(#(\d+)\)$/.exec(subject);
    if (squash) pulls.push({ sha, number: Number(squash[2]), title: squash[1] });
  }
  return pulls;
}

/**
 * The pull request that brought `commit` to the release: the commit itself
 * when it is on the first-parent line (a squash merge), otherwise the oldest
 * first-parent merge that has it as an ancestor. `descendants` lists the
 * commits between `commit` and the release, newest first
 * (`git rev-list --ancestry-path <commit>..<release>`).
 */
export function pullForCommit(
  commit: string,
  pulls: MergedPull[],
  descendants: (commit: string) => string[],
): number | undefined {
  const own = pulls.find((p) => p.sha.startsWith(commit));
  if (own) return own.number;
  const bySha = new Map(pulls.map((p) => [p.sha, p.number]));
  let found: number | undefined;
  for (const sha of descendants(commit)) {
    const number = bySha.get(sha);
    if (number !== undefined) found = number;
  }
  return found;
}

export const HIGHLIGHTS_PATH = '.github/release-highlights.md';

/** What `.github/release-highlights.md` holds between releases: instructions only. */
export const HIGHLIGHTS_TEMPLATE = `<!--
Highlights of the next release, written by hand. Everything outside this comment
opens the "Version Packages" PR description and the GitHub Release of the
release (scripts/release-pr-body.ts).

Write what the release is about and what a user has to do before upgrading
(a table of "if you use X, do Y" works well). The changesets already supply one
entry per change, the migration text of each breaking change and the list of
pull requests, so do not repeat them here.

The Version Packages PR resets this file, so each release starts empty.
-->
`;

/**
 * The hand-written highlights, without the file's own instructions (HTML
 * comments). An unclosed comment hides the rest of the text, as in HTML.
 * Removing one comment can join the text around it into a new opener
 * (`<!<!---->--`), so it repeats until no opener is left.
 */
export function readHighlights(text: string): string {
  let out = text;
  let before: string;
  do {
    before = out;
    out = out.replace(/<!--[\s\S]*?(?:-->|$)/g, '');
  } while (out !== before);
  return out.trim();
}

export interface ReleaseBodyInput {
  version: string;
  /** The release the pull request list starts after; no list without it. */
  previousVersion?: string;
  highlights: string;
  changes: Change[];
  /** Short hash → pull request number. */
  pullOf: Map<string, number>;
  /** Pull requests merged since `previousVersion`, newest first. */
  pulls: MergedPull[];
  /** GitHub refuses a PR description over 65,536 characters. */
  limit?: number;
}

const DEFAULT_LIMIT = 60_000;

const SECTION_TITLE: Record<ChangeKind, string> = {
  breaking: 'Breaking changes',
  feature: 'Features',
  fix: 'Fixes',
};

const NOTE = [
  '<!--',
  'Written by scripts/release-pr-body.ts on every push to main, so an edit made here is',
  'replaced. To add prose, edit .github/release-highlights.md on main. To change an entry,',
  'edit its changeset (CONTRIBUTING.md "Changesets").',
  '-->',
].join('\n');

/**
 * The description, shortened step by step until it fits `limit`: first the
 * migration texts give way to a pointer to the CHANGELOGs, then the pull
 * request titles to their numbers, and as a last resort the text is cut.
 */
export function renderReleaseBody(input: ReleaseBodyInput): string {
  const limit = input.limit ?? DEFAULT_LIMIT;
  for (const detail of [
    { migration: true, titles: true },
    { migration: false, titles: true },
    { migration: false, titles: false },
  ]) {
    const body = render(input, detail);
    if (body.length <= limit) return body;
  }
  const cut = render(input, { migration: false, titles: false });
  const tail = '\n\n…cut to fit GitHub\'s limit. See the `CHANGELOG.md` files.\n';
  return cut.slice(0, Math.max(0, limit - tail.length)) + tail;
}

function render(input: ReleaseBodyInput, detail: { migration: boolean; titles: boolean }): string {
  const out: string[] = [NOTE, '', `## barefootjs ${input.version}`, ''];
  if (input.highlights) out.push(input.highlights, '');

  if (input.changes.length === 0) out.push('No changes in this release.', '');
  // In pull request order, so the changes of one stack of PRs sit together.
  const pullNumber = (c: Change) => (c.commit ? input.pullOf.get(c.commit) : undefined) ?? Number.MAX_SAFE_INTEGER;
  for (const kind of KIND_ORDER) {
    const changes = input.changes.filter((c) => c.kind === kind).sort((a, b) => pullNumber(a) - pullNumber(b));
    if (changes.length === 0) continue;
    out.push(`### ${SECTION_TITLE[kind]}`, '');
    if (kind === 'breaking' && !detail.migration) {
      out.push('The migration steps are in the `CHANGELOG.md` files of the packages named below.', '');
    }
    for (const change of changes) {
      const ref = change.commit ? (input.pullOf.has(change.commit) ? `#${input.pullOf.get(change.commit)}` : change.commit) : '';
      out.push(`- ${change.summary}${ref ? ` (${ref})` : ''}`);
      if (kind !== 'breaking') continue;
      out.push('', `  Packages: ${change.packages.map((p) => `\`${p}\``).join(', ')}`);
      if (detail.migration && change.migration.length > 0) {
        out.push('', ...change.migration.map((line) => (line === '' ? '' : `  ${line}`)));
      }
      out.push('');
    }
    if (out[out.length - 1] !== '') out.push('');
  }

  if (input.previousVersion && input.pulls.length > 0) {
    out.push('### Pull requests', '');
    out.push(`${input.pulls.length} pull requests merged since ${input.previousVersion}.`, '');
    const groups: Array<[string, MergedPull[]]> = [
      ['Features', input.pulls.filter((p) => pullType(p.title) === 'feat')],
      ['Fixes', input.pulls.filter((p) => pullType(p.title) === 'fix')],
      ['Other', input.pulls.filter((p) => !['feat', 'fix'].includes(pullType(p.title)))],
    ];
    for (const [title, pulls] of groups) {
      if (pulls.length === 0) continue;
      const ordered = [...pulls].sort((a, b) => a.number - b.number);
      out.push(`**${title}**`, '');
      if (detail.titles) out.push(...ordered.map((p) => `- #${p.number} ${p.title}`), '');
      else out.push(ordered.map((p) => `#${p.number}`).join(', '), '');
    }
  }

  out.push('Per-package notes are in each package\'s `CHANGELOG.md`.');
  return out.join('\n') + '\n';
}

/** `feat(hono)!: …` → `feat`; a title with no conventional prefix → ``. */
function pullType(title: string): string {
  return /^(\w+)(\([^)]*\))?!?:/.exec(title)?.[1] ?? '';
}
