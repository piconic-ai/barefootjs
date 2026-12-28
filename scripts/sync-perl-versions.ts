#!/usr/bin/env bun
//
// Sync Perl $VERSION and Changes files from package.json versions.
//
// `release:version` runs it after `changeset version`, so that the "Version
// Packages" PR carries the Perl versions too and the Perl dists stay in
// lockstep with the npm packages that share the same package directory. The
// release job only checks the result (scripts/lib/__tests__/perl-versions.test.ts).
//
// For each entry in PACKAGES:
//   1. Read the bumped version from package.json.
//   2. Update every `our $VERSION` line in every Perl module listed under
//      `modules` — a file may declare more than one package (BarefootJS.pm
//      also holds BarefootJS::Date), and each one needs its own literal
//      $VERSION or META's `provides` reports it as undef and PAUSE drops it
//      from the index as a decreasing version number. This step is
//      idempotent and always runs, so drift is repaired rather than
//      inherited; steps 3-4 are once-per-release and are skipped for a dist
//      that was not bumped in this cycle.
//   3. Insert the versioned entry immediately after {{$NEXT}} in Changes,
//      keeping the placeholder in place for the next release cycle.
//   4. Pin each cpanfile dependency listed under `cpanfileRequires` to the
//      same release. Never loosen this: generated templates call
//      same-release BarefootJS runtime methods (#2305), and the fixed
//      changeset group guarantees the same-version dist exists on CPAN.
//   5. Fill the body of every Changes entry that has none with that
//      version's section of the package's CHANGELOG.md, which the
//      "Version Packages" PR wrote from the merged changesets
//      (scripts/lib/release-notes.ts). Idempotent and always runs: an entry
//      with a body is kept as written, so hand-written notes survive and
//      every earlier release that shipped with an empty entry is backfilled.

import { readFileSync, writeFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { join } from 'path';
import { fillCpanChanges, parseChangesetsChangelog } from './lib/release-notes';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

interface PerlPackage {
  dir: string;
  modules: string[];
  /** cpanfile deps whose version floor tracks this dist's own release. */
  cpanfileRequires?: string[];
}

const PACKAGES: PerlPackage[] = [
  {
    dir: 'packages/adapter-perl',
    modules: [
      'lib/BarefootJS.pm',
      'lib/BarefootJS/DevReload.pm',
      'lib/BarefootJS/Evaluator.pm',
      'lib/BarefootJS/SearchParams.pm',
      'lib/BarefootJS/Undefined.pm',
    ],
  },
  {
    dir: 'packages/adapter-mojolicious',
    modules: [
      'lib/Mojolicious/Plugin/BarefootJS.pm',
      'lib/BarefootJS/Backend/Mojo.pm',
      'lib/Mojolicious/Plugin/BarefootJS/DevReload.pm',
    ],
    cpanfileRequires: ['BarefootJS'],
  },
  {
    dir: 'packages/adapter-xslate',
    modules: [
      'lib/BarefootJS/Backend/Xslate.pm',
    ],
    cpanfileRequires: ['BarefootJS'],
  },
];

const today = new Date().toISOString().slice(0, 10);

for (const pkg of PACKAGES) {
  const pkgDir = join(ROOT, pkg.dir);

  const { version } = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'));

  // Whether this dist was bumped in the current release cycle. The primary
  // module's first $VERSION is the marker changeset moves, so it answers the
  // question — but it answers ONLY that question. It is not evidence that
  // every other $VERSION line agrees, so it gates the once-per-release
  // bookkeeping below (Changes entry, cpanfile pin) and nothing else.
  const primaryPath = join(pkgDir, pkg.modules[0]);
  const primarySource = readFileSync(primaryPath, 'utf8');
  const currentVersionMatch = primarySource.match(/^our \$VERSION = "(.+?)";/m);
  const alreadyReleased = currentVersionMatch?.[1] === version;

  // Update every `our $VERSION` line in every Perl module belonging to this
  // dist. Runs unconditionally: the rewrite is idempotent, and gating it on
  // `alreadyReleased` would let a drifted line hide forever behind an
  // in-sync first line — a second package inside a file (BarefootJS::Date in
  // BarefootJS.pm), or a module added to `modules` after its dist's last
  // bump. That is how Evaluator/SearchParams sat at 0.14.0 for releases on
  // end, and META `provides` turns any such drift into a package PAUSE
  // refuses to index.
  for (const mod of pkg.modules) {
    const modulePath = join(pkgDir, mod);
    const source = readFileSync(modulePath, 'utf8');
    const updated = source.replace(
      /^our \$VERSION = ".+?";/gm,
      `our $VERSION = "${version}";`,
    );
    if (!/^our \$VERSION = ".+?";/m.test(source)) {
      console.warn(`[warn] $VERSION not updated in ${mod} — pattern not found`);
    } else if (updated !== source) {
      writeFileSync(modulePath, updated);
      console.log(`Updated $VERSION → ${version} in ${mod}`);
    }
  }

  if (alreadyReleased) {
    console.log(`Skipping Changes/cpanfile for ${pkg.dir} — already at ${version}`);
  } else {
    pinCpanfile(pkg, pkgDir, version);
    insertChangesEntry(pkg, pkgDir, version);
  }
  fillChangesBodies(pkg, pkgDir);
}

// Pin cpanfile dependency floors to this release (step 4 above).
function pinCpanfile(pkg: PerlPackage, pkgDir: string, version: string): void {
  if (!pkg.cpanfileRequires?.length) return;
  const cpanfilePath = join(pkgDir, 'cpanfile');
  let cpanfile = readFileSync(cpanfilePath, 'utf8');
  for (const dep of pkg.cpanfileRequires) {
    const pattern = new RegExp(`^requires '${dep}'.*;$`, 'm');
    if (!pattern.test(cpanfile)) {
      console.warn(`[warn] requires '${dep}' not found in ${pkg.dir}/cpanfile — skipping`);
      continue;
    }
    cpanfile = cpanfile.replace(pattern, `requires '${dep}', '${version}';`);
    console.log(`Updated cpanfile requires ${dep} → ${version} in ${pkg.dir}`);
  }
  writeFileSync(cpanfilePath, cpanfile);
}

// Insert the versioned entry immediately after {{$NEXT}}, keeping the
// placeholder in place so it is ready for the next release cycle. Its body
// is filled by fillChangesBodies.
function insertChangesEntry(pkg: PerlPackage, pkgDir: string, version: string): void {
  const changesPath = join(pkgDir, 'Changes');
  const source = readFileSync(changesPath, 'utf8');
  if (!source.includes('{{$NEXT}}')) {
    console.warn(`[warn] {{$NEXT}} not found in ${pkg.dir}/Changes — skipping`);
    return;
  }
  const updated = source.replace('{{$NEXT}}', `{{$NEXT}}\n\n${version} - ${today}`);
  writeFileSync(changesPath, updated);
  console.log(`Updated Changes → ${version} - ${today} in ${pkg.dir}/Changes`);
}

// Step 5: release notes from the package's Changesets CHANGELOG.md.
function fillChangesBodies(pkg: PerlPackage, pkgDir: string): void {
  const changesPath = join(pkgDir, 'Changes');
  const source = readFileSync(changesPath, 'utf8');
  const changelog = parseChangesetsChangelog(readFileSync(join(pkgDir, 'CHANGELOG.md'), 'utf8'));
  const updated = fillCpanChanges(source, changelog);
  if (updated !== source) {
    writeFileSync(changesPath, updated);
    console.log(`Filled release notes from CHANGELOG.md in ${pkg.dir}/Changes`);
  }
}
