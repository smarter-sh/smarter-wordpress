// semantic-release versions the plugin from the conventional commit messages (doc/adr/011-versioning.md), with the
// same rules and release notes as Smarter's other repositories. It runs on each push to main, and to alpha and beta,
// whose releases are prereleases (.github/workflows/pushMain.yml).
//
// Every release writes its version into the plugin's header, SMARTER_CHAT_VERSION and readme.txt's Stable tag, builds
// build/smarter-chat-<version>.zip with the latest embed script (which writes SMARTER_CHAT_EMBED_VERSION), smoke tests
// it in WordPress, and attaches it to the GitHub release, on every branch. pushMain.yml then deploys a release on main
// to the WordPress.org plugin directory (doc/adr/010-ci-cd.md).
//
// Only main commits release files. On main, the release also updates CHANGELOG.md, and @semantic-release/git commits
// it with the versions before it tags. A prerelease from alpha or beta commits nothing: it tags the pushed commit as it
// is, and its zip is built from the working tree, where the versions were written. When both main and alpha committed
// these files, each release on main and each prerelease on alpha changed the same lines, and every pull request from
// alpha to main conflicted on them. alpha now never changes them, so neither that pull request nor the merge of main
// back into alpha after a release (pushMain.yml) can conflict on them.
//
// A prerelease doesn't move HEAD, so @semantic-release/exec's successCmd tells pushMain.yml that a release was
// published, and its version, in $GITHUB_OUTPUT (unset in a local run).
import { execSync } from "node:child_process";
import process from "node:process";

const RELEASE_BRANCH = "main";

/** The branch being released: the workflow's ref, or the checkout's branch, e.g. for a local dry run. */
function currentBranch() {
  return process.env.GITHUB_REF_NAME || execSync("git rev-parse --abbrev-ref HEAD").toString().trim();
}

const commitsReleaseFiles = currentBranch() === RELEASE_BRANCH;

const setVersion = [
  "sed -i -E 's/^( \\* Version: +).*/\\1${nextRelease.version}/' smarter-chat/smarter-chat.php",
  "sed -i -E \"s/^define\\( 'SMARTER_CHAT_VERSION', '[^']+' \\);/define( 'SMARTER_CHAT_VERSION', '${nextRelease.version}' );/\" smarter-chat/smarter-chat.php",
  "sed -i -E 's/^(Stable tag: +).*/\\1${nextRelease.version}/' smarter-chat/readme.txt",
  'sed -i -E \'s/"version": "[^"]+"/"version": "${nextRelease.version}"/\' smarter-chat/blocks/chat/block.json',
  "sed -i -E \"s/'version'( +)=> '[^']+'/'version'\\1=> '${nextRelease.version}'/\" smarter-chat/blocks/chat/edit.asset.php",
  "npm version --no-git-tag-version --allow-same-version ${nextRelease.version}",
].join(" && ");

const reportRelease =
  'if [ -n "$GITHUB_OUTPUT" ]; then ' +
  '{ echo new_release_published=true; echo version=${nextRelease.version}; } >> "$GITHUB_OUTPUT"; fi';

const changelog = [
  "@semantic-release/changelog",
  {
    changelogFile: "CHANGELOG.md",
    changelogTitle: `# Change Log\n\nAll notable changes to this project will be documented in this file.\n\nThe format is based on [Keep a Changelog](http://keepachangelog.com/) and this project adheres to [Semantic Versioning](http://semver.org/).\n\n`,
  },
];
const commit = [
  "@semantic-release/git",
  {
    assets: [
      "CHANGELOG.md",
      "package.json",
      "package-lock.json",
      "smarter-chat/smarter-chat.php",
      "smarter-chat/readme.txt",
      "smarter-chat/blocks/chat/block.json",
      "smarter-chat/blocks/chat/edit.asset.php",
    ],
    message: "chore(release): ${nextRelease.version} [skip ci]\n\n${nextRelease.notes}",
  },
];

export default {
  branches: [RELEASE_BRANCH, { name: "beta", prerelease: true }, { name: "alpha", prerelease: true }],
  plugins: [
    [
      "@semantic-release/commit-analyzer",
      {
        preset: "conventionalcommits",
        releaseRules: [
          { type: "docs", release: false },
          { type: "test", release: false },
          { type: "style", release: false },
          { type: "refactor", release: false },
        ],
        parserOpts: { noteKeywords: ["BREAKING CHANGE", "BREAKING CHANGES"] },
      },
    ],
    [
      "@semantic-release/release-notes-generator",
      {
        preset: "conventionalcommits",
        presetConfig: {
          types: [
            { type: "feat", section: "Features", hidden: false },
            { type: "fix", section: "Bug Fixes", hidden: false },
            { type: "refactor", section: "Refactoring", hidden: false },
            { type: "perf", section: "Performance", hidden: false },
          ],
        },
      },
    ],
    ...(commitsReleaseFiles ? [changelog] : []),
    [
      "@semantic-release/exec",
      { prepareCmd: `${setVersion} && scripts/dist.sh && tests/smoke/run.sh`, successCmd: reportRelease },
    ],
    [
      "@semantic-release/github",
      { assets: [{ path: "build/smarter-chat-*.zip", label: "smarter-chat.zip (install this)" }] },
    ],
    ...(commitsReleaseFiles ? [commit] : []),
  ],
};
