#!/usr/bin/env node
// Releases go through main's pull requests like every change, and a pushed vX.Y.Z tag starts release.yml.
//   node scripts/release.mjs       on an up-to-date main: semantic-release (dry run) reads the conventional commits
//                                  since the last tag for the version and the notes; this sets the version
//                                  (scripts/set-version.py), prepends the notes to CHANGELOG.md and opens the
//                                  release PR `chore(release): X.Y.Z` from release/vX.Y.Z.
//   node scripts/release.mjs tag   once that PR is merged: tags its squash commit on origin/main and pushes the tag.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import semanticRelease from 'semantic-release';

const sh = (cmd, ...args) =>
  execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
const fail = (msg) => {
  console.error(`release: ${msg}`);
  process.exit(1);
};
const TITLE =
  '# Changelog\n\nAll notable changes are listed here, generated from the commit messages at each release. Versions follow semver.';

// What set-version.py and the notes change: the release commit takes only these (main may hold unrelated edits).
const FILES = [
  'CHANGELOG.md',
  'Cargo.toml',
  'Cargo.lock',
  'apps/desktop/src-tauri/tauri.conf.json',
  'ui/package.json',
  'packaging/aur/PKGBUILD',
  'packaging/homebrew/kelta.rb',
  'packaging/linux/dev.kelta.Kelta.metainfo.xml',
];

sh('git', 'fetch', 'origin', '--tags', '--force'); // --force: the moving `nightly` tag

if (process.argv[2] === 'tag') {
  const version = JSON.parse(sh('git', 'show', 'origin/main:apps/desktop/src-tauri/tauri.conf.json')).version;
  const sha = sh(
    'git',
    'log',
    'origin/main',
    '-1',
    '--format=%H',
    '--fixed-strings',
    `--grep=chore(release): ${version}`,
  );
  if (!sha) fail(`no merged chore(release): ${version} on origin/main`);
  sh('git', 'tag', '-a', `v${version}`, sha, '-m', `v${version}`);
  sh('git', 'push', 'origin', `v${version}`);
  console.log(`v${version} on ${sha}: release.yml builds and publishes it`);
  process.exit(0);
}

if (sh('git', 'status', '--porcelain', '--', ...FILES)) fail(`local changes in ${FILES.join(', ')}`);
if (sh('git', 'branch', '--show-current') !== 'main') fail('run it on main');
if (sh('git', 'rev-parse', 'HEAD') !== sh('git', 'rev-parse', 'origin/main'))
  fail('main differs from origin/main');

const preset = { preset: 'conventionalcommits' };
const result = await semanticRelease(
  {
    ci: false,
    dryRun: true,
    branches: ['main'],
    plugins: [
      ['@semantic-release/commit-analyzer', preset],
      ['@semantic-release/release-notes-generator', preset],
    ],
  },
  { env: { ...process.env } },
); // a copy: it sets GIT_AUTHOR_* (semantic-release-bot) in the env it gets
if (!result?.nextRelease) fail('no feat/fix/perf commit since the last tag: nothing to release');
const { version, notes } = result.nextRelease;

const branch = `release/v${version}`;
sh('git', 'switch', '-c', branch);
sh('python3', 'scripts/set-version.py', version);
// As @semantic-release/changelog wrote it: the title, then the new section above the older ones.
const old = readFileSync('CHANGELOG.md', 'utf8').trim().replace(TITLE, '').trim();
writeFileSync('CHANGELOG.md', `${TITLE}\n\n${notes.trim()}\n\n${old}\n`);
sh('git', 'commit', '-m', `chore(release): ${version}`, '--', ...FILES);
sh('git', 'push', '-u', 'origin', branch);
const body = `Release v${version}. Once merged: \`node scripts/release.mjs tag\`.\n\n${notes.trim()}`.slice(
  0,
  60000,
);
console.log(
  sh(
    'gh',
    'pr',
    'create',
    '--base',
    'main',
    '--head',
    branch,
    '--title',
    `chore(release): ${version}`,
    '--body',
    body,
  ),
);
sh('git', 'switch', 'main');
