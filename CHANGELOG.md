# Changelog

All notable changes to install-module-linked are documented here.

## [2.2.1] - 2026-12-30

No consumer-visible changes: options reach the synchronous install path without being listed one by one.

## [2.2.0] - 2026-12-30

### Added

- `exact` option: an existing link into the cache at another version is replaced with the requested exact version.
- `resolveSpecifier` export: resolves an install string to `name@<exact version>` without installing.

## [2.1.4] - 2026-12-29

### Fixed

- A cache entry or `node_modules` link that cannot be read (for example because of permissions) now fails the install with that error, instead of being replaced or reported as installed.

## [2.1.3] - 2026-12-29

### Fixed

- Importing the ES module build from node -e, node -p or a script piped to Node no longer resolves files and dependencies from the current directory (or crashes); it now behaves as it does from a script file.

## [2.1.2] - 2026-12-28

### Fixed

- An install that is interrupted (for example by Ctrl-C) no longer leaves a half-installed module in the cache that later fails with "Cannot find module". Entries are now built aside and moved into place whole, and are kept in a new `v2` folder under the cache, so entries left half-built by earlier versions are never used. A project whose `node_modules` link still points at one of those old entries is relinked to a fresh one on the next install, and folders left by a killed install are cleaned up.

## [2.1.0] - 2026-10-11

### Added

- Install strings may name a semver range (`is-number@^7.0.0`, `resolve-once@1.x`) or a dist-tag
  (`pkg@next`). Each resolves against the npm registry to the version npm itself would install,
  and the cache entry is keyed by that exact version.

### Fixed

- A range or dist-tag no longer becomes a cache entry named after the literal text, which kept the
  first resolution forever and could not be created on Windows for ranges containing `<`, `>` or `|`.
